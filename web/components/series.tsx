import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Team } from "@/components/common";
import {
  dateLabel,
  timeLabel,
  matchState,
  isFinal,
  allMatches,
  type Match,
  type DeskData,
} from "@/lib/data";

export function Series({
  match,
  data,
  formatGuide = false,
  showRound = false,
}: {
  match: Match;
  data: DeskData;
  formatGuide?: boolean;
  showRound?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const first =
      formatGuide && !(match as Match & { team1_source?: unknown }).team1_source
        ? "TBD"
        : match.team1_name,
    second =
      formatGuide && !(match as Match & { team2_source?: unknown }).team2_source
        ? "TBD"
        : match.team2_name;
  const done = !formatGuide && isFinal(match);
  const stored =
    open &&
    done &&
    !allMatches(data).some((m) => m.match_id === match.match_id);
  const winner =
    done && match.score1 != null && match.score2 != null
      ? match.score1 > match.score2
        ? first
        : match.score2 > match.score1
          ? second
          : ""
      : "";
  return (
    <article
      className="series"
      data-match-id={match.match_id}
      data-slot-id={match.slot_id}
    >
      {showRound && (
        <p className="round-context">
          {[
            match.round_name || match.stage_name,
            match.starts_at || match.match_date
              ? dateLabel(match.starts_at || match.match_date)
              : null,
          ]
            .filter(Boolean)
            .join(", ")}
        </p>
      )}
      <div className="series-meta">
        <span>
          {done
            ? "Finished"
            : formatGuide
              ? "Draw not confirmed"
              : matchState(match)}
        </span>
        <span>{match.series_format?.toUpperCase() || "Format pending"}</span>
      </div>
      <div className="series-team" data-winner={winner === first || undefined}>
        <Team name={first} data={data} />
        <span className="score">
          {done && match.score1 != null ? match.score1 : "N/A"}
        </span>
      </div>
      <div className="series-team" data-winner={winner === second || undefined}>
        <Team name={second} data={data} />
        <span className="score">
          {done && match.score2 != null ? match.score2 : "N/A"}
        </span>
      </div>
      {!formatGuide && (
        <Button
          variant="ghost"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
        >
          {open ? "Hide details" : "View series"}
        </Button>
      )}
      {open && (
        <div className="series-details">
          <p>
            {match.starts_at
              ? dateLabel(match.starts_at) +
                (timeLabel(match.starts_at) === "Time pending"
                  ? ""
                  : " at " + timeLabel(match.starts_at))
              : match.match_date
                ? dateLabel(match.match_date) + ", time not recorded"
                : "Start time unavailable"}
          </p>
          <p>
            {done
              ? "Published result"
              : "A scheduled time alone does not establish a result."}
          </p>
          <Link
            to={
              (stored ? "/history/" : "/matches/") +
              encodeURIComponent(match.match_id)
            }
          >
            {stored
              ? "Open stored result"
              : done
                ? "Open result"
                : "Open match analysis"}{" "}
            <ArrowUpRight aria-hidden="true" />
          </Link>
        </div>
      )}
    </article>
  );
}
