import { rosterPortrait, rosterDirectory } from "@/lib/roster";
import { playerPortraitFor } from "../../docs/lib/player-portraits.js";
import { Link } from "react-router-dom";
import {
  dateLabel,
  timeLabel,
  number,
  percent,
  allMatches,
  isFinal,
  type DeskData,
} from "@/lib/data";
export function Evidence({ data }: { data: DeskData }) {
  const reports = data.snapshot.coverage.reports;
  const registry = data.snapshot.model_registry,
    baseline = registry?.baseline,
    evaluation = registry?.monitoring?.champion_metrics || baseline?.metrics,
    slices = registry?.monitoring?.champion_slices || baseline?.slices,
    profiles = data.players.filter((p) => number(p.rating_3_0) !== null),
    directory = rosterDirectory(data),
    portraits = directory.filter(
      (p) => rosterPortrait(p) || p.provider_image || playerPortraitFor(p),
    ),
    matches = allMatches(data);
  return (
    <>
      <header className="page-heading">
        <div>
          <h1 tabIndex={-1}>Data &amp; model</h1>
          <p>
            What this release contains, when it was checked and what remains
            unverified.
          </p>
        </div>
      </header>
      <div className="evidence-grid">
        <section className="evidence-section">
          <h2>Match coverage</h2>
          <p>
            {data.snapshot.coverage.fixture_provider === "pandascore"
              ? "PandaScore Fixtures supplies the current schedule, match status and series results. The Oracle cache checks the provider every five minutes. Published model forecasts update separately."
              : "This view retains the previously published source snapshot."}
          </p>
          <p>
            Tier 1 and curated Tier 2 main events. Qualifiers, academy leagues
            and lower-tier regional cups are excluded by the shared product
            filter.
          </p>
          <dl className="evidence-list">
            <div>
              <dt>Last successful match-source check</dt>
              <dd>
                {data.snapshot.coverage.last_verified_utc ? (
                  <>
                    {dateLabel(data.snapshot.coverage.last_verified_utc)}
                    {" at "}
                    {timeLabel(data.snapshot.coverage.last_verified_utc)}
                  </>
                ) : (
                  "Not verified"
                )}
              </dd>
            </div>
            <div>
              <dt>Series in the loaded snapshot</dt>
              <dd>{matches.length}</dd>
            </div>
            <div>
              <dt>Source-confirmed finished series</dt>
              <dd>{matches.filter(isFinal).length}</dd>
            </div>
          </dl>
          <p>
            Refresh checks our cached feed. When the upstream source is blocked,
            the last verified data stays available with its original date. A
            passed start time does not prove a result. New picks require a
            current source check and a verified future start.
          </p>
          <Link className="back-link" to="/matches">
            Open match desk →
          </Link>
        </section>
        {reports && reports.series > 0 && (
          <section className="evidence-section">
            <h2>Match detail coverage</h2>
            <p>
              Tracked PandaScore results through {dateLabel(reports.through)},
              excluding forfeits. Older archives have separate coverage.
            </p>
            <dl className="evidence-list">
              {[
                [
                  "Series with all map scores",
                  reports.complete,
                  reports.series,
                ],
                [
                  "Series with a saved forecast",
                  reports.forecasts,
                  reports.series,
                ],
                [
                  "Series with player stats on every map",
                  reports.playerSeries,
                  reports.series,
                ],
                [
                  "Scored maps with player stats",
                  reports.playerMaps,
                  reports.maps,
                ],
              ].map(([label, n, total]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    {n} / {total}
                  </dd>
                </div>
              ))}
            </dl>
            <p>
              Maps and individual results can arrive later than the final score.
              A tournament roster does not confirm who played in a specific
              match.
            </p>
            <Link className="back-link" to="/history">
              Browse results <span aria-hidden="true">→</span>
            </Link>
          </section>
        )}
        <section className="evidence-section">
          <h2>Player profiles and images</h2>
          <dl className="evidence-list">
            <div>
              <dt>Cached profiles</dt>
              <dd>{data.players.length}</dd>
            </div>
            <div>
              <dt>Additional roster profiles</dt>
              <dd>{directory.length - data.players.length}</dd>
            </div>
            <div>
              <dt>Profiles with stored Rating 3.0</dt>
              <dd>{profiles.length}</dd>
            </div>
            <div>
              <dt>Profiles with a stored portrait URL</dt>
              <dd>{portraits.length}</dd>
            </div>
          </dl>
          <p>
            Check each sample date before comparing players. If a portrait fails
            to load, its initials stay in place. An unavailable value is never
            counted as zero.
          </p>
          <p>Closing and clutching are measured separately.</p>
          <Link className="back-link" to="/players">
            Browse player profiles →
          </Link>
        </section>
        <section className="evidence-section">
          <h2>Model evidence</h2>
          <p>
            These figures come from matches set aside for testing. They cannot
            guarantee future performance or betting returns. An estimate
            calculated after a match is not a pre-match prediction.
          </p>
          <dl className="evidence-list">
            <div>
              <dt>Accuracy on held-out matches</dt>
              <dd>{percent(evaluation?.accuracy)}</dd>
            </div>
            <div>
              <dt>Brier score (lower is better)</dt>
              <dd>
                {number(evaluation?.brier)?.toFixed(3) ?? "Not published"}
              </dd>
            </div>
            <div>
              <dt>Evaluated held-out series</dt>
              <dd>
                {registry?.monitoring?.champion_test_rows ?? "Not published"}
              </dd>
            </div>
            <div>
              <dt>Model trained through</dt>
              <dd>{dateLabel(registry?.champion?.trained_through)}</dd>
            </div>
            <div>
              <dt>Registry generated</dt>
              <dd>{dateLabel(registry?.generated_at_utc)}</dd>
            </div>
          </dl>
          {slices
            ?.filter((s) => s.dimension === "tier")
            .map((s) => (
              <p key={s.key}>
                {s.key === "tier_1" ? "Tier 1" : "Tier 2"}:{" "}
                {percent(s.metrics.accuracy)} accuracy across {s.rows} evaluated
                series.
              </p>
            ))}
        </section>
        <section className="evidence-section">
          <h2>Match and player credits</h2>
          <p>
            Selected CS2 maps and scorecards come from the{" "}
            <a href="https://citoapi.com/cs2-dataset/">Cito API</a> and{" "}
            <a href="https://cs2-api.org/cs2-dataset/">cs2-api.org dataset</a>,
            licensed under{" "}
            <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
            . We matched series, aligned team order and calculated series
            totals. For series we calculate ourselves, average damage is
            weighted by rounds.
          </p>
          <p>
            The{" "}
            <a href="https://www.cs2majors.com/singapore-2026/">
              Singapore Major archive
            </a>{" "}
            supplies event totals and map results. The final’s player stats come
            from{" "}
            <a href="https://bo3.gg/matches/natus-vincere-vs-furia-13-12-2026">
              BO3.gg
            </a>
            , including{" "}
            <a href="https://bo3.gg/matches/natus-vincere-vs-furia-13-12-2026/dust2">
              Dust2
            </a>
            ,{" "}
            <a href="https://bo3.gg/matches/natus-vincere-vs-furia-13-12-2026/ancient">
              Ancient
            </a>
            ,{" "}
            <a href="https://bo3.gg/matches/natus-vincere-vs-furia-13-12-2026/inferno">
              Inferno
            </a>{" "}
            and{" "}
            <a href="https://bo3.gg/matches/natus-vincere-vs-furia-13-12-2026/cache">
              Cache
            </a>
            . Tournament ratings have their own time window.
          </p>
          <p>
            Team marks and portraits come from the teams, PandaScore, BLAST,
            <a href="https://futesports.gg/teams/cs2">FUT Esports</a>,{" "}
            <a href="https://prosettings.net/players/fr3nd/">ProSettings</a>,
            previous profile records and{" "}
            <a href="https://www.cs2majors.com/credits/">CS2 Majors</a>.
            Initials appear when a portrait is unavailable.
          </p>
        </section>
        <section className="evidence-section">
          <h2>Privacy and saved picks</h2>
          <p>
            Following and picks are stored in this browser. They are not an
            account backup and will not transfer automatically to another
            device. Private browsing or blocked storage can prevent persistence.
          </p>
          <p>
            Match times use your browser's local time zone. Source dates are
            preserved during refreshes.
          </p>
        </section>
      </div>
    </>
  );
}
