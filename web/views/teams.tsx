import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  ExternalLink,
  UsersRound,
} from "lucide-react";
import { Portrait } from "@/components/portrait";
import { MatchRow } from "@/components/match-row";
import { SearchField } from "@/components/search-field";
import { Button } from "@/components/ui/button";
import { Follow } from "@/components/follow";
import { State, Team } from "@/components/common";
import {
  dateLabel,
  allMatches,
  teamKey,
  clubKey,
  participantNames,
  teamRating,
  number,
  isFinal,
  type DeskData,
  type Player,
  type Match,
} from "@/lib/data";

// Staff need explicit evidence. A sixth provider player is not necessarily a coach.
const staff: Record<string, [string, string, string]> = {
  furia: ["sidde", "https://us.furia.gg/teams/cs2", "2026-12-26"],
  "natus vincere": [
    "B1ad3",
    "https://navi.gg/en/publications/navi-pgl-major-singapore-2026-runners-up",
    "2026-12-13",
  ],
  vitality: [
    "XTQZZZ",
    "https://vitality.gg/en-eu/pages/major-singapour",
    "2026-12-13",
  ],
};
// Tournament record only. Do not present event staff as a permanent appointment.
const singaporeCoaches: Record<string, string> = {
  spirit: "hally",
  mouz: "sycrone",
  aurora: "ash",
  falcons: "zonic",
  legacy: "adrrr",
  betboom: "Fierce",
  fut: "coolio",
  "1win": "groove",
  mibr: "LETN1",
  nemiga: "boX",
  g2: "sAw",
  astralis: "NEO",
  "the mongolz": "maaRaa",
  "ninjas in pyjamas": "Xizt",
  heroic: "Snappi",
  "eternal fire": "Fabre",
  liquid: "flashie",
  m80: "dephh",
  imperial: "tacitus",
  "bc game": "TaZ",
  flyquest: "AZR",
  parivision: "dastan",
  faze: "enkay J",
  "100 thieves": "gla1ve",
  "9z": "BIT",
  dendele: "coachi",
  wildcard: "splawik",
  "chinggis warriors": "Redka",
  "lynn vision": "GUM",
};
const singaporeSource =
  "https://esportnow.gg/cs2/news/pgl-major-singapore-teams-all-32-invites";
