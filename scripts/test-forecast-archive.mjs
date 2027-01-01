import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { freeze, productionReceipt, readArchive, reconcileForecasts } from "./archive-forecasts.mjs";
import { historyRowsFromLive } from "./promote-live-snapshot.mjs";
import { queryCatalog } from "../server/catalog.js";

const at = (hhmm) => "2027-01-03T" + hhmm + ":00Z";
const bot = { id: 35613825, login: "vercel[bot]" };
const sha = "a".repeat(40);
const repo = "optimelv/cs2-predictor";
function publication(id, time) {
  return {
    repository: { full_name: repo },
    deployment: { id, sha, creator: bot, created_at: time, environment: "Production" },
    deployment_status: {
      id: id + 50,
      state: "success",
      creator: bot,
      environment: "Production",
      created_at: time,
      deployment_url: "https://api.github.com/repos/" + repo + "/deployments/" + id,
      environment_url: "https://cs2-predictor-abc123xyz-aldistrongforce-1241s-projects.vercel.app",
    },
  };
}
const event = publication(10, at("09:10"));
const fixture = {
  source: "pandascore",
  match_id: "hltv:123",
  source_match_id: "pandascore:34",
  pandascore_match_id: 34,
  event_id: "pandascore:series:9",
  event_name: "CCT Europe Series 9",
  product_tier: "tier_2",
  status: "upcoming",
  starts_at: at("10:05"),
  scheduled_at: at("10:00"),
  series_format: "bo3",
  team1_name: "Alpha",
  team2_name: "PARIVISION",
  team1_pandascore_id: 701,
  team2_pandascore_id: 702,
};
const feed = {
  source: "pandascore",
  model_eligible_since_utc: at("00:00"),
  fetched_at_utc: at("09:00"),
  matches: [fixture],
};
const prediction = {
  ...fixture,
  prob_team1: 0.6,
  model_version: "test-model",
  feature_version: "test-features",
  calibration_version: "tier2-shrink-v1",
  calibration_shrink: 0.5,
};
const release = {
  generated_at_utc: at("09:05"),
  coverage: { fixture_provider: "pandascore", last_verified_utc: at("09:00") },
  model_state: {
    state_policy: "ranked_top120",
    portable_model: {
      version: "test-model",
      segment_calibration: { version: "tier2-shrink-v1", tier_2_shrink: 0.5 },
    },
  },
  upcoming_predictions: [prediction],
};
const finished = {
  ...fixture,
  status: "finished",
  team2_name: "PVISION",
  match_id: "pandascore:34",
  score1: 2,
  score2: 1,
  winner_name: "Alpha",
};
const finalFeed = { ...feed, fetched_at_utc: at("12:00"), matches: [finished] };
const [result] = historyRowsFromLive(finalFeed);
assert.equal(result.source_match_id, fixture.source_match_id);
assert.equal(result.team2_pandascore_id, 702);
for (const patch of [
  { environment: "Preview" },
  { state: "failure" },
  { creator: { ...bot, id: 1 } },
  { deployment_url: "wrong" },
  { environment_url: "https://another-project.vercel.app" },
  { created_at: at("09:00") },
  { created_at: "2027-01-03T09:10:00" },
]) {
  assert.throws(() =>
    productionReceipt({ ...event, deployment_status: { ...event.deployment_status, ...patch } }, sha),
  );
}
assert.throws(() => productionReceipt(event, "b".repeat(40)));
assert.throws(() => productionReceipt({ ...event, repository: { full_name: "test/fork" } }, sha));
const dir = await mkdtemp(join(tmpdir(), "forecast-test-"));
try {
  const path = join(dir, "models/published-forecasts.jsonl");
  await mkdir(join(dir, "models"));
  const save = (patch = {}, now = at("09:12"), receipt = event, m = fixture) =>
    freeze(
      receipt,
      sha,
      { ...release, upcoming_predictions: [{ ...prediction, ...patch }] },
      { ...feed, matches: [m] },
      path,
      () => now,
    );
  for (const patch of [
    { status: "live" },
    { status: "finished" },
    { status: "postponed" },
    { score1: 0 },
    { winner_name: "Alpha" },
    { model_coverage: "limited" },
    { prob_team1: 0 },
    { prob_team1: 1 },
    { prob_team1: null },
    { prob_team1: 1.02 },
    { prob_team1: false },
    { feature_version: null },
    { model_version: "other" },
    { calibration_shrink: 1 },
    { product_tier: "tier_1" },
    { team2_name: "Beta" },
    { starts_at: null },
    { match_id: "hltv:999" },
    { game_results: [{}] },
  ])
    assert.equal((await save(patch)).appended, 0);
  for (const patch of [
    { team1_pandascore_id: null },
    { team2_pandascore_id: 701 },
    { status: "live" },
    { score1: 1 },
    { forfeit: true },
    { scheduled_at: "unknown" },
    { map_results: [{}] },
  ])
    assert.equal((await save({}, at("09:12"), event, { ...fixture, ...patch })).appended, 0);
  assert.equal(
    (await save({}, at("09:12"), event, { ...fixture, event_name: "CCT Europe Qualifier" })).appended,
    0,
  );
  assert.equal((await save({}, at("10:00"))).expired, 1);
  assert.equal((await save({}, at("10:06"), publication(9, at("10:05")))).expired, 1);
  assert.equal((await save({}, at("09:12"), publication(9, at("09:04")))).rejected, 1);
  await assert.rejects(save({}, at("09:09")), /disagree/);
  await assert.rejects(
    freeze(event, sha, release, { ...feed, matches: [fixture, fixture] }, path, () => at("09:12")),
    /duplicate/,
  );
  await assert.rejects(
    freeze(event, sha, { ...release, upcoming_predictions: [prediction, prediction] }, feed, path, () =>
      at("09:12"),
    ),
    /Duplicate/,
  );
  for (const match of [fixture.match_id, fixture.source_match_id]) {
    const contaminated = { ...release, model_state: { ...release.model_state, applied_result_ids: [match] } };
    assert.equal((await freeze(event, sha, contaminated, feed, path, () => at("09:12"))).rejected, 1);
  }
  const times = [at("09:59"), at("10:00")];
  assert.equal((await freeze(event, sha, release, feed, path, () => times.shift())).expired, 1);
  assert.deepEqual(await readArchive(path), []);
  assert.equal((await save()).appended, 1);
  const bytes = await readFile(path);
  const [first] = await readArchive(path);
  assert.equal(first.feature_version, "test-features");
  assert.equal(first.recorded_at, at("09:10"));
  assert.equal(first.frozen_at, at("09:12"));
  assert.equal((await save({}, at("10:30"))).appended, 0);
  await assert.rejects(save({ prob_team1: 0.4 }), /Conflicting replay/);
  assert.deepEqual(await readFile(path), bytes);
  assert.equal((await save({ prob_team1: 0.35 }, at("09:51"), publication(11, at("09:50")))).appended, 1);
  const rows = await readArchive(path);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], first);
  const top = { ...fixture, product_tier: "tier_1", event_name: "IEM Test" };
  const topRelease = {
    ...release,
    upcoming_predictions: [{ ...prediction, ...top, calibration_shrink: null }],
  };
  const tierOne = join(dir, "tier1.jsonl");
  assert.equal(
    (await freeze(event, sha, topRelease, { ...feed, matches: [top] }, tierOne, () => at("09:12"))).appended,
    1,
  );
  assert.equal((await readArchive(tierOne))[0].tier, "tier_1");
  const history = { matches: [{ ...result }] };
  const linked = reconcileForecasts(history, rows.toReversed());
  assert.equal(linked.series, 1);
  assert.equal(linked.tier2, 1);
  assert.deepEqual(
    linked.outcomes.map((v) => [v.primary, v.team1_won, v.lead_seconds]),
    [
      [true, true, 3000],
      [false, true, 600],
    ],
  );
  assert.equal(history.matches[0].forecast.prob_team1, 0.6);
  assert.equal(history.matches[0].forecast.team2_name, "PVISION");
  assert.deepEqual(reconcileForecasts(history, rows), linked);
  assert.equal(reconcileForecasts({ matches: [{ ...result }] }, rows.slice(1)).tier2, 0);
  assert.equal(reconcileForecasts({ matches: [{ ...result, scheduled_at: at("09:25") }] }, rows).tier2, 1);
  assert.equal(reconcileForecasts({ matches: [{ ...result, scheduled_at: at("09:24") }] }, rows).tier2, 0);
  const swapped = {
    ...result,
    team1_pandascore_id: 702,
    team2_pandascore_id: 701,
    team1_name: "PVISION",
    team2_name: "Alpha",
    score1: 1,
    score2: 2,
  };
  assert.equal(reconcileForecasts({ matches: [swapped] }, rows).outcomes[0].team1_won, true);
  assert.equal(swapped.forecast.prob_team1, 0.4);
  for (const patch of [
    { team1_pandascore_id: 703 },
    { source_match_id: "pandascore:35" },
    { team2_pandascore_id: null },
    { tier: "tier_1" },
    { event_id: "other" },
    { status: "live" },
    { score1: 1, score2: 0 },
    { score_conflicts: [{}] },
    { best_of: 5 },
    { best_of: null },
    { winner_name: "PVISION" },
    { forfeit: true },
    { starts_at: at("09:12") },
    { scheduled_at: at("09:09") },
  ]) {
    const row = { ...history.matches[0], ...patch };
    assert.equal(reconcileForecasts({ matches: [row] }, rows).series, 0);
    assert.equal(row.forecast, undefined);
  }
  assert.equal(reconcileForecasts({ matches: [result, { ...result, match_id: "hltv:5" }] }, rows).series, 0);
  assert.equal(reconcileForecasts({ matches: [result], quarantined_matches: [result] }, rows).series, 0);
  const other = join(dir, "invalid.jsonl");
  await writeFile(other, Buffer.concat([bytes, bytes]));
  await assert.rejects(readArchive(other), /duplicate/);
  await writeFile(other, "{");
  await assert.rejects(readArchive(other), /Truncated/);

  // The actual release commands, then the catalog read by the result page.
  const data = join(dir, "docs/data");
  await mkdir(data, { recursive: true });
  const put = (name, obj) => writeFile(join(data, name + ".json"), JSON.stringify(obj));
  const read = async (name) => JSON.parse(await readFile(join(data, name + ".json"), "utf8"));
  const run = (mode) =>
    execFileSync(process.execPath, [resolve("scripts/circuit-data.mjs"), mode], {
      cwd: dir,
      env: { ...process.env, GITHUB_STEP_SUMMARY: "" },
      encoding: "utf8",
    });
  await put("live-snapshot", finalFeed);
  await put("history", { contract_version: "1.0", matches: [] });
  await put("circuit", { teams: [], forecasts: {} });
  await put("predictions", release);
  run("capture");
  assert.match(run("verify"), /1 Tier 2 finals/);
  const published = await read("history");
  const res = queryCatalog(
    "matches",
    { history: published, live: finalFeed },
    { history: "true", detail: "full", id: finished.match_id },
  );
  assert.equal(res.data.length, 1);
  assert.equal(res.data[0].forecast.forecast_id, first.forecast_id);
  assert.equal(res.data[0].forecast.prob_team1, 0.6);
  assert.equal(res.data[0].forecast.state_sha256, undefined);
  assert.deepEqual((await read("circuit")).forecasts, {});
  run("capture");
  run("verify");
  assert.deepEqual(await read("history"), published);
  assert.deepEqual(await readArchive(path), rows);
  const links = async () =>
    JSON.parse(await readFile(join(dir, "models/published-forecast-outcomes.json"), "utf8"));
  assert.deepEqual(await links(), linked.outcomes);
  await put("live-snapshot", {
    ...finalFeed,
    matches: [{ ...finished, score1: 1, score2: 2, winner_name: "PVISION" }],
  });
  run("capture");
  run("verify");
  assert.deepEqual(
    (await links()).map((x) => x.team1_won),
    [false, false],
  );
  assert.deepEqual(await readArchive(path), rows);
  await put("live-snapshot", { ...finalFeed, matches: [{ ...finished, starts_at: at("09:08") }] });
  run("capture");
  run("verify");
  assert.deepEqual(await links(), []);
  assert.equal((await read("history")).matches[0].forecast, undefined);
  assert.deepEqual(await readArchive(path), rows);
  console.log("production forecast receipt, cutoff, replay, result identity and catalog tests ok");
} finally {
  await rm(dir, { recursive: true, force: true });
}
