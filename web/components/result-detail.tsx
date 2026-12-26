import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import {
  dateLabel,
  timeLabel,
  number,
  percent,
  type DeskData,
  type Match,
} from "@/lib/data";
import { Button } from "@/components/ui/button";
import { Lineups } from "./lineup";
import { Crest } from "./crest";

type MapRow = NonNullable<Match["map_results"]>[number] & {
  picked_by?: string;
};
type Result = Omit<Match, "maps"> & { maps?: (MapRow | string)[] };
function sameMatch(m: Result, r: Result) {
  return (
    r.match_id === m.match_id &&
    r.team1_name === m.team1_name &&
    r.team2_name === m.team2_name &&
    r.score1 === m.score1 &&
    r.score2 === m.score2
  );
}
export function ResultDetail({
  match,
  data,
  stored = false,
}: {
  match: Result;
  data: DeskData | null;
  stored?: boolean;
}) {
  const [saved, setSaved] = useState<Result>(),
    [error, setError] = useState(false),
    [attempt, retry] = useState(0);
  useEffect(() => {
    if (stored) return;
    const ctl = new AbortController();
    setError(false);
    const qs = new URLSearchParams({
      resource: "matches",
      history: "1",
      id: match.match_id,
      detail: "full",
    });
    fetch("/api/catalog?" + qs, {
      signal: AbortSignal.any([ctl.signal, AbortSignal.timeout(8000)]),
    })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((res) => {
        if (ctl.signal.aborted) return;
        if (!res?.ok || !Array.isArray(res.data)) throw Error();
        if (res.data[0] && sameMatch(match, res.data[0])) setSaved(res.data[0]);
      })
      .catch(() => {
        if (!ctl.signal.aborted) setError(true);
      });
    return () => ctl.abort();
  }, [
    attempt,
    stored,
    match.match_id,
    match.score1,
    match.score2,
    match.team1_name,
    match.team2_name,
  ]);
  const row = saved && sameMatch(match, saved) ? saved : match;
  const savedMaps = (row.maps || []).filter(
    (m): m is MapRow => !!m && typeof m === "object" && !!m.map_name,
  );
  const maps = (
    savedMaps.length
      ? savedMaps
      : row.map_results?.length
        ? row.map_results
        : match.map_results || []
  ).filter(
    (m) =>
      (!m.status || /^(finished|ended|completed|final)$/i.test(m.status)) &&
      number(m.score1) !== null &&
      number(m.score2) !== null &&
      m.score1 !== m.score2,
  ) as MapRow[];
  const games = match.game_results?.length
    ? match.game_results
    : row.game_results || [];
  const f = row.forecast ?? data?.circuit?.forecasts?.[match.match_id];
  const start = Date.parse(match.starts_at || row.starts_at || "");
  const forecast =
    f &&
    f.team1_name === match.team1_name &&
    f.team2_name === match.team2_name &&
    Number.isFinite(f.prob_team1) &&
    f.prob_team1 >= 0 &&
    f.prob_team1 <= 1 &&
    Date.parse(f.recorded_at) < start
      ? f
      : undefined;
  const teams = [match.team1_name, match.team2_name];
  const count = maps.length || games.length;
  const lineups = {
    team1: row.lineups?.team1?.length
      ? row.lineups.team1
      : match.lineups?.team1,
    team2: row.lineups?.team2?.length
      ? row.lineups.team2
      : match.lineups?.team2,
  };
  return (
    <div className="post-match">
      <section className="series-summary">
        <div className="section-heading roster-head">
          <h3>Map breakdown</h3>
        </div>
        {count ? (
          <ol className="map-timeline">
            {Array.from({ length: count }, (_, i) => {
              const m = maps[i],
                g = games.find((game) => game.position === i + 1);
              const winner = m
                ? m.score1! > m.score2!
                  ? teams[0]
                  : teams[1]
                : g?.winner_name;
              const seconds =
                g && g.winner_name === winner ? g.seconds : undefined;
              return (
                <li key={i}>
                  <span className="map-index">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <div>
                    <strong>{m?.map_name || "Map " + (i + 1)}</strong>
                    {m?.picked_by && <small>{m.picked_by} pick</small>}
                  </div>
                  <span className="map-winner">
                    {winner && <Crest name={winner} />}
                    <bdi>{winner || "Unknown"}</bdi>
                  </span>
                  {m ? (
                    <span
                      className="rounds"
                      aria-label={
                        teams[0] +
                        " " +
                        m.score1 +
                        ", " +
                        teams[1] +
                        " " +
                        m.score2
                      }
                    >
                      <b data-win={winner === teams[0]}>{m.score1}</b>
                      <i>:</i>
                      <b data-win={winner === teams[1]}>{m.score2}</b>
                    </span>
                  ) : (
                    <span className="map-won">Won</span>
                  )}
                  <time>
                    {seconds
                      ? Math.floor(seconds / 60) +
                        ":" +
                        String(seconds % 60).padStart(2, "0")
                      : ""}
                  </time>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="subline">Only the series score was recorded.</p>
        )}
        {count > 0 && !maps.length && (
          <p className="subline">
            Only map winners and durations are available.
          </p>
        )}
        {maps.length > 0 && (
          <p className="subline">
            Round scores show {teams[0]} first and {teams[1]} second.
          </p>
        )}
      </section>
      <section className="series-summary">
        <div className="section-heading roster-head">
          <h3>Pre-match forecast</h3>
          {forecast && (
            <p>
              {dateLabel(forecast.recorded_at)} at{" "}
              {timeLabel(forecast.recorded_at)}
            </p>
          )}
        </div>
        {forecast ? (
          <>
            <div className="forecast-sides">
              {teams.map((n, i) => (
                <div key={n}>
                  <span>{n}</span>
                  <strong>
                    {percent(i ? 1 - forecast.prob_team1 : forecast.prob_team1)}
                  </strong>
                </div>
              ))}
            </div>
            <div className="forecast-track" aria-hidden="true">
              <div style={{ width: percent(forecast.prob_team1) }} />
            </div>
            <p className="subline">
              {forecast.prob_team1 === 0.5
                ? "The model rated both teams equally."
                : "The model favoured " +
                  teams[forecast.prob_team1 > 0.5 ? 0 : 1] +
                  "."}{" "}
              {match.winner_name && match.winner_name + " won the series."}
            </p>
          </>
        ) : (
          <p className="subline">
            No forecast was saved before this match started.
          </p>
        )}
      </section>
      <Lineups
        key={row.match_id + String(!!row.box_scores)}
        match={{ ...row, lineups }}
        maps={maps}
        data={data}
        recorded
      />
      {error && (
        <div role="status">
          Archive unavailable.{" "}
          <Button variant="outline" onClick={() => retry((n) => n + 1)}>
            Retry details
          </Button>
        </div>
      )}
      {stored && data && (
        <div className="profile-actions">
          {teams.map((n) => (
            <Link
              className="action-link"
              key={n}
              to={"/teams/" + encodeURIComponent(n)}
            >
              {n} profile
              <ArrowRight />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
