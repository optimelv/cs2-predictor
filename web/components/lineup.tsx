import { useMemo, useRef, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { majorEvent, majorSquad, type EventLine } from "@/lib/major";
import { Team } from "./common";
import { Portrait } from "./portrait";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { participantKey, rosterDirectory } from "@/lib/roster";
import {
  clubKey,
  type Player,
  type PlayerLine,
  type PlayerBox,
  type Match,
  type DeskData,
} from "@/lib/data";
import {
  aggregateBox,
  diffLabel,
  lineFor,
  sides,
  playerName,
  type RosterEntry,
} from "@/lib/box-score";

function PlayerFigures({ line }: { line: PlayerLine }) {
  const diff = line.kills - line.deaths;
  return (
    <dl className="card-figures">
      <div>
        <dt>
          <abbr title="Kills and deaths">K / D</abbr>
        </dt>
        <dd>
          {line.kills} / {line.deaths}
        </dd>
      </div>
      <div>
        <dt>
          <abbr title="Kills minus deaths">+/-</abbr>
        </dt>
        <dd data-positive={diff > 0}>{diffLabel(diff)}</dd>
      </div>
      <div>
        <dt>Assists</dt>
        <dd>{line.assists ?? "N/A"}</dd>
      </div>
      <div>
        <dt>
          <abbr title="Average damage per round">ADR</abbr>
        </dt>
        <dd>{line.adr?.toFixed(1) ?? "N/A"}</dd>
      </div>
    </dl>
  );
}
export function PlayerTiles({
  members,
  label,
  lines,
  event,
}: {
  members: Player[];
  label: string;
  lines?: PlayerLine[];
  event?: EventLine[];
}) {
  const track = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const list = track.current;
    if (!list) return;
    const update = () => {
      const left = list.scrollLeft > 1,
        right = list.scrollWidth - list.clientWidth - list.scrollLeft > 1;
      setEdges((old) =>
        old.left === left && old.right === right ? old : { left, right },
      );
    };
    const observer = new ResizeObserver(update);
    observer.observe(list);
    list.addEventListener("scroll", update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      list.removeEventListener("scroll", update);
    };
  }, []);
  const scroll = (direction: number) => {
    const el = track.current;
    if (!el) return;
    const step = (el.children[1] as HTMLElement | undefined)?.offsetLeft;
    const first = (el.children[0] as HTMLElement | undefined)?.offsetLeft;
    el.scrollBy({
      left:
        direction *
        (step != null && first != null ? step - first : el.clientWidth),
    });
  };
  return (
    <div className="tile-window">
      <ul
        ref={track}
        className="roster-five"
        aria-label={label}
        tabIndex={members.some((p) => p.player_id) ? undefined : 0}
      >
        {members.map((p, i) => {
          const line = lineFor(lines, p.nickname);
          const entry = event?.find((r) => r.nickname === p.nickname);
          const content = (
            <>
              <Portrait player={p} />
              <span className="roster-name">
                <bdi>{p.nickname}</bdi>
                {p.player_id && <ArrowRight aria-hidden="true" />}
              </span>
              {line && <PlayerFigures line={line} />}
              {entry && (
                <dl className="card-figures">
                  <div>
                    <dt>Rating</dt>
                    <dd>{entry.rating.toFixed(2)}</dd>
                  </div>
                  <div>
                    <dt>Maps</dt>
                    <dd>{entry.maps}</dd>
                  </div>
                </dl>
              )}
            </>
          );
          return (
            <li key={p.nickname + i}>
              {p.player_id ? (
                <Link
                  className="roster-member"
                  to={
                    "/players/" +
                    encodeURIComponent(p.player_id) +
                    (entry ? "?sample=singapore" : "")
                  }
                >
                  {content}
                </Link>
              ) : (
                <div className="roster-member">{content}</div>
              )}
            </li>
          );
        })}
      </ul>
      {(edges.left || edges.right) && (
        <div className="roster-steps">
          <button
            type="button"
            aria-label={"Previous player in " + label}
            onClick={() => scroll(-1)}
            disabled={!edges.left}
          >
            <ChevronLeft />
          </button>
          <button
            type="button"
            aria-label={"Next player in " + label}
            onClick={() => scroll(1)}
            disabled={!edges.right}
          >
            <ChevronRight />
          </button>
        </div>
      )}
    </div>
  );
}
function identify(
  directory: Player[],
  team: string,
  entry: RosterEntry,
): Player {
  const nickname = playerName(entry);
  const nick = participantKey(team, nickname);
  const same = directory.filter((p) =>
    typeof entry !== "string" && entry.player_id
      ? p.player_id === entry.player_id &&
        p.nickname.toLowerCase() === nickname.toLowerCase()
      : clubKey(p.team_name || "") === clubKey(team) &&
        participantKey(team, p.nickname) === nick,
  );
  return same.length === 1
    ? { ...same[0], nickname }
    : { player_id: "", nickname, team_name: team };
}

