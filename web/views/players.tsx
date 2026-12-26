import { eventLine, majorDate, majorEvent, majorMetrics } from "@/lib/major";
import { MapForm, SeriesForm } from "@/components/map-form";
import { useEffect, useMemo, useState } from "react";
import { rosterDirectory } from "@/lib/roster";
import { Appearances, useAppearances } from "@/components/appearances";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Plus,
  Check,
  ArrowLeftRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Portrait } from "@/components/portrait";
import { Comparison, stat, asOf } from "@/components/comparison";
import { SearchField } from "@/components/search-field";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { State } from "@/components/common";
import { Follow } from "@/components/follow";
import { dateLabel, number, type DeskData, type Player } from "@/lib/data";
import { parsePlayerCompare } from "../../docs/lib/player-compare.js";

function PlayerDetail({
  player,
  data,
  comparison,
}: {
  player: Player;
  data: DeskData;
  comparison: string;
}) {
  const event = eventLine(player);
  const view = useAppearances(player);
  const traits = Object.entries(player.traits || {}).filter(
    ([, value]) => number(value) !== null,
  );
  const timeline = (player.form_timeline || [])
    .filter(
      (r) =>
        Number.isFinite(Date.parse(r.date)) &&
        number(r.rating ?? r.average_rating) !== null,
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  return (
    <>
      <Link className="back-link" to={"/players" + comparison}>
        <ArrowLeft />
        {comparison.includes("compare=")
          ? "Back to comparison"
          : comparison
            ? "Singapore Major"
            : "All players"}
      </Link>
      <header className="object-header">
        <div className="profile-heading">
          <Portrait player={player} />
          <div>
            <p className="subline">
              {player.roster ? "Roster profile" : "Player profile"}
            </p>
            <h1 tabIndex={-1}>{player.nickname}</h1>
            {player.team_name && (
              <Link
                to={"/teams/" + encodeURIComponent(player.team_name)}
                className="profile-team"
              >
                {player.team_name}
                <ArrowRight />
              </Link>
            )}
          </div>
        </div>
        <div className="profile-actions">
          {(!player.roster || event) && (
            <Link
              className="action-link"
              to={
                "/players?" +
                (event &&
                (player.roster || comparison.includes("sample=singapore"))
                  ? "sample=singapore&"
                  : "") +
                "compare=" +
                encodeURIComponent(player.player_id)
              }
            >
              <ArrowLeftRight />
              Compare
            </Link>
          )}
          <Follow kind="players" id={player.player_id} name={player.nickname} />
        </div>
      </header>
      {event && (
        <section className="series-summary major-stats">
          <div className="section-heading roster-head">
            <h2>{majorEvent}</h2>
            <p>Event totals through {dateLabel(majorDate)}</p>
          </div>
          <dl>
            {majorMetrics.map(([key, label, digits]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>{stat(event[key], digits)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {view.records && player.team_name && (
        <MapForm records={view.records} team={player.team_name} />
      )}
      {player.roster ? (
        <section className="series-summary">
          <h2>
            {player.roster.label}
            {player.roster.asOf
              ? " as of " + dateLabel(player.roster.asOf)
              : ""}
          </h2>
          <p className="subline">
            This team record does not include a three-month rating.
          </p>
        </section>
      ) : (
        <>
          <div className="profile-facts">
            <div>
              <span>Rating 3.0</span>
              <strong>{stat(player.rating_3_0, 2)}</strong>
            </div>
            <div>
              <span>Maps in sample</span>
              <strong>{stat(player.maps_3m)}</strong>
            </div>
            <div>
              <span>Statistics through</span>
              <strong>{asOf(player.stats_through_date)}</strong>
            </div>
          </div>
          <p className="subline profile-source">
            Three-month sample. N/A means the source has no recorded value.
          </p>
          <Tabs defaultValue="profile">
            <TabsList aria-label="Player view">
              <TabsTrigger value="profile">Profile</TabsTrigger>
              <TabsTrigger value="form">
                Recorded form ({timeline.length})
              </TabsTrigger>
              <TabsTrigger value="maps">
                Maps ({player.map_profile?.length || 0})
              </TabsTrigger>
            </TabsList>
            <TabsContent value="profile">
              <div className="section-heading">
                <h2>Playing style</h2>
                <p>
                  Source date {asOf(player.traits_through_date)}. Scores out of
                  100.
                </p>
              </div>
              {traits.length ? (
                <div className="traits">
                  {traits.map(([name, value]) => (
                    <div className="trait" key={name}>
                      <span>{name[0].toUpperCase() + name.slice(1)}</span>
                      <div className="trait-track">
                        <span
                          style={{
                            width:
                              Math.min(100, Math.max(0, Number(value))) + "%",
                          }}
                        />
                      </div>
                      <strong>{stat(value)}</strong>
                    </div>
                  ))}
                </div>
              ) : (
                <State
                  title="Playing-style data is unavailable"
                  description="The cache has no verified traits for this player. Try another profile from the player directory."
                />
              )}
            </TabsContent>
            <TabsContent value="form">
              <div className="section-heading">
                <h2>Recorded series</h2>
                <p>
                  Only matches stored with a source date and rating are shown.
                </p>
              </div>
              <SeriesForm records={timeline} />
              {timeline.length ? (
                <div className="data-table">
                  <div className="data-row table-head">
                    <span>Date</span>
                    <span>Opponent</span>
                    <span>Rating</span>
                  </div>
                  {timeline
                    .slice()
                    .reverse()
                    .map((row, i) => (
                      <div className="data-row" key={row.date + i}>
                        <span>{dateLabel(row.date)}</span>
                        <span>
                          {row.opponent_name || "Opponent not recorded"}
                        </span>
                        <strong>
                          {stat(row.rating ?? row.average_rating, 2)}
                        </strong>
                      </div>
                    ))}
                </div>
              ) : (
                <State
                  title="No verified form history"
                  description="The profile values above remain available with their own source dates. Return to Profile to view them."
                />
              )}
            </TabsContent>
            <TabsContent value="maps">
              <div className="section-heading">
                <h2>Map profile</h2>
                <p>Average rating and last recorded date on each map.</p>
              </div>
              {player.map_profile?.length ? (
                <div className="data-table">
                  <div className="data-row table-head">
                    <span>Map</span>
                    <span>Sample</span>
                    <span>Rating</span>
                  </div>
                  {player.map_profile.map((row) => (
                    <div className="data-row" key={row.map_name}>
                      <span>
                        {row.map_name}
                        <small className="map-stamp">
                          {asOf(row.last_date)}
                        </small>
                      </span>
                      <span>{stat(row.maps)} maps</span>
                      <strong>{stat(row.average_rating, 2)}</strong>
                    </div>
                  ))}
                </div>
              ) : (
                <State
                  title="No verified map splits"
                  description="The source cache has no map-level records for this player. Return to Profile for the available statistics."
                />
              )}
            </TabsContent>
          </Tabs>
        </>
      )}
      <Appearances player={player} data={data} view={view} />
    </>
  );
}
export function Players({ data }: { data: DeskData }) {
  const { "*": selected } = useParams(),
    [params, setParams] = useSearchParams();
  const [query, setQuery] = useState(""),
    [limit, setLimit] = useState(36);
  const [editing, setEditing] = useState<number | null>(null);
  const [order, setOrder] = useState("rating");
  const directory = useMemo(() => rosterDirectory(data), [data]);
  const current = directory.find((p) => p.player_id === selected);
  const major = params.get("sample") === "singapore";
  const sample = major ? directory.filter((p) => !!eventLine(p)) : directory;
  const eligible = major ? sample : data.players;
  const compare = eligible.length
    ? parsePlayerCompare(
        params.get("compare"),
        eligible.map((p) => p.player_id),
      )
    : [];
  const context = (ids: string[]) => {
    const query = new URLSearchParams();
    if (major) query.set("sample", "singapore");
    if (ids.length) query.set("compare", ids.join(","));
    return query.size ? "?" + query.toString() : "";
  };
  const rows = (compare.length ? eligible : sample)
    .filter((p) =>
      [p.nickname, p.team_name, eventLine(p)?.nickname]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    )
    .sort(
      (a, b) =>
        (order === "name"
          ? 0
          : order === "maps"
            ? major
              ? eventLine(b)!.maps - eventLine(a)!.maps
              : (number(b.maps_3m) ?? -1) - (number(a.maps_3m) ?? -1)
            : major
              ? eventLine(b)!.rating - eventLine(a)!.rating
              : (number(b.rating_3_0) ?? -1) - (number(a.rating_3_0) ?? -1)) ||
        a.nickname.localeCompare(b.nickname),
    );
  useEffect(() => setLimit(36), [query, order, major]);
  const duel = compare.map((id) => eligible.find((p) => p.player_id === id)!);
  const slot = duel.length === 2 ? editing : null;
  function focusPicker() {
    requestAnimationFrame(() =>
      document.getElementById("player-search")?.focus(),
    );
  }
  function update(ids: string[]) {
    setQuery("");
    setEditing(null);
    const next = new URLSearchParams(params);
    ids.length ? next.set("compare", ids.join(",")) : next.delete("compare");
    setParams(next, { replace: true });
    requestAnimationFrame(() => {
      document
        .querySelector<HTMLElement>("main h1")
        ?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    });
  }
  function toggleCompare(id: string) {
    if (compare.includes(id)) return update(compare.filter((x) => x !== id));
    if (slot !== null)
      return update(compare.map((x, i) => (slot === i ? id : x)));
    if (compare.length < 2) update([...compare, id]);
  }
  if (!data.players.length && !current?.roster)
    return (
      <>
        <header className="page-heading">
          <h1 tabIndex={-1}>Players</h1>
        </header>
        <State
          title="Player profiles unavailable"
          description="Refresh to try again. Your comparison stays in the link."
        >
          <Link to="/matches" className="back-link">
            Open the match centre
          </Link>
        </State>
      </>
    );
  if (current)
    return (
      <PlayerDetail
        key={current.player_id}
        player={current}
        data={data}
        comparison={context(compare)}
      />
    );
  if (selected)
    return (
      <State
        title="Player not found"
        description="This profile is not part of the published player cache."
      >
        <Link className="back-link" to="/players">
          Return to player directory
        </Link>
      </State>
    );
  return (
    <>
      {duel.length > 0 && (
        <Link
          className="back-link"
          to={"/players" + context([])}
          onClick={() => {
            setEditing(null);
            setQuery("");
          }}
        >
          <ArrowLeft />
          {major ? "Singapore Major" : "All players"}
        </Link>
      )}
      <header className="page-heading" data-comparing={!!duel.length}>
        <div>
          <h1 tabIndex={-1}>{duel.length ? "Compare players" : "Players"}</h1>
          {!duel.length && (
            <p>
              {major
                ? "Explore player stats from the " + majorEvent + "."
                : "Open a profile or choose two players to compare."}
            </p>
          )}
        </div>
        {!duel.length && (
          <span className="count">{sample.length} profiles</span>
        )}
      </header>
      {duel.length > 0 && (
        <Comparison
          players={duel}
          tournamentOnly={major}
          onChange={update}
          editing={slot}
          onPick={(i) => {
            setEditing(i);
            focusPicker();
          }}
        />
      )}
      {(duel.length < 2 || slot !== null) && (
        <>
          {duel.length > 0 && (
            <div className="picker-heading">
              <h2>
                {slot === null
                  ? "Choose an opponent"
                  : "Replace " + duel[slot].nickname}
              </h2>
              {slot !== null && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setQuery("");
                    setEditing(null);
                  }}
                >
                  Cancel
                </Button>
              )}
            </div>
          )}
          {!duel.length && (
            <nav aria-label="Player sample" className="sample-nav">
              <Link aria-current={!major ? "page" : undefined} to="/players">
                All profiles
              </Link>
              <Link
                aria-current={major ? "page" : undefined}
                to="/players?sample=singapore"
              >
                Singapore Major
              </Link>
            </nav>
          )}
          <div className="directory-tools">
            <SearchField
              id="player-search"
              label="Find a player or team"
              value={query}
              onChange={setQuery}
            />
            <select
              aria-label="Sort players by"
              value={order}
              onChange={(e) => setOrder(e.target.value)}
            >
              <option value="rating">Highest rating</option>
              <option value="maps">Most maps</option>
              <option value="name">Name A–Z</option>
            </select>
          </div>
          <p className="results-count" role="status">
            {rows.length} {rows.length === 1 ? "profile" : "profiles"}
            {major ? " from one tournament." : ". Ratings cover three months."}
          </p>
          {!!rows.length && (
            <div className="player-grid" data-major={major}>
              <div className="directory-columns" aria-hidden="true">
                <span>Player / Team</span>
                <span>{major ? "Rating" : "Rating 3.0"}</span>
                <span>Maps</span>
                <span>{major ? "ADR" : "Stats through"}</span>
                {major && <span className="event-kd">K/D</span>}
                <span>Compare</span>
              </div>
              {rows.slice(0, limit).map((player) => {
                const chosen = compare.includes(player.player_id);
                const line = major ? eventLine(player) : null;
                return (
                  <article className="player-card" key={player.player_id}>
                    <Link
                      className="player-profile-link"
                      to={
                        "/players/" +
                        encodeURIComponent(player.player_id) +
                        context(compare)
                      }
                    >
                      <Portrait player={player} />
                      <div>
                        <h2 id={"profile-name-" + player.player_id}>
                          {line?.nickname ?? player.nickname}
                        </h2>
                        <p>{player.team_name || "Team unknown"}</p>
                      </div>
                    </Link>
                    {line ? (
                      <>
                        <strong>
                          <span className="sr-only">Rating </span>
                          {stat(line.rating, 2)}
                        </strong>
                        <span>
                          <span className="sr-only">Maps </span>
                          {line.maps}
                        </span>
                        <span className="stat-date">
                          <span className="sr-only">ADR </span>
                          {stat(line.adr, 1)}
                        </span>
                        <span className="event-kd">
                          <span className="sr-only">K/D </span>
                          {stat(line.kd, 2)}
                        </span>
                      </>
                    ) : player.roster ? (
                      <span className="roster-details">
                        {eventLine(player) ? "Tournament stats" : "Roster only"}
                      </span>
                    ) : (
                      <>
                        <strong>
                          <span className="sr-only">Rating 3.0 </span>
                          {stat(player.rating_3_0, 2)}
                        </strong>
                        <span>
                          <span className="sr-only">Maps </span>
                          {stat(player.maps_3m)}
                        </span>
                        <span className="stat-date">
                          <span className="sr-only">Stats through </span>
                          {asOf(player.stats_through_date)}
                        </span>
                      </>
                    )}
                    {(line || !player.roster) && (
                      <Button
                        variant={chosen ? "default" : "outline"}
                        size="icon"
                        aria-label={
                          chosen
                            ? "Remove from comparison"
                            : slot !== null
                              ? "Choose " + player.nickname
                              : "Compare player"
                        }
                        title={
                          chosen
                            ? "Remove " + player.nickname
                            : "Compare " + player.nickname
                        }
                        aria-pressed={chosen}
                        aria-describedby={"profile-name-" + player.player_id}
                        onClick={() => toggleCompare(player.player_id)}
                      >
                        {chosen ? <Check /> : <Plus />}
                      </Button>
                    )}
                  </article>
                );
              })}
            </div>
          )}
          {!rows.length && (
            <State
              title="No matching player profiles"
              description="Try a different nickname or team."
            >
              <Button variant="outline" onClick={() => setQuery("")}>
                Clear search
              </Button>
            </State>
          )}
          {rows.length > limit && (
            <Button
              className="load-more"
              variant="outline"
              onClick={() => setLimit(limit + 36)}
            >
              Show more players ({rows.length - limit} remaining)
            </Button>
          )}
        </>
      )}
    </>
  );
}
