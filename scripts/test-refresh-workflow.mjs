import assert from "node:assert/strict";
import { access, readFile, mkdtemp, writeFile, rm, mkdir, copyFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const workflowPath = ".github/workflows/update-predictions.yml";
try {
  await access(workflowPath);
} catch {
  console.log("refresh workflow contract tests skipped: workflow is excluded from this deploy context");
  process.exit(0);
}

const workflow = await readFile(workflowPath, "utf8");
const position = (needle) => {
  const index = workflow.indexOf(needle);
  assert.notEqual(index, -1, `Refresh workflow is missing: ${needle}`);
  return index;
};

const forecasts = await readFile(".github/workflows/archive-forecasts.yml", "utf8");
assert.match(forecasts, /on: deployment_status/);
assert.match(forecasts, /deployment_status.state == 'success'/);
assert.match(forecasts, /deployment.environment == 'Production'/);
assert.match(forecasts, /deployment.sha == github.sha/);
assert.match(forecasts, /ref: \$\{\{ github.event.repository.default_branch \}\}/);
assert.match(forecasts, /\?ref=\$GITHUB_SHA/);
assert.match(forecasts, /contents: read/);
assert.doesNotMatch(forecasts, /git push|workflow_dispatch|save-refresh|contents: write/);
assert.match(forecasts, /private-data-sync\.sh load[\s\S]*archive-forecasts\.mjs[\s\S]*private-data-sync\.sh save-forecasts/);
for (const name of ["archive-forecasts", "update-predictions", "update-player-profiles", "collect-liquipedia-gap"]) {
  const publisher = await readFile(".github/workflows/" + name + ".yml", "utf8");
  assert.match(publisher, /group: strikesignal-data-publish\s+queue: max/);
}
assert.match(workflow, /cron: "17 \* \* \* \*"/);
assert.doesNotMatch(workflow, /flaresolverr|docker run|ephemeral=true/i);
assert.match(workflow, /preserving the last verified release/);
assert.match(workflow, /from datetime import datetime, timedelta, timezone/);
assert.match(workflow, /fetched > now \+ timedelta\(minutes=5\)/);
assert.match(workflow, /Snapshot timestamp is in the future/);
assert.match(workflow, /steps\.snapshot\.outputs\.available == 'true'/);
assert.doesNotMatch(workflow, /git pull --rebase/);
assert.match(workflow, /private-data-sync\.sh load/);
assert.match(workflow, /Guard public model payloads/);
assert.match(workflow, /refresh_rankings/);
assert.match(workflow, /Retrieve cached server-side HLTV player profiles/);
assert.match(workflow, /\$worker_url\/player-profiles/);
assert.match(workflow, /Authorization: Bearer \$ORACLE_ARCHIVE_TOKEN/);
assert.match(workflow, /Player-profile cache was unavailable; preserving the last verified profile values\./);
assert.match(workflow, /node scripts\/build-player-snapshot\.mjs "\$RUNNER_TEMP\/player-profiles\.json"/);
const publicationFiles = workflow.match(/git add ([^\n]+)/)?.[1].trim().split(/\s+/) || [];
assert.ok(publicationFiles.length > 0);
for (const file of publicationFiles) await access(file);
const entryHtml = await readFile("docs/legacy.html", "utf8");
for (const name of ["predictions", "coverage", "players"]) {
  const bundle = [...entryHtml.matchAll(/src="\.\/([^"?]+)(?:\?[^"]*)?"/g)].find((match) => match[1].endsWith(`/${name}.js`))?.[1];
  assert.ok(bundle, `Find the browser's ${name} bundle`);
  assert.ok(publicationFiles.includes(`docs/${bundle}`), `Publish the browser's ${name} bundle`);
}
assert.match(workflow, /--connect-timeout 10 --max-time 30/);

const freshness = position("Validate freshness and source health");
const tierFilter = position("Enforce the Tier 1/2 product boundary");
const modelPromotion = position("Evaluate and safely promote the production model");
const profilePromotion = position("Retrieve cached server-side HLTV player profiles");
const publication = position("Commit verified Tier 1/2 data");
const reports = position("python scripts/sync_scorecards.py --refresh");
assert.ok(position("node scripts/circuit-data.mjs verify") < reports && reports < position("npm run check") && reports < publication);
assert.ok(publicationFiles.includes("docs/data/portrait-index.json") && publicationFiles.includes("docs/data/history.json"));
assert.ok(freshness < tierFilter, "Freshness must be checked before product filtering.");
assert.ok(tierFilter < modelPromotion, "Tier filtering must happen before model promotion.");
assert.ok(profilePromotion < publication, "Profile cache must be retrieved before publication.");
assert.ok(modelPromotion < publication, "Model gates must pass before publication.");

// Exercise the exact promotion gate from the workflow, not a duplicate validator.
const gateBlock = workflow.slice(freshness, tierFilter);
const gateMatch = gateBlock.match(/<<'PY'\r?\n([\s\S]*?)\r?\n\s*PY\s*\n/);
assert.ok(gateMatch, "The executable freshness gate must be available to test.");
const gate = gateMatch[1].split("\n").map((line) => line.replace(/^ {10}/, "")).join("\n");
const fixtureDir = await mkdtemp(join(tmpdir(), "strikesignal-freshness-gate-"));
try {
  const file = join(fixtureDir, "snapshot.json");
  const now = Date.now();
  const cases = [
    ["current", new Date(now - 60_000).toISOString(), true],
    ["small clock skew", new Date(now + 60_000).toISOString(), true],
    ["stale", new Date(now - 13 * 60 * 60_000).toISOString(), false],
    ["future", new Date(now + 60 * 60_000).toISOString(), false],
    ["malformed", "not-a-timestamp", false],
    ["missing", undefined, false],
    ["timezone missing", "2026-09-20T05:00:00", false],
  ];
  for (const [name, timestamp, accepted] of cases) {
    await writeFile(file, JSON.stringify({ ok: true, contract_version: "1.1", matches: [{}], fetched_at_utc: timestamp }));
    let passed = true;
    try { execFileSync("python3", ["-", file], { input: gate, stdio: ["pipe", "pipe", "pipe"] }); }
    catch (error) {
      if (error.code === "ENOENT") throw error;
      passed = false;
    }
    assert.equal(passed, accepted, `${name} source timestamp should ${accepted ? "pass" : "fail"} the production gate`);
  }
  const older = join(fixtureDir, "older.json");
  const board = { ok: true, source:"pandascore", model_eligible_since_utc:"2026-01-01T00:00:00Z", contract_version:"1.1",matches:[{}], fetched_at_utc:new Date(now).toISOString() };
  await writeFile(file, JSON.stringify(board));
  for (const change of [{fetched_at_utc:new Date(now-60_000).toISOString()},{source:"other"},{model_eligible_since_utc:null}]) {
    await writeFile(older, JSON.stringify({...board,...change}));
    assert.throws(()=>execFileSync("python3",["-",older,file],{input:gate,stdio:"pipe"}));
  }
  // Execute acquisition with a healthy cached endpoint and an unavailable health probe.
  const cachedSnapshot = join(fixtureDir, "cached-snapshot.json");
  const outputs = join(fixtureDir, "github-output");
  await writeFile(cachedSnapshot, JSON.stringify({ ok: true, contract_version: "1.1", matches: [{}], fetched_at_utc: new Date().toISOString() }));
  await writeFile(outputs, "");
  await writeFile(join(fixtureDir, "curl"), `#!/bin/bash
set -eu
output=""
route=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    */healthz) exit 22 ;;
    */snapshot) route=snapshot ;;
    --output) shift; output="$1" ;;
  esac
  shift
done
[ "$route" = snapshot ] || exit 22
[ "\${FAIL_CACHE:-false}" != true ] || exit 22
cp "$SNAPSHOT_FIXTURE" "$output"
`, { mode: 0o755 });
  const acquisition = workflow.slice(position('snapshot_path="$RUNNER_TEMP/live-snapshot.json"'), position("      - name: Report a missing feed"));
  execFileSync("bash", ["-c", acquisition], { env: { ...process.env, PATH: `${fixtureDir}:${process.env.PATH}`, RUNNER_TEMP: fixtureDir, GITHUB_OUTPUT: outputs, SNAPSHOT_FIXTURE: cachedSnapshot }, stdio: "pipe" });
  assert.match(await readFile(outputs, "utf8"), /source=oracle/, "A temporary source-health failure must not discard the worker's verified snapshot or skip its profile cache");
  assert.match(await readFile(outputs, "utf8"), /available=true/);
  await writeFile(outputs, "");
  execFileSync("bash", ["-c", acquisition], { env: { ...process.env, PATH: `${fixtureDir}:${process.env.PATH}`, RUNNER_TEMP: fixtureDir, GITHUB_OUTPUT: outputs, SNAPSHOT_FIXTURE: cachedSnapshot, FAIL_CACHE: "true" }, stdio: "pipe" });
  assert.match(await readFile(outputs, "utf8"), /available=false/, "Unavailable cache must preserve the release without starting a challenge solver or another collection origin");

  // Player publication must work independently when the match freshness gate fails.
  const profilesWorkflow = await readFile(".github/workflows/update-player-profiles.yml", "utf8");
  assert.match(profilesWorkflow, /group: strikesignal-data-publish/);
  assert.doesNotMatch(profilesWorkflow, /\/snapshot|\/healthz|promote-live-snapshot|refresh_rankings/);
  assert.match(profilesWorkflow, /npm run check/);
  assert.deepEqual(profilesWorkflow.match(/git add ([^\n]+)/)[1].split(" "), ["docs/data/players.json", "docs/data/players.js"]);
  const profileFetch = profilesWorkflow.match(/          set -euo pipefail\n([\s\S]*?)\n\n      - name:/)?.[0].split("\n\n      - name:")[0];
  assert.ok(profileFetch);
  const profileFixture = join(fixtureDir, "source.json");
  await writeFile(profileFixture, JSON.stringify({ checked_at_utc: new Date().toISOString(), players: [{ player_id: "hltv:123", nickname: "Fixture", source_url: "https://www.hltv.org/player/123/fixture", verified: true, portrait_url: "https://img-cdn.hltv.org/playerbodyshot/fixture.png" }] }));
  await writeFile(join(fixtureDir, "curl"), `#!/bin/bash
set -eu
[ "\${FAIL_CACHE:-false}" != true ] || exit 22
output=""
while [ "$#" -gt 0 ]; do
  case "$1" in --output) shift; output="$1" ;; esac
  shift
done
cp "$PROFILE_FIXTURE" "$output"
`, { mode: 0o755 });
  const profileEnv = { ...process.env, PATH: `${fixtureDir}:${process.env.PATH}`, RUNNER_TEMP: fixtureDir, PROFILE_FIXTURE: profileFixture, ORACLE_ARCHIVE_TOKEN: "test-only" };
  execFileSync("bash", ["-c", profileFetch], { env: profileEnv, stdio: "pipe" });
  assert.throws(() => execFileSync("bash", ["-c", profileFetch], { env: { ...profileEnv, FAIL_CACHE: "true" }, stdio: "pipe" }), "An unavailable authenticated profile cache must fail before publication");
  for (const dir of ["scripts", "docs/lib", "docs/data"]) await mkdir(join(fixtureDir, dir), { recursive: true });
  await writeFile(join(fixtureDir, "package.json"), '{"type":"module"}');
  for (const path of ["scripts/build-player-snapshot.mjs", "docs/lib/player-history.js"]) await copyFile(path, join(fixtureDir, path));
  await writeFile(join(fixtureDir, "docs/data/players.json"), '{"players":[]}');
  const staleMatches = JSON.stringify({ fetched_at_utc: new Date(now - 13 * 60 * 60_000).toISOString() });
  await writeFile(join(fixtureDir, "docs/data/live-snapshot.json"), staleMatches);
  execFileSync(process.execPath, ["scripts/build-player-snapshot.mjs", profileFixture], { cwd: fixtureDir, stdio: "pipe" });
  const merged = JSON.parse(await readFile(join(fixtureDir, "docs/data/players.json"), "utf8"));
  const saved = await readFile(join(fixtureDir, "docs/data/players.json"), "utf8");
  const poll = JSON.parse(await readFile(profileFixture, "utf8"));
  poll.checked_at_utc = new Date(Date.parse(poll.checked_at_utc)+60_000).toISOString();
  const nextPath = join(fixtureDir,"next-profile-poll.json");
  await writeFile(nextPath,JSON.stringify(poll));
  const refresh = () => execFileSync(process.execPath, ["scripts/build-player-snapshot.mjs", nextPath], { cwd: fixtureDir, stdio: "pipe" });
  refresh();
  assert.equal(await readFile(join(fixtureDir,"docs/data/players.json"),"utf8"),saved,"An identical profile poll must not create another deployment");
  poll.coverage = {...poll.coverage, failed:42};
  await writeFile(nextPath,JSON.stringify(poll));
  refresh();
  assert.equal(JSON.parse(await readFile(join(fixtureDir,"docs/data/players.json"),"utf8")).profile_refresh.failed,42,"Coverage changes must still publish");
  assert.equal(merged.players[0].portrait_url, "https://img-cdn.hltv.org/playerbodyshot/fixture.png");
  assert.equal(await readFile(join(fixtureDir, "docs/data/live-snapshot.json"), "utf8"), staleMatches, "Publishing profiles must preserve the original stale match timestamp");

} finally {
  await rm(fixtureDir, { recursive: true, force: true });
}

console.log("refresh workflow contract tests ok");
