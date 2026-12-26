# StrikeSignal

**Unfinished. Further development is currently on hold.** [Open StrikeSignal](https://cs2-predictor-ebon.vercel.app/)

StrikeSignal is a CS2 match and tournament intelligence product. It combines pre-veto probabilities, map-aware reads, live series state, event-format simulations, and Valve Regional Standings in one responsive desk.

## Product surfaces

- Match desk with live, upcoming, and completed series filters
- Stable shareable match rooms that restore the selected date, series, forecast, and veto context
- Browser-local saved picks with frozen probabilities and automatic result scoring
- Personal Signal Center for probability movement, closing lines, vetoes, lineups, match starts, and results
- Veto-aware map outlooks with low-data safeguards
- Format-native event rooms for Swiss, GSL, knockout, double elimination, round robin, and custom stage graphs
- Shareable event rooms that preserve the active overview, schedule, bracket, format, or field view
- Shareable Pick'Em routes that preserve custom Swiss results and recalculate the success probability against current model state
- Universal tournament trees that merge official scores with projected future rounds
- Complete tournament fields, official team crests, title shares, and projected opening paths
- Player explorer with team rosters, HLTV Rating 3.0, map sample, and seven skill dimensions
- Shareable two-player comparisons with synchronized form charts, production metrics, trait leads, and map-by-map samples
- Clickable team intelligence profiles and universal team/player/event search
- Historical matchup explorer with lineup-era splits, recent meetings, and map-by-map comparisons
- Official VRS table with a separate movement forecast

The implemented release scope and next product bets are tracked in [`ROADMAP.md`](ROADMAP.md).

## Architecture

The frontend consumes a normalized, versioned snapshot and does not depend on any collector implementation. Stable event and match IDs, source normalization, format settings, live upserts, and build-time validation are documented in [`contracts/README.md`](contracts/README.md).

The hosted collector implements `GET /api/live-snapshot`. Snapshot contract `1.1` carries event stages, schedule and result rows, series scores, map order, map results, veto text, players, and match lineups. The browser merges those updates without replacing richer tournament fields, player profiles, or format definitions.

When Oracle Always Free capacity is unavailable, the same endpoint serves `docs/data/live-snapshot.json`, the last verified Tier 1/2 snapshot promoted by the scheduled GitHub Actions collector. It never exposes an unfiltered lower-tier feed and keeps the product operational without pretending the persistent worker is healthy.

Eligible match lineups are promoted into lightweight live player records even when a collector does not publish a separate player array. Only players attached to already accepted Tier 1/2 matches cross this boundary; the browser merges their current team and nickname without replacing richer ratings, traits, map profiles, or career timelines.

The historical explorer lazy-loads `docs/data/history.json`, a compact contract generated from the normalized warehouse with `npm run build:history`. It contains only Tier 1/2 product rows; verified completed live matches are appended during the same refresh that updates predictions, players, and event state. The same contract powers searchable event archives, historical result ledgers, participant records, and reconstructed playoff brackets.

Player contract `1.3` adds verified Tier 1/2 series timelines, map-by-map rating/ADR/K-D splits, event form, and roster-era summaries. The browser exposes these as Overview, Maps, and Career views while the live promotion path preserves and incrementally extends the same history.

Swiss projection contracts declare their owning `event_id`. This keeps the tournament renderer independent from a hard-coded Major name: a future event activates the same interactive bracket and Pick'Em route when its promoted projection supplies stable seeds, rounds, and official result overlays.

Personal signals use a versioned browser-local contract keyed by stable match ID. It stores a bounded probability timeline, the final pre-match closing line, and relevant changes for followed teams, events, or saved picks. The same shape is intentionally portable to future account sync; the current release does not pretend anonymous local data is cloud-backed.

The portable model registry evaluates challengers on purged chronological folds. A challenger is promoted only when log loss improves without material Brier, accuracy, or calibration regression globally and across eligible Tier 1, Tier 2, BO1, BO3, and BO5 slices. Online rows are chronology-checked and repaired from the verified match archive before every run; otherwise the last verified champion remains active in both Python exports and the browser runtime.

Segment calibration is promoted independently from model weights. The active `tier2-shrink-v1` layer reduces overconfident Tier 2 probabilities only after improving Tier 2 log loss, Brier, and ECE without harming aggregate accuracy or loss gates. Prediction rows carry the calibration version and shrink factor so refreshes and registry syncs remain idempotent.

The refresh pipeline runs hourly at minute 17 and uses the persistent Oracle worker. HTTP 403/429 responses stop the request and use the existing retry delay; automatic challenge solving and the alternate GitHub-runner collector are disabled. If the persistent snapshot is unavailable, publication preserves the last verified release. The freshness gate still rejects future or stale source timestamps before model evaluation and publication. The legacy `flaresolverr` backend is disabled; use `FETCH_BACKEND=scrapling-http` or `scrapling` (challenge solving disabled).

The existing Always Free Micro worker also runs historical backfill independently of live-feed success. Live and backfill jobs reuse one browser, recycled after ten sessions; each backfill batch collects two overlap-checked pages, pauses 30 seconds between pages, and waits 60 seconds between batches. Match details are cached for 15 minutes, or 24 hours for completed matches with player statistics; live matches and changed results are refreshed. `/healthz` reports backfill enablement, cursor, last progress, errors, and stalls separately from live freshness. The Oracle Liquipedia timer collects five teams every 15 minutes; GitHub imports the cached evidence. These schedules govern collection on Oracle; GitHub's scheduled publication can be delayed.

For the native systemd worker, `infra/oracle/Caddyfile.native` records the ingress allowlist. Set `WORKER_HOST`, validate the configuration, then reload Caddy. `/player-profiles` must reach the worker: missing or incorrect bearer tokens must return 401, while the cloud publisher uses `ARCHIVE_BEARER_TOKEN`. An omitted route returns 404 and prevents profile publication even when collection succeeds. Player image files stay on the HLTV CDN; raw diagnostic HTML stays on Oracle.

The Docker image installs the pinned HTTP-adapter dependencies and Compose selects `scrapling-http`; no challenge-solving sidecar is started. Set `ARCHIVE_BEARER_TOKEN` in the Compose environment to enable authenticated archive/profile publication. Container CI builds the actual image and checks successful and blocked requests against an internal fixture with external networking disabled.

`Refresh verified player profiles` publishes the authenticated Oracle profile cache independently of match collection. It runs hourly or on manual dispatch, merges through the existing profile validator, runs the full product checks, and commits only `players.json` and its browser bundle. Original field dates remain intact; an expired match snapshot still fails the separate match/model publication gate.

## Match detail coverage

The regular release checks the open [Cito API](https://citoapi.com/cs2-dataset/) and [cs2-api.org](https://cs2-api.org/cs2-dataset/) CS2 sample after results are verified. The sample is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). StrikeSignal filters the records, aligns the two sides, and derives totals for unchanged lineups. The free window can lag behind play. The latest coverage appears under Data & model. A failed refresh preserves existing records.

The [Singapore Major archive](https://www.cs2majors.com/singapore-2026/) provides a dated set of tournament totals and supplementary map scores. The [BO3.gg final](https://bo3.gg/matches/natus-vincere-vs-furia-13-12-2026) supplies its series and four player scorecards. These are historical observations. Neither is used to infer future lineups. The photo update checks the [CS2 Majors directory](https://www.cs2majors.com/players/) for new team and nickname pairs, stores links only and never downloads portraits. The regular job does not crawl BO3.gg or HLTV for reports.

Use `python3 -B scripts/test_scorecards.py` for offline checks. Replay the four CSV tables with `python3 -B scripts/sync_scorecards.py --folder <sample> --data <copy-of-docs-data>`. For a live source check replace `--folder <sample>` with `--refresh`. Duplicate identities, map conflicts and implausible scores are rejected. Only the match detail endpoint returns the full scorecard. A player appearance query returns just that player's recorded maps.

## Development

Use Node.js 24 (also used by CI). JSON snapshots live in `docs/data/`; browser bundles loaded by the page live in `docs/vendor/`. The Python exporters and refresh workflow must update both together.

```bash
npm install
npm run check
npm run dev
```

Charts use a progressively loaded shadcn/Recharts module. Edit `ui/charts/engine.tsx` or `ui/components/ui/chart.tsx`, then run `npm run build:charts` to regenerate `docs/vendor/chart-engine.js` (also included in `npm run check`). Dependency licences and source revisions are documented in `ui/THIRD_PARTY_NOTICES.md`.

With the preview running, `npm run test:browser` checks desktop/mobile layouts, keyboard navigation, themes, vetoes, follows and player comparisons. Python model checks run with `python -m unittest work.cs2_predictor.test_live_promotion work.cs2_predictor.test_portable_model work.cs2_predictor.test_roster_features work.cs2_predictor.test_validation`; worker checks run with `python -m unittest discover -s infra/oracle/worker`. Install NumPy/scikit-learn for the model checks and `infra/oracle/worker/requirements.txt` for the worker checks.

Vercel is the release target. The unused Netlify development CLI and its transitive image toolchain have been removed; the optional Netlify function adapters remain covered by contract tests. CI audits the complete npm dependency tree, including development dependencies.

Vercel builds the static product from `docs/` and serves API routes from `api/`.

## Public catalog

`GET /api/catalog` exposes the current Tier-1/2 product catalog. Add `resource=matches`, `events`, `players`, `rankings`, or `brackets`; optional filters include `team`, `event`, `status`, `region`, `q`, date bounds, `limit`, and `cursor`. Historical matches require `history=true`. Full match/player detail and bracket state require an exact ID, keeping default responses compact.

Match forecasts can be embedded with `/embed/?match=<stable-match-id>`. The responsive card reads the public catalog, includes current model probability, predicted winner, maps, event context, and a link back to the complete Match Room. When a verified prediction is unavailable it shows a pending state rather than inventing a probability.

Event paths can be embedded with `/embed/bracket/?event=<stable-event-id>`. The responsive bracket compiles organizer-published lanes, Major Swiss projections, playoff rounds, or the verified match schedule into one versioned view and links every known series back to its Match Room.

## Tournament selection

The public match feed uses `roman-imperium-floor-v1` in `docs/lib/event-policy.json`, shared by the collector, Python export/model intake and browser/API filters. Roman Imperium main events are the reference for smaller professional LANs. International Tier 1 main events, CCT Europe main series, Roman Imperium, ESL Challenger main events and Thunderpick World Championship remain eligible. Qualifiers, CCT Challengers/Contenders, non-European regional CCT and ESL Challenger League cups are excluded even when an older snapshot labels them Tier 1/2. Unreviewed Tier 2 events stay pending even if a legacy snapshot called them B-Tier. This is an explicit product selection, not a claim that every edition has equal competitive strength; prize money alone is not a reliable threshold.

Historical source records and model training evidence are retained for traceability. The current feed and historical queries apply the public selection policy; no raw archive is deleted. Player profiles distinguish dated three-month averages from the partial recorded series/map samples.
