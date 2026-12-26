import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { Button } from "./ui/button";
import { MatchRow } from "./match-row";
import { type DeskData, type Player, type Match } from "@/lib/data";

export function useAppearances(player: Player) {
  const [records, setRecords] = useState<Match[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [total, setTotal] = useState(0);
  const [limit, extend] = useState(5);
  const team = player.team_name;
  useEffect(() => {
    if (!team) return;
    const ctl = new AbortController();
    const qs = new URLSearchParams({
      resource: "matches",
      history: "1",
      team,
      player: player.nickname,
      limit: "100",
    });
    setFailed(false);
    fetch("/api/catalog?" + qs, {
      signal: AbortSignal.any([ctl.signal, AbortSignal.timeout(8000)]),
    })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((v) => {
        if (ctl.signal.aborted) return;
        if (
          !v.ok ||
          !Array.isArray(v.data) ||
          v.filters?.player !== player.nickname ||
          v.filters?.team !== team
        )
          throw Error();
        setTotal(v.pagination.total);
        setRecords(v.data.map((m: Match) => ({ ...m, status: "finished" })));
      })
      .catch(() => {
        if (!ctl.signal.aborted) setFailed(true);
      });
    return () => ctl.abort();
  }, [player.nickname, team, attempt]);
  return { records, failed, retry, total, limit, extend };
}
export function Appearances({
  player,
  data,
  view,
}: {
  player: Player;
  data: DeskData;
  view: ReturnType<typeof useAppearances>;
}) {
  const { records, failed, retry, total, limit, extend } = view;
  const team = player.team_name;
  if (!team || (!player.roster && records?.length === 0)) return null;
  return (
    <section className="appearances">
      <div className="section-heading roster-head">
        <div>
          <h2>Recorded appearances</h2>
          <p>
            Only matches that list {player.nickname} in the {team} lineup.
          </p>
        </div>
        <Link
          className="action-link"
          to={"/history?team=" + encodeURIComponent(team)}
        >
          All {team} results <ArrowRight />
        </Link>
      </div>
      {failed ? (
        <div role="status">
          Match archive unavailable.{" "}
          <Button variant="outline" onClick={() => retry((i) => i + 1)}>
            Retry
          </Button>
        </div>
      ) : !records ? (
        <p role="status">Checking lineups…</p>
      ) : records.length === 0 ? (
        <p className="subline">
          There are no confirmed appearances in the archive for this team.
        </p>
      ) : (
        <>
          <div className="match-list">
            {records.slice(0, limit).map((m) => (
              <MatchRow
                key={m.match_id}
                match={m}
                data={data}
                archive
                showDate
              />
            ))}
          </div>
          {limit < records.length && (
            <Button
              className="load-more"
              variant="outline"
              onClick={() => extend((n) => n + 10)}
            >
              More appearances ({records.length - limit} remaining)
            </Button>
          )}
          {total > records.length && (
            <p className="subline">
              Showing the latest {records.length} of {total} appearances.
            </p>
          )}
        </>
      )}
    </section>
  );
}
