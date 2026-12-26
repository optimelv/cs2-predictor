import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { Team } from "./common";
import {
  winner,
  dateLabel,
  timeLabel,
  matchState,
  isFinal,
  probability,
  percent,
  number,
  type DeskData,
  type Match,
} from "@/lib/data";
export function MatchRow({
  match: m,
  data,
  pickedTeam,
  archive = false,
  showDate = false,
}: {
  match: Match;
  data: DeskData | null;
  pickedTeam?: string;
  archive?: boolean;
  showDate?: boolean;
}) {
  const done = archive || isFinal(m),
    p = probability(m);
  return (
    <Link
      className="match-row"
      data-state={done ? "result" : "fixture"}
      to={
        (archive ? "/history/" : "/matches/") + encodeURIComponent(m.match_id)
      }
    >
      <div className="match-time">
        <strong>
          {archive || showDate
            ? dateLabel(m.match_date || m.starts_at)
            : done && timeLabel(m.starts_at) === "Time pending"
              ? "Final"
              : timeLabel(m.starts_at)}
        </strong>
        {!(
          done &&
          !archive &&
          !showDate &&
          timeLabel(m.starts_at) === "Time pending"
        ) && <span>{archive ? "Final" : matchState(m)}</span>}
      </div>
      <div className="match-pair">
        {[m.team1_name, m.team2_name].map((name, i) => (
          <div key={i} data-won={winner(m) === name}>
            <Team name={name} data={data} />
            <strong>
              {done
                ? (number(i === 0 ? m.score1 : m.score2) ?? "N/A")
                : p === null
                  ? "N/A"
                  : percent(i === 0 ? p : 1 - p)}
            </strong>
          </div>
        ))}
      </div>
      <div className="match-context">
        {!done && p !== null && (
          <div className="match-edge" aria-hidden="true">
            <span style={{ transform: `scaleX(${p})` }} />
          </div>
        )}
        <span>{m.event_name}</span>
        <span>
          {m.series_format
            ? m.series_format.toUpperCase() +
              (done && !m.round_name && !m.stage_name && !archive ? "" : ", ")
            : ""}
          {done
            ? m.round_name || m.stage_name || (archive ? "Archived result" : "")
            : p === null
              ? "Forecast unavailable"
              : "Model estimate"}
        </span>
        {pickedTeam && <span>Your pick: {pickedTeam}</span>}
      </div>
      <ArrowRight className="row-arrow" />
    </Link>
  );
}