type ScoreMap = { map_name: string; score1?: number; score2?: number };
export function Lineups({
  match,
  data,
  maps = [],
  recorded = false,
}: {
  match: Omit<Match, "maps">;
  data: DeskData | null;
  maps?: ScoreMap[];
  recorded?: boolean;
}) {
  const directory = useMemo(() => (data ? rosterDirectory(data) : []), [data]);
  const report = match.box_scores;
  const boards = report?.by_map ?? [];
  const series =
    report?.series ??
    aggregateBox(
      boards,
      maps.map((m) => (m.score1 ?? 0) + (m.score2 ?? 0)),
    );
  const panels: { key: string; label: string; box: PlayerBox | undefined }[] =
    [];
  const recordedFive = sides.some((s) => match.lineups?.[s]?.length);
  if (series || recordedFive)
    panels.push({
      key: "series",
      label: series ? "Series" : "Lineups",
      box: series,
    });
  if (boards.length > 1 || !series)
    boards.forEach((box, i) => {
      if (box && maps[i])
        panels.push({ key: "map-" + i, label: maps[i].map_name, box });
    });
  if (!panels.length) {
    if (!recorded || match.event_name !== majorEvent) return null;
    const teams = [match.team1_name, match.team2_name];
    const squads = teams.map(majorSquad);
    if (!squads.every((t) => t.length === 5)) return null;
    return (
      <section className="series-summary match-lineups tournament-squads">
        <div className="section-heading roster-head">
          <h3>Tournament rosters</h3>
          <Link to="/players?sample=singapore" className="action-link">
            All tournament players <ArrowRight />
          </Link>
        </div>
        <p className="subline">
          Match lineups are unconfirmed. Ratings and maps cover the entire
          Singapore Major.
        </p>
        <div className="lineup-grid">
          {teams.map((team, i) => (
            <div className="lineup-side" key={team}>
              <h4>
                <Team name={team} data={data} linked />
              </h4>
              <PlayerTiles
                label={team + " tournament roster"}
                event={squads[i]}
                members={squads[i].map((p) =>
                  identify(directory, team, p.nickname),
                )}
              />
            </div>
          ))}
        </div>
      </section>
    );
  }
  function grid(box?: PlayerBox) {
    return (
      <div className="lineup-grid">
        {sides.map((side, i) => {
          const team = i === 0 ? match.team1_name : match.team2_name;
          const entries = match.lineups?.[side] || [],
            lines = box?.[side];
          // Map substitutes are authoritative on that map. Preserve stable card order where possible.
          const allPresent =
            lines &&
            entries.length === lines.length &&
            entries.every((p) => lineFor(lines, playerName(p)));
          const players: RosterEntry[] = lines && !allPresent ? lines : entries;
          const members = players.map((p) => identify(directory, team, p));
          return (
            <div className="lineup-side" key={side}>
              <h4>
                <Team name={team} data={data} linked />
              </h4>
              {members.length ? (
                <PlayerTiles
                  members={members}
                  label={team + " lineup"}
                  lines={lines}
                />
              ) : (
                <p className="subline">Lineup not confirmed</p>
              )}
            </div>
          );
        })}
      </div>
    );
  }
  return (
    <section className="series-summary match-lineups">
      <div className="section-heading roster-head">
        <h3>{recorded ? "Recorded lineups" : "Lineups"}</h3>
        {report && boards.length > 1 && boards.some((b) => !b) && (
          <p>
            Player stats for {boards.filter(Boolean).length} of {boards.length}{" "}
            maps
          </p>
        )}
      </div>
      {panels.length === 1 && panels[0].key !== "series" && (
        <p>{panels[0].label}</p>
      )}
      {panels.length > 1 ? (
        <Tabs defaultValue={panels[0].key}>
          <TabsList aria-label="Player stats by map">
            {panels.map((p) => (
              <TabsTrigger key={p.key} value={p.key}>
                {p.label}
              </TabsTrigger>
            ))}
          </TabsList>
          {panels.map((p) => (
            <TabsContent key={p.key} value={p.key}>
              {grid(p.box)}
            </TabsContent>
          ))}
        </Tabs>
      ) : (
        grid(panels[0].box)
      )}
      {report && (
        <p className="subline">
          ADR is average damage per round. N/A means the stat was unavailable.
        </p>
      )}
    </section>
  );
}
