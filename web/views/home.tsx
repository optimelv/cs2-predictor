import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Trophy,
  Brackets,
  Crosshair,
  BookOpen,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Team } from "@/components/common";
import { eventIsProductEligible } from "../../docs/lib/snapshot.js";
import {
  allMatches,
  simulatorPath,
  dateLabel,
  timeLabel,
  isFinal,
  probability,
  percent,
  matchPriority,
  matchState,
  number,
  eventPhase,
  winner,
  type Match,
  type DeskData,
} from "@/lib/data";

const seriesPath = (m: Match) => "/matches/" + encodeURIComponent(m.match_id);
const stamp = (m: Match) => Date.parse(m.starts_at || m.match_date || "") || 0;
const stage = (m: Match) =>
  [m.stage_name, m.round_name]
    .filter((s, i, a) => s && a.indexOf(s) === i)
    .join(" · ");
function Spotlight({
  entries,
  data,
}: {
  entries: Match[];
  data: DeskData | null;
}) {
  const [selected, select] = useState("");
  const index = Math.max(
    0,
    entries.findIndex((m) => m.match_id === selected),
  );
  const match = entries[index];
  const change = (step: number) =>
    select(entries[(index + step + entries.length) % entries.length].match_id);
  const odds = match ? probability(match) : null;
  const final = match && isFinal(match);
  return (
    <section className="hero-board" aria-labelledby="spotlight-title">
      <div className="hero-board-heading">
        <h2 id="spotlight-title">
          <Crosshair aria-hidden="true" />
          Spotlight
        </h2>
        {entries.length > 1 && (
          <div className="hero-switch">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Previous series"
              onClick={() => change(-1)}
            >
              <ChevronLeft />
            </Button>
            <span>
              {index + 1} / {entries.length}
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Next series"
              onClick={() => change(1)}
            >
              <ChevronRight />
            </Button>
          </div>
        )}
      </div>
      {!data ? (
        <Skeleton className="min-h-44 flex-1" />
      ) : match ? (
        <>
          <div aria-live="polite" aria-atomic="true" className="featured-score">
            <div className="hero-match" key={match.match_id}>
              <div>
                <h3>{match.event_name}</h3>
                <p>
                  {[stage(match), match.series_format?.toUpperCase()]
                    .filter(Boolean)
                    .join(" · ") || "Series"}
                </p>
              </div>
              <div className="hero-match-teams">
                <Team name={match.team1_name} data={data} linked />
                <div className="scoreline">
                  {final ? (
                    <>
                      <b data-won={winner(match) === match.team1_name}>
                        {number(match.score1) ?? "–"}
                      </b>
                      <span>:</span>
                      <b data-won={winner(match) === match.team2_name}>
                        {number(match.score2) ?? "–"}
                      </b>
                    </>
                  ) : (
                    <strong>
                      {match.status === "live"
                        ? "vs"
                        : timeLabel(match.starts_at)}
                    </strong>
                  )}
                </div>
                <Team name={match.team2_name} data={data} linked />
              </div>
              <p className="featured-date">
                {matchState(match)}
                <span aria-hidden="true">·</span>
                {dateLabel(match.starts_at || match.match_date)}
              </p>
              {!final && odds !== null && (
                <p>
                  Model forecast · {percent(odds)} / {percent(1 - odds)}
                </p>
              )}
            </div>
          </div>
          <Link className="score-link" to={seriesPath(match)}>
            Match details <ArrowUpRight />
          </Link>
        </>
      ) : (
        <div className="score-paused">
          <CalendarDays />
          <h3>No series scheduled</h3>
          <Link to="/history">
            Browse past results <ArrowRight />
          </Link>
        </div>
      )}
    </section>
  );
}

function SectionLink({
  title,
  to,
  label,
}: {
  title: string;
  to: string;
  label: string;
}) {
  return (
    <div className="desk-section-head">
      <h2>{title}</h2>
      <Link to={to}>
        {label} <ArrowRight />
      </Link>
    </div>
  );
}

