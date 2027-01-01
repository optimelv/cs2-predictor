// Production observations only. Never run the model or infer a publication from git time.
import { createHash } from "node:crypto";
import { readFile, appendFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { eventIsProductEligible } from "../docs/lib/snapshot.js";
import { requireUsableFeed } from "../docs/lib/live-feed.js";
import { completeSeries, seriesLength } from "../docs/lib/history-identity.js";

const repo = "optimelv/cs2-predictor";
const archive = "models/published-forecasts.jsonl";
const id = (n) => Number.isSafeInteger(n) && n > 0;
const text = (s) => typeof s === "string" && s.trim().length > 0;
const probability = (p) => Number.isFinite(p) && p >= 0 && p <= 1;
const utc = (value) =>
  typeof value === "string" && /T.*(Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN;
const kickoff = (row) => Math.min(utc(row.starts_at), utc(row.scheduled_at ?? row.starts_at));
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const uniqueTeams = (m) =>
  id(m.team1_pandascore_id) && id(m.team2_pandascore_id) && m.team1_pandascore_id !== m.team2_pandascore_id;
const key = (deployment, match) => "vercel:" + deployment + ":" + match;

export function productionReceipt(event, sha) {
  const { deployment: d, deployment_status: s, repository } = event;
  const vercel = (actor) => actor?.id === 35613825 && actor.login === "vercel[bot]";
  if (
    repository?.full_name !== repo ||
    !vercel(d?.creator) ||
    !vercel(s?.creator) ||
    d.environment !== "Production" ||
    s.environment !== "Production" ||
    s.state !== "success" ||
    !id(d.id) ||
    !id(s.id) ||
    d.sha !== sha ||
    !/^[a-f0-9]{40}$/.test(sha) ||
    s.deployment_url !== "https://api.github.com/repos/" + repo + "/deployments/" + d.id ||
    !/^https:\/\/cs2-predictor-[a-z0-9]+-aldistrongforce-1241s-projects\.vercel\.app\/?$/.test(
      s.environment_url || s.target_url,
    ) ||
    !(utc(d.created_at) <= utc(s.created_at))
  )
    throw Error("Unverified production deployment");
  return { deployment_id: d.id, status_id: s.id, release_sha: sha, recorded_at: s.created_at };
}

function valid(f) {
  return (
    f.schema === 1 &&
    id(f.deployment_id) &&
    id(f.status_id) &&
    /^[a-f0-9]{40}$/.test(f.release_sha) &&
    /^[a-f0-9]{64}$/.test(f.state_sha256) &&
    /^pandascore:[1-9]\d*$/.test(f.source_match_id) &&
    (f.match_id === f.source_match_id || /^hltv:\d+$/.test(f.match_id)) &&
    f.forecast_id === key(f.deployment_id, f.source_match_id) &&
    text(f.event_id) &&
    (f.best_of === null || [1, 3, 5, 7].includes(f.best_of)) &&
    uniqueTeams(f) &&
    text(f.team1_name) &&
    text(f.team2_name) &&
    f.team1_name !== f.team2_name &&
    ["tier_1", "tier_2"].includes(f.tier) &&
    probability(f.prob_team1) &&
    f.prob_team1 > 0 &&
    f.prob_team1 < 1 &&
    text(f.model) &&
    text(f.feature_version) &&
    text(f.state_policy) &&
    (f.tier !== "tier_2" || (text(f.calibration_version) && probability(f.calibration_shrink))) &&
    utc(f.observed_at) <= utc(f.generated_at) &&
    utc(f.generated_at) <= utc(f.recorded_at) &&
    utc(f.recorded_at) <= utc(f.frozen_at) &&
    utc(f.frozen_at) < kickoff(f)
  );
}

export async function readArchive(path = archive) {
  let raw;
  try {
    raw = await readFile(path, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return [];
    throw e;
  }
  if (!raw.endsWith("\n")) throw Error("Truncated forecast archive");
  const rows = raw
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
  if (!rows.every(valid) || new Set(rows.map((f) => f.forecast_id)).size !== rows.length)
    throw Error("Invalid or duplicate forecast evidence");
  return rows;
}

// The same match can appear in many releases. Replaying a deployment never
// changes a row, even when it arrives after the match or has a new status ID.
export async function freeze(
  event,
  sha,
  release,
  feed,
  path = archive,
  clock = () => new Date().toISOString(),
) {
  const receipt = productionReceipt(event, sha);
  const { coverage, model_state: state, upcoming_predictions: predictions } = release;
  if (
    feed.source !== "pandascore" ||
    coverage?.fixture_provider !== feed.source ||
    utc(coverage.last_verified_utc) !== utc(feed.fetched_at_utc) ||
    !Array.isArray(predictions)
  )
    throw Error("Release and production feed disagree");
  const matches = new Map(requireUsableFeed(feed).matches.map((m) => [m.match_id, m]));
  const existing = new Map((await readArchive(path)).map((f) => [f.forecast_id, f]));
  const model = state.portable_model,
    calibration = model.segment_calibration;
  const state_sha256 = digest(state);
  const applied = new Set(state.applied_result_ids || []);
  const pending = [],
    seen = new Set();
  const now = clock();
  if (!(utc(receipt.recorded_at) <= utc(now))) throw Error("Production and archive clocks disagree");
  let expired = 0,
    rejected = 0;
  for (const p of predictions) {
    // The product hides unmodelled fixtures (web/lib/desk.ts, probability).
    if (!/^(upcoming|scheduled|not_started)$/i.test(p.status) || p.model_coverage === "limited") continue;
    if (seen.has(p.match_id)) throw Error("Duplicate prediction in release");
    seen.add(p.match_id);
    const m = matches.get(p.match_id);
    if (
      !m ||
      m.status !== "upcoming" ||
      !eventIsProductEligible(m) ||
      applied.has(m.match_id) ||
      applied.has(m.source_match_id) ||
      [m, p].some(
        (x) =>
          x.forfeit ||
          x.game_results?.length ||
          x.map_results?.length ||
          x.score1 != null ||
          x.score2 != null ||
          x.winner_name != null,
      ) ||
      ["source", "event_id", "team1_name", "team2_name", "product_tier", "series_format"].some(
        (k) => p[k] !== m[k],
      ) ||
      utc(p.starts_at) !== utc(m.starts_at) ||
      p.model_version !== model.version ||
      p.calibration_version !== calibration?.version ||
      (p.product_tier === "tier_2" && p.calibration_shrink !== calibration?.tier_2_shrink)
    ) {
      rejected++;
      continue;
    }
    const forecast_id = key(receipt.deployment_id, m.source_match_id);
    const old = existing.get(forecast_id);
    const row = {
      schema: 1,
      forecast_id,
      ...receipt,
      frozen_at: now,
      observed_at: feed.fetched_at_utc,
      generated_at: release.generated_at_utc,
      match_id: m.match_id,
      source_match_id: m.source_match_id,
      event_id: m.event_id,
      team1_pandascore_id: m.team1_pandascore_id,
      team2_pandascore_id: m.team2_pandascore_id,
      team1_name: m.team1_name,
      team2_name: m.team2_name,
      tier: m.product_tier,
      starts_at: m.starts_at,
      scheduled_at: m.scheduled_at ?? null,
      best_of: seriesLength(m),
      prob_team1: p.prob_team1,
      model: p.model_version,
      feature_version: p.feature_version,
      calibration_version: p.calibration_version ?? null,
      calibration_shrink: p.calibration_shrink ?? null,
      state_policy: state.state_policy,
      state_sha256,
    };
    if (old) {
      if (
        digest(old) !==
        digest({ ...row, recorded_at: old.recorded_at, status_id: old.status_id, frozen_at: old.frozen_at })
      )
        throw Error("Conflicting replay of immutable deployment");
      continue;
    }
    if (utc(now) >= kickoff(m)) {
      expired++;
      continue;
    }
    if (!valid(row)) {
      rejected++;
      continue;
    }
    pending.push(row);
  }
  // Read the clock again after validation. A slow job must never be backdated.
  if (pending.length) {
    const frozen_at = clock();
    if (!(utc(frozen_at) >= utc(now))) throw Error("Archive clock regressed");
    const timely = pending.filter((f) => utc(frozen_at) < kickoff(f));
    expired += pending.length - timely.length;
    if (timely.length)
      await appendFile(path, timely.map((f) => JSON.stringify({ ...f, frozen_at }) + "\n").join(""));
    return { appended: timely.length, expired, rejected };
  }
  return { appended: 0, expired, rejected };
}

// One unambiguous result per provider ID. Recompute links on every refresh,
// so corrections can remove a link without rewriting the original prediction.
export function reconcileForecasts(history, rows) {
  const results = new Map();
  for (const m of history.matches) {
    if (m.forecast?.forecast_id) delete m.forecast;
    if (m.source !== "pandascore" || !m.source_match_id) continue;
    results.set(m.source_match_id, results.has(m.source_match_id) ? null : m);
  }
  for (const m of history.quarantined_matches || []) results.set(m.source_match_id, null);
  const outcomes = [];
  let series = 0,
    tier2 = 0;
  for (const f of rows
    .slice()
    .sort((a, b) => utc(a.recorded_at) - utc(b.recorded_at) || a.deployment_id - b.deployment_id)) {
    const m = results.get(f.source_match_id);
    if (
      !m ||
      !m.match_id ||
      m.forfeit ||
      (m.status && m.status !== "finished") ||
      !completeSeries(m) ||
      !seriesLength(m) ||
      (f.best_of != null && f.best_of !== seriesLength(m)) ||
      m.event_id !== f.event_id ||
      m.tier !== f.tier ||
      !(utc(f.frozen_at) < kickoff(m))
    )
      continue;
    const direct =
      m.team1_pandascore_id === f.team1_pandascore_id && m.team2_pandascore_id === f.team2_pandascore_id;
    const reversed =
      m.team1_pandascore_id === f.team2_pandascore_id && m.team2_pandascore_id === f.team1_pandascore_id;
    if (!direct && !reversed) continue;
    const lead = Math.floor((Math.min(kickoff(m), kickoff(f)) - utc(f.recorded_at)) / 1000);
    outcomes.push({
      forecast_id: f.forecast_id,
      result_id: m.match_id,
      lead_seconds: lead,
      team1_won: direct ? m.score1 > m.score2 : m.score2 > m.score1,
      primary: !m.forecast,
    });
    if (m.forecast) continue; // One first publication per final, never overwrite legacy evidence.
    m.forecast = {
      forecast_id: f.forecast_id,
      recorded_at: f.recorded_at,
      starts_at: f.starts_at,
      model: f.model,
      feature_version: f.feature_version,
      team1_name: m.team1_name,
      team2_name: m.team2_name,
      prob_team1: direct ? f.prob_team1 : 1 - f.prob_team1,
      lead_seconds: lead,
    };
    series++;
    if (f.tier === "tier_2" && lead >= 900) tier2++;
  }
  return { outcomes, series, tier2 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.env.GITHUB_EVENT_NAME !== "deployment_status") throw Error("Expected deployment_status");
  const read = async (path) => JSON.parse(await readFile(path, "utf8"));
  const event = await read(process.env.GITHUB_EVENT_PATH);
  const counts = await freeze(
    event,
    process.env.GITHUB_SHA,
    await read("published/predictions.json"),
    await read("published/live-snapshot.json"),
  );
  console.log("Published forecasts", counts);
  if (counts.rejected || counts.expired)
    console.warn("::warning::Some published forecasts lacked proof or missed the pre-match cutoff.");
}
