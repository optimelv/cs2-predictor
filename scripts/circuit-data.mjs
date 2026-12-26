import { readFile, writeFile, appendFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { requireUsableFeed } from "../docs/lib/live-feed.js";
import { historyRowsFromLive } from "./promote-live-snapshot.mjs";
import { mergeHistoryMatches } from "../docs/lib/history.js";

const read = async (path) => JSON.parse(await readFile(path, "utf8"));
const data = "docs/data/";
const save = (path, value) =>
  writeFile(data + path, JSON.stringify(value, null, 2) + "\n");
const dated = (x) =>
  typeof x === "string" &&
  /(Z|[+-]\d\d:\d\d)$/.test(x) &&
  Number.isFinite(Date.parse(x));
export function rememberForecasts(store, predictions, published) {
  const generated = predictions.generated_at_utc;
  if (
    !dated(generated) ||
    !dated(published) ||
    Date.parse(published) < Date.parse(generated)
  )
    return;
  for (const m of predictions.upcoming_predictions || []) {
    if (
      !/^(upcoming|scheduled|not_started)$/i.test(m.status) ||
      !/^(?:pandascore|hltv):\d+$/.test(m.match_id) ||
      !dated(m.starts_at) ||
      Date.parse(published) >= Date.parse(m.starts_at) ||
      !m.team1_name ||
      !m.team2_name ||
      !Number.isFinite(m.prob_team1) ||
      m.prob_team1 < 0 ||
      m.prob_team1 > 1
    )
      continue;
    const saved = store[m.match_id];
    if (
      saved &&
      (Date.parse(saved.recorded_at) >= Date.parse(published) ||
        (saved.team1_name === m.team1_name &&
          saved.team2_name === m.team2_name &&
          saved.prob_team1 === m.prob_team1 &&
          saved.starts_at === m.starts_at &&
          saved.model === (m.model_version || m.model)))
    )
      continue;
    store[m.match_id] = {
      team1_name: m.team1_name,
      team2_name: m.team2_name,
      recorded_at: published,
      starts_at: m.starts_at,
      prob_team1: m.prob_team1,
      model: m.model_version || m.model,
    };
  }
}
export function attachForecast(row, forecast) {
  if (
    !forecast ||
    row.forfeit ||
    !Number.isFinite(forecast.prob_team1) ||
    forecast.prob_team1 < 0 ||
    forecast.prob_team1 > 1 ||
    !dated(row.starts_at) ||
    !dated(forecast.recorded_at) ||
    Date.parse(forecast.recorded_at) >= Date.parse(row.starts_at) ||
    forecast.team1_name !== row.team1_name ||
    forecast.team2_name !== row.team2_name
  )
    return;
  row.forecast = forecast;
}
function git(...args) {
  return execFileSync("git", args, {
    encoding: "utf8",
    maxBuffer: 12_000_000,
  }).trim();
}
export function combine(live, archive) {
  const pool = new Map(),
    active = new Set(live.matches.map((m) => m.source_match_id));
  if (archive?.matches?.length) {
    if (
      archive.model_eligible_since_utc !== live.model_eligible_since_utc ||
      archive.source !== live.source
    )
      throw Error("Archive activation mismatch");
    const rows = archive.matches.filter(
      (m) =>
        !active.has(m.source_match_id) &&
        Date.parse(m.starts_at) <= Date.parse(live.fetched_at_utc),
    );
    if (rows.length) requireUsableFeed({ ...live, matches: rows });
    for (const m of rows) pool.set(m.source_match_id, m);
  }
  for (const m of live.matches) pool.set(m.source_match_id, m);
  return requireUsableFeed({ ...live, matches: [...pool.values()] });
}
async function run() {
  const mode = process.argv[2],
    circuit = await read(data + "circuit.json"),
    history = await read(data + "history.json");
  const live = await read(data + "live-snapshot.json");
  const journal = circuit.forecasts;
  if (mode === "capture" || mode === "recover") {
    const commits =
      mode === "recover"
        ? git(
            "log",
            "--since=2026-11-02T01:34:46Z",
            "--format=%H",
            "--",
            data + "predictions.json",
          ).split("\n")
        : ["HEAD"];
    for (const sha of commits) {
      const stamp = git("show", "-s", "--format=%cI", sha);
      const pred = JSON.parse(
        git("show", sha + ":" + data + "predictions.json"),
      );
      rememberForecasts(journal, pred, stamp);
      if (mode === "recover") {
        const feeds = JSON.parse(
          git("show", sha + ":" + data + "live-snapshot.json"),
        );
        const byId = new Map(history.matches.map((m) => [m.match_id, m]));
        for (const row of historyRowsFromLive(feeds)) {
          const old = byId.get(row.match_id);
          if (
            row.source === "pandascore" &&
            old &&
            old.team1_name === row.team1_name &&
            old.team2_name === row.team2_name &&
            !old.starts_at
          )
            Object.assign(old, {
              starts_at: row.starts_at,
              source: row.source,
              source_match_id: row.source_match_id,
              event_id: row.event_id,
            });
        }
      }
    }
    if (mode === "capture" && live.source === "pandascore") {
      const archive = process.argv[3]
        ? (await read(process.argv[3])).pandascore
        : null;
      const snapshot = combine(live, archive);
      const rows = historyRowsFromLive(snapshot);
      const merged = mergeHistoryMatches(history, rows);
      await save("history.json", merged);
      const training = process.argv[4];
      if (training) {
        const prior = await readFile(
          "models/observed-hltv-results.jsonl",
          "utf8",
        );
        const verified = new Set(rows.map((r) => r.source_match_id));
        await writeFile(
          training,
          prior.trimEnd() +
            "\n" +
            snapshot.matches
              .filter((m) => verified.has(m.source_match_id) && !m.forfeit)
              .map((m) => JSON.stringify(m))
              .join("\n") +
            "\n",
        );
      }
    }
    if (mode === "recover") {
      for (const m of history.matches) attachForecast(m, journal[m.match_id]);
      await save("history.json", history);
    }
    await save("circuit.json", circuit);
    console.log("Recorded pre-match observations", Object.keys(journal).length);
    return;
  }
  if (mode !== "verify") throw Error("Expected capture, recover or verify");
  // Store every forecast in its own release, even if the next run sees a final.
  rememberForecasts(
    journal,
    await read(data + "predictions.json"),
    new Date().toISOString(),
  );
  if (
    live.team_directory?.teams?.length &&
    dated(live.team_directory.checked_at_utc) &&
    Date.parse(live.team_directory.checked_at_utc) >=
      Date.parse(circuit.checked_at_utc)
  ) {
    circuit.checked_at_utc = live.team_directory.checked_at_utc;
    const byId = new Map(circuit.teams.map((t) => [t.id, t]));
    for (const t of live.team_directory.teams) byId.set(t.id, t);
    circuit.teams = [...byId.values()];
  }
  const seen = new Map();
  for (const m of history.matches) {
    if (seen.has(m.match_id)) throw Error("Duplicate history ID");
    seen.set(m.match_id, m);
    if (m.forecast) delete m.forecast;
    attachForecast(m, journal[m.match_id]);
  }
  const finals = historyRowsFromLive(live);
  for (const m of finals) {
    const stored = seen.get(m.match_id);
    if (
      !stored ||
      ["team1_name", "team2_name", "score1", "score2", "winner_name"].some(
        (k) => m[k] !== stored[k],
      )
    )
      throw Error("Result not preserved: " + m.match_id);
  }
  const message = [
    "## StrikeSignal release",
    "Feed checked " + live.fetched_at_utc,
    finals.length +
      " eligible finals checked against " +
      history.matches.length +
      " stored series.",
    history.matches.filter((m) => m.forecast).length +
      " series with pre-match records, " +
      history.matches.filter((m) => m.game_results?.length).length +
      " with game winners.",
    circuit.teams.length + " team records checked " + circuit.checked_at_utc,
    live.matches.filter((x) => x.status === "live").length +
      " live and " +
      live.matches.filter((x) => x.status === "upcoming").length +
      " upcoming fixtures.",
  ].join("\n\n");
  console.log(message);
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(process.env.GITHUB_STEP_SUMMARY, message + "\n");
  await save("history.json", history);
  await save("circuit.json", circuit);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await run();