export function Home({ data }: { data: DeskData | null }) {
  const rows = (data ? allMatches(data) : [])
    .filter((m) => matchPriority(m) < 4)
    .sort(
      (a, b) =>
        matchPriority(a) - matchPriority(b) ||
        (isFinal(a) ? stamp(b) - stamp(a) : stamp(a) - stamp(b)),
    );
  const featured = rows.slice(0, 5);
  const upcoming = rows.filter((m) => !isFinal(m));
  const feed = (upcoming.length ? upcoming : rows).slice(0, 5);
  const vrs = data?.snapshot.coverage.vrs;
  const rankings = (vrs?.teams || [])
    .filter((t) => t.rank && t.team_name)
    .sort((a, b) => a.rank! - b.rank!)
    .slice(0, 5);
  const events = (data?.snapshot.coverage.events || [])
    .filter((e) => eventIsProductEligible(e) && eventPhase(e) !== "unscheduled")
    .sort((a, b) => {
      const current = eventPhase(a) === "current";
      if (current !== (eventPhase(b) === "current")) return current ? -1 : 1;
      return current
        ? (a.start_date || "").localeCompare(b.start_date || "")
        : (b.end_date || b.start_date || "").localeCompare(
            a.end_date || a.start_date || "",
          );
    })
    .slice(0, 3);
  // This editorial pairing points to the same two identities as the bundled portraits.
  const comparison =
    "/players?compare=" + encodeURIComponent("hltv:11893,hltv:21167");
  return (
    <div className="landing">
      <div className="lead-grid">
        <section className="home-hero" aria-labelledby="home-title">
          <picture>
            <source
              media="(max-width: 760px)"
              srcSet="/assets/home/matchday-small.webp"
            />
            <img
              src="/assets/home/matchday.webp"
              fetchPriority="high"
              width="1900"
              height="828"
              alt=""
            />
          </picture>
          <div className="hero-copy">
            <div className="eyebrow">
              <i aria-hidden="true" />
              Counter-Strike 2
            </div>
            <h1 id="home-title" tabIndex={-1}>
              Matchday
              <br />
              briefing<span>.</span>
            </h1>
            <p>
              Results, forecasts and brackets for Tier 1 and selected Tier 2
              events.
            </p>
            <div className="hero-actions">
              <Button size="lg" render={<Link to="/matches" />}>
                Open match desk <ArrowRight data-icon="inline-end" />
              </Button>
              <Link to="/events">
                View events <ArrowUpRight />
              </Link>
            </div>
          </div>
        </section>
        <Spotlight data={data} entries={featured} />
      </div>
      {data && (
        <>
          <div className="lead-grid">
            <section className="home-feed">
              <SectionLink
                title={upcoming.length ? "On the schedule" : "Latest results"}
                to="/matches"
                label="All matches"
              />
              {feed.length ? (
                <div className="score-list">
                  {feed.map((m) => {
                    const done = isFinal(m);
                    return (
                      <Link
                        key={m.match_id}
                        className="score-row"
                        to={seriesPath(m)}
                      >
                        <div className="series-label">
                          <span>{m.event_name}</span>
                          <small>
                            {stage(m) ||
                              m.series_format?.toUpperCase() ||
                              matchState(m)}
                          </small>
                        </div>
                        <span
                          className="home-side"
                          data-won={winner(m) === m.team1_name}
                        >
                          <Team name={m.team1_name} data={data} />
                        </span>
                        <strong className="mini-score">
                          {done ? (
                            <>
                              {number(m.score1) ?? "–"}
                              <span>:</span>
                              {number(m.score2) ?? "–"}
                            </>
                          ) : m.status === "live" ? (
                            "Live"
                          ) : (
                            timeLabel(m.starts_at)
                          )}
                        </strong>
                        <span
                          className="home-side"
                          data-won={winner(m) === m.team2_name}
                        >
                          <Team name={m.team2_name} data={data} />
                        </span>
                        <time>
                          {dateLabel(m.starts_at || m.match_date).replace(
                            / \d{4}$/,
                            "",
                          )}
                        </time>
                        <ChevronRight />
                      </Link>
                    );
                  })}
                </div>
              ) : (
                <Link className="score-link" to="/history">
                  Open the results archive <ArrowRight />
                </Link>
              )}
            </section>
            <section className="home-ranks">
              <SectionLink
                title="Valve rankings"
                to="/teams"
                label="All teams"
              />
              <div className="ranking-list">
                <div className="ranking-date">
                  <span>
                    <Trophy />
                    Global VRS
                  </span>
                  <span>{dateLabel(vrs?.as_of)}</span>
                </div>
                {rankings.map((t) => (
                  <Link
                    className="rank-row"
                    key={t.rank}
                    to={"/teams/" + encodeURIComponent(t.team_name)}
                  >
                    <span>{String(t.rank).padStart(2, "0")}</span>
                    <Team name={t.team_name} data={data} />
                    <strong>
                      {number(t.points)?.toLocaleString("en-GB") ?? "—"}{" "}
                      <small>pts</small>
                    </strong>
                  </Link>
                ))}
                {!rankings.length && (
                  <p>Standings unavailable for this update.</p>
                )}
              </div>
            </section>
          </div>
          {events.length > 0 && (
            <section>
              <SectionLink
                title="Tournaments"
                to="/events"
                label="All events"
              />
              <div className="tournament-shelf">
                {events.map((e, i) => (
                  <Link key={e.id} to={"/events/" + encodeURIComponent(e.id)}>
                    <img
                      alt=""
                      loading="lazy"
                      src={
                        "/assets/home/" +
                        ["dust2", "inferno", "ancient"][i] +
                        "-oil.webp"
                      }
                    />
                    <div>
                      <span>
                        {eventPhase(e) === "archive"
                          ? "Archive"
                          : "On the calendar"}{" "}
                        · {dateLabel(e.start_date)}
                      </span>
                      <h3>{e.name}</h3>
                    </div>
                    <ArrowUpRight />
                  </Link>
                ))}
              </div>
            </section>
          )}
          <section>
            <SectionLink
              title="Inside the game"
              to="/players"
              label="All players"
            />
            <div className="desk-tools">
              <Link to={comparison} className="duel">
                <div>
                  <span>Player comparison</span>
                  <h3>ZywOo vs donk</h3>
                </div>
                <div className="duel-art">
                  <img alt="" loading="lazy" src="/assets/players/zywoo.jpg" />
                  <img alt="" loading="lazy" src="/assets/players/donk.jpg" />
                </div>
                <ArrowUpRight />
              </Link>
              <a href={simulatorPath(data)}>
                <Brackets />
                <div>
                  <h3>
                    {data?.snapshot.major_projection?.event_id
                      ? "Tournament simulator"
                      : "Classic tools"}
                  </h3>
                  <p>
                    {data?.snapshot.major_projection?.event_name
                      ? "Model replay · " +
                        data.snapshot.major_projection.event_name
                      : "Open the classic event desk."}
                  </p>
                </div>
                <ArrowUpRight />
              </a>
              <Link to="/evidence">
                <BookOpen />
                <div>
                  <h3>Behind the forecasts</h3>
                  <p>See the model, its record and data sources.</p>
                </div>
                <ArrowUpRight />
              </Link>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