type Column = "name" | "vrs" | "points" | "rank" | "diff" | "elo";
const headers: [Column, string, string][] = [
  ["name", "Team", "Team"],
  ["vrs", "Official VRS rank", "VRS"],
  ["points", "VRS points", "Points"],
  ["rank", "Model Elo rank", "Elo rank"],
  ["diff", "Difference", "Diff"],
  ["elo", "Model Elo", "Elo"],
];
function buildRanking(data: DeskData) {
  const official = data.snapshot.coverage.vrs;
  const names = participantNames([
    ...data.snapshot.coverage.events.flatMap((e) => e.participants || []),
    ...allMatches(data).flatMap((m) => [m.team1_name, m.team2_name]),
    ...(data.snapshot.model_state?.teams || []).map((t) => t.team_name),
    ...(official?.teams || []).map((t) => t.team_name),
  ]);
  const rows = names.map((name) => {
    const t = teamRating(data, name);
    const vrs = number(t?.vrs_rank);
    return {
      name,
      vrs,
      points: vrs ? number(t?.vrs_points) : null,
      elo: number(t?.elo),
      rank: null as number | null,
      diff: null as number | null,
    };
  });
  const rated = rows
    .filter((t) => t.elo !== null)
    .sort((a, b) => b.elo! - a.elo!);
  for (const [i, t] of rated.entries()) {
    t.rank = i > 0 && rated[i - 1].elo === t.elo ? rated[i - 1].rank : i + 1;
    t.diff = t.vrs !== null && t.rank !== null ? t.vrs - t.rank : null;
  }
  return rows;
}
type Entry = ReturnType<typeof buildRanking>[number];
function Gap({ value }: { value: number | null }) {
  if (value === null)
    return (
      <span className="missing" aria-label="Not ranked">
        N/A
      </span>
    );
  if (!value) return <span aria-label="Same rank">0</span>;
  return (
    <span
      className="ranking-gap"
      data-up={value > 0}
      aria-label={
        Math.abs(value) +
        (value > 0 ? " places higher in Elo" : " places lower in Elo")
      }
    >
      {value > 0 ? <ArrowUp /> : <ArrowDown />}
      {Math.abs(value)}
    </span>
  );
}
function Roster({ name, data }: { name: string; data: DeskData }) {
  const key = clubKey(name),
    vrs = data.snapshot.coverage.vrs;
  const ranking = vrs?.teams?.filter((t) => clubKey(t.team_name) === key) || [];
  const provider = data.circuit?.teams
    .filter((t) => clubKey(t.name) === key)
    .sort((a, b) => b.players.length - a.players.length)[0];
  const affiliations = data.players.filter(
    (p) => clubKey(p.team_name || "") === key,
  );
  const official =
    ranking.length === 1 && ranking[0].players?.length
      ? ranking[0].players
      : null;
  const supplied = provider?.players?.length
    ? provider.players.map((p) => p.name)
    : null;
  const roster = official ?? supplied ?? affiliations.map((p) => p.nickname);
  const coach =
    staff[key] ??
    (singaporeCoaches[key]
      ? [singaporeCoaches[key], singaporeSource, "2026-11-06"]
      : undefined);
  const snapshot = official
    ? vrs?.as_of
    : supplied
      ? data.circuit?.checked_at_utc
      : undefined;
  const members = roster.map((nick) => {
    const exact = (n: string) => n.toLowerCase() === nick.toLowerCase();
    const source = provider?.players?.find((p) => exact(p.name));
    const candidates = affiliations.filter((p) => exact(p.nickname));
    const profile = candidates.length === 1 ? candidates[0] : undefined;
    const photo = source?.image_url?.startsWith(
      "https://cdn-api.pandascore.co/images/player/image/" + source.id + "/",
    )
      ? source.image_url
      : undefined;
    const player: Player = {
      ...(profile || { player_id: "", team_name: name }),
      nickname: nick,
      provider_image: photo ?? profile?.provider_image,
    };
    return player;
  });
  return (
    <section className="squad-section" aria-label="Team roster">
      <div className="section-heading roster-head">
        <div>
          <h2>
            {official
              ? "Ranked roster"
              : supplied
                ? "Team roster"
                : "Player profiles"}
          </h2>
          <p>
            {official
              ? "Valve Regional Standings"
              : supplied
                ? "PandaScore"
                : "Last known affiliations"}
            {snapshot ? " as of " + dateLabel(snapshot) : ""}
          </p>
        </div>
        {coach && (
          <a
            className="coach-link"
            href={coach[1]}
            target="_blank"
            rel="noopener noreferrer"
            title={"Source dated " + dateLabel(coach[2])}
          >
            <UsersRound />
            {key === "furia" ? "Coach" : "Singapore 2026 coach"}{" "}
            <strong>{coach[0]}</strong>
            <ExternalLink />
          </a>
        )}
      </div>
      {members.length ? (
        <ul className="roster-five" aria-label="Players">
          {members.map((p, i) => {
            const content = (
              <>
                <Portrait player={p} />
                <span className="roster-name">
                  <bdi>{p.nickname}</bdi>
                  {p.player_id && <ArrowRight />}
                </span>
              </>
            );
            return (
              <li key={p.nickname + i}>
                {p.player_id ? (
                  <Link
                    className="roster-member"
                    to={"/players/" + encodeURIComponent(p.player_id)}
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
      ) : (
        <p className="subline">
          There is no verified roster for this team yet.
        </p>
      )}
      {official && official.length < 5 && (
        <p className="subline">
          Valve lists {official.length} players for this ranking date.
        </p>
      )}
    </section>
  );
}
function TeamSeries({ name, data }: { name: string; data: DeskData }) {
  const [saved, setSaved] = useState<Match[]>([]),
    [state, setState] = useState("loading"),
    [retry, setRetry] = useState(0),
    [limit, setLimit] = useState(6);
  const key = clubKey(name);
  const belongs = (m: Match) =>
    [m.team1_name, m.team2_name].some((t) => clubKey(t) === key);
  useEffect(() => {
    const c = new AbortController();
    setState("loading");
    const qs = new URLSearchParams({
      resource: "matches",
      history: "1",
      team: name,
      limit: "100",
    });
    fetch("/api/catalog?" + qs, {
      signal: AbortSignal.any([c.signal, AbortSignal.timeout(9000)]),
    })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((raw) => {
        if (c.signal.aborted) return;
        if (!raw?.ok || !Array.isArray(raw.data)) throw Error();
        setSaved(
          raw.data
            .filter(
              (m: Match) =>
                m?.match_id && m.team1_name && m.team2_name && belongs(m),
            )
            .map((m: Match) => ({ ...m, status: "finished" })),
        );
        setState("ready");
      })
      .catch(() => {
        if (!c.signal.aborted) setState("error");
      });
    return () => c.abort();
  }, [name, retry]);
  const matches = allMatches(data).filter(belongs);
  const current = new Set(matches.map((m) => m.match_id));
  const results = [
    ...new Map(
      [...saved, ...matches.filter(isFinal)].map((m) => [m.match_id, m]),
    ).values(),
  ].sort((a, b) =>
    (b.starts_at || b.match_date || "").localeCompare(
      a.starts_at || a.match_date || "",
    ),
  );
  const schedule = matches
    .filter((m) => !isFinal(m) && m.status !== "cancelled")
    .sort((a, b) => (a.starts_at || "z").localeCompare(b.starts_at || "z"));
  return (
    <>
      {!!schedule.length && (
        <>
          <div className="section-heading">
            <h2>Scheduled matches</h2>
          </div>
          <div className="match-list">
            {schedule.map((m) => (
              <MatchRow key={m.match_id} match={m} data={data} showDate />
            ))}
          </div>
        </>
      )}
      <div className="section-heading roster-head">
        <h2>Recent results</h2>
        <Link
          className="action-link"
          to={"/history?team=" + encodeURIComponent(name)}
        >
          Full archive <ArrowRight />
        </Link>
      </div>
      {!!results.length && (
        <div className="match-list">
          {results.slice(0, limit).map((m) => (
            <MatchRow
              key={m.match_id}
              match={m}
              data={data}
              archive={!current.has(m.match_id)}
              showDate
            />
          ))}
        </div>
      )}
      {results.length > limit && (
        <Button
          className="load-more"
          variant="outline"
          onClick={() => setLimit((n) => n + 10)}
        >
          Show more results
        </Button>
      )}
      {state === "loading" && !results.length && (
        <p role="status">Loading results…</p>
      )}
      {state === "error" && (
        <State
          title="Archive unavailable"
          description="Some older results may be missing."
        >
          <Button variant="outline" onClick={() => setRetry((n) => n + 1)}>
            Retry results
          </Button>
        </State>
      )}
      {state === "ready" && !results.length && (
        <State
          title="No verified results yet"
          description="This archive covers Tier 1 and selected Tier 2 tournaments."
        >
          <Link className="action-link" to="/matches">
            Browse matches <ArrowRight />
          </Link>
        </State>
      )}
    </>
  );
}
export function Teams({ data }: { data: DeskData }) {
  const { "*": selected } = useParams();
  const [query, setQuery] = useState(""),
    [limit, setLimit] = useState(50);
  const [order, sort] = useState<{ field: Column; direction: 1 | -1 }>({
    field: "vrs",
    direction: 1,
  });
  const board = useMemo(() => buildRanking(data), [data]);
  const official = data.snapshot.coverage.vrs;
  const lookup = clubKey(selected || "");
  const item = board.find((n) => clubKey(n.name) === lookup);
  const name =
    item?.name ||
    (selected
      ? data.players.find((p) => p.team_name && clubKey(p.team_name) === lookup)
          ?.team_name
      : undefined);
  if (name) {
    const rating = teamRating(data, name);
    return (
      <>
        <Link className="back-link" to="/teams">
          <ArrowLeft />
          All teams
        </Link>
        <header className="object-header">
          <div>
            <p className="subline">Team profile</p>
            <h1 tabIndex={-1}>
              <Team name={name} data={data} />
            </h1>
            {rating?.ranking_date && (
              <p>Ranking date {dateLabel(rating.ranking_date)}</p>
            )}
          </div>
          <Follow kind="teams" id={teamKey(name)} name={name} />
        </header>
        <div className="profile-facts team-profile-facts">
          <div>
            <span>Official VRS rank</span>
            <strong>{item?.vrs ? "#" + item.vrs : "N/A"}</strong>
          </div>
          <div>
            <span>Model Elo rank</span>
            <strong>{item?.rank ? "#" + item.rank : "N/A"}</strong>
          </div>
          <div>
            <span>VRS points</span>
            <strong>{item?.points ?? "N/A"}</strong>
          </div>
          <div>
            <span>Model Elo</span>
            <strong>{item?.elo?.toFixed(0) ?? "N/A"}</strong>
          </div>
        </div>
        <Roster name={name} data={data} />
        <TeamSeries key={name} name={name} data={data} />
      </>
    );
  }
  if (selected)
    return (
      <State
        title="Team not found"
        description="This team is not in the current directory."
      >
        <Link className="back-link" to="/teams">
          Return to all teams
        </Link>
      </State>
    );
  const rows = board
    .filter(
      (n) =>
        n.name.toLowerCase().includes(query.trim().toLowerCase()) ||
        clubKey(n.name) === clubKey(query),
    )
    .sort((a, b) => {
      const x = a[order.field],
        y = b[order.field];
      if (x === null || y === null)
        return x === y ? a.name.localeCompare(b.name) : x === null ? 1 : -1;
      return (
        order.direction *
          (typeof x === "string"
            ? x.localeCompare(String(y))
            : x - Number(y)) || a.name.localeCompare(b.name)
      );
    });
  function change(field: Column) {
    sort({
      field,
      direction:
        field === order.field
          ? order.direction === 1
            ? -1
            : 1
          : ["diff", "points", "elo"].includes(field)
            ? -1
            : 1,
    });
    setLimit(50);
  }
  return (
    <>
      <header className="page-heading">
        <div>
          <h1 tabIndex={-1}>Team rankings</h1>
          <p>Valve Regional Standings as of {dateLabel(official?.as_of)}</p>
        </div>
        <Link to="/players" className="action-link">
          Players
          <ArrowRight />
        </Link>
      </header>
      <div className="directory-tools">
        <SearchField
          id="team-search"
          label="Find a team"
          value={query}
          onChange={(v) => {
            setLimit(50);
            setQuery(v);
          }}
        />
        <p className="subline" role="status">
          {rows.length} teams
        </p>
      </div>
      <p className="rank-guide">
        Elo ranks {board.filter((n) => n.rank).length} teams by model strength.
        An up arrow means the team ranks higher in Elo than in Valve’s
        standings.
      </p>
      <table className="team-directory rank-table">
        <caption className="sr-only">
          Official standings compared with model Elo. Positions are independent
          of search and sorting.
        </caption>
        <thead>
          <tr>
            {headers.map(([field, label, short]) => (
              <th
                key={field}
                scope="col"
                data-column={field}
                aria-sort={
                  field === order.field
                    ? order.direction === 1
                      ? "ascending"
                      : "descending"
                    : undefined
                }
              >
                <button
                  type="button"
                  onClick={() => change(field)}
                  aria-label={"Sort by " + label}
                >
                  <span className="rank-wide">{label}</span>
                  <span className="rank-short">{short}</span>
                  {order.field !== field ? (
                    <ArrowUpDown />
                  ) : order.direction === 1 ? (
                    <ArrowUp />
                  ) : (
                    <ArrowDown />
                  )}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, limit).map((row) => (
            <tr key={row.name}>
              <th scope="row">
                <Link to={"/teams/" + encodeURIComponent(row.name)}>
                  <Team name={row.name} data={data} />
                </Link>
              </th>
              {headers.slice(1).map(([field]) => (
                <td key={field} data-column={field}>
                  {field === "diff" ? (
                    <Gap value={row.diff} />
                  ) : row[field] === null ? (
                    <span className="missing">N/A</span>
                  ) : field === "elo" ? (
                    row.elo?.toFixed(0)
                  ) : (
                    row[field]
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > limit && (
        <Button
          className="load-more"
          variant="outline"
          onClick={() => setLimit((n) => n + 50)}
        >
          Show more teams ({rows.length - limit} remaining)
        </Button>
      )}
      {!rows.length && (
        <State
          title="No matching teams"
          description="Try another team name or clear the search."
        />
      )}
    </>
  );
}
