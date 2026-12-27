# Published forecast evidence

## Observation boundary

The archive starts with the first eligible production event after installation. No job imports earlier probabilities from local output, Git history, or model reruns. The 86 legacy circuit records at `d00d38d` have 85 historical links and no feature version. Keep them separate from this cohort.

[GitHub deployment status](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#deployment_status) supplies the publication clock and release SHA. The workflow accepts only successful Production receipts from the project's Vercel bot. It runs the default branch's code and reads two JSON files from that exact SHA via the [repository contents API](https://docs.github.com/en/rest/repos/contents#get-repository-content). The existing private writers share a [queued concurrency group](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency). The workflow has no public write permission.

A publication is a pre-match probability included in the production desk's `upcoming_predictions`. The current exporter caps this list at 24. A scheduled match without a published probability, a limited-coverage estimate hidden by the desk, a browser simulation and a live prediction are outside this cohort. The receipt proves deployment of the bundled release. It does not record page views, third-party API overrides or private simulations.

## Files and invariants

- `scripts/archive-forecasts.mjs` appends one line per deployment and PandaScore match ID to private `models/published-forecasts.jsonl`. Repeated deliveries are no-ops. A conflicting replay fails. The release SHA, state digest, provider timestamp, generation, publication and freeze times, model, feature and calibration versions identify the forecast as published. Bump `PROJECTION_FEATURE_VERSION` when the exporter's feature transformations change.
- The publication and the local archive write must both precede the earlier of the declared start and schedule. A later result can only tighten this cutoff. A late job, missing version or unverifiable source cannot create evidence. Missing events can reduce coverage. Never reconstruct a missed observation.
- `scripts/circuit-data.mjs verify` rebuilds private `models/published-forecast-outcomes.json` from current confirmed history. Each eligible revision gets its own result ID and outcome for the originally predicted first team. Require unique provider ID, matching event and tier, stable team IDs, confirmed series length and a valid final score. Reversed sides are aligned by IDs. Conflicts, duplicate identities, forfeits and quarantined matches are excluded. Outcome corrections never edit the observations.
- For one observation per game, join by `forecast_id` and select `primary` (earliest eligible publication). The Tier 2 audit additionally requires `tier == "tier_2"` and `lead_seconds >= 900`. Later releases cannot increase sample size. Only a summary of the first matching forecast is attached to the public result. Neither file feeds training, Elo, or model selection.

## Local verification

Run `node scripts/test-forecast-archive.mjs`, `node scripts/test-refresh-workflow.mjs`, `python -m unittest work.cs2_predictor.test_live_promotion` and `npm run check`. The tests use temporary fixtures. After authorized activation, verify a real successful production event and one later Tier 2 final against their IDs before treating coverage as operational.
