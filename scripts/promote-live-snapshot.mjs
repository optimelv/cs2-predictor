import { eventIsProductEligible } from "../docs/lib/snapshot.js";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { completeSeries, seriesLength } from "../docs/lib/history-identity.js";
import { mergeHistoryMatches } from "../docs/lib/history.js";
import { mergePlayerProfile } from "../docs/lib/player-history.js";

export const resultTimestamp = (match) => {
  const value = Date.parse(String(match?.starts_at || ""));
  return Number.isFinite(value) && value > 0 ? value : null;
};

export function historyRowsFromLive(live) {
  const minimum = live.source === "pandascore" ? Date.parse(live.model_eligible_since_utc || "") : null;
  if (live.source === "pandascore" && !Number.isFinite(minimum)) throw new Error("PandaScore activation time is required before result promotion.");
  return (live.matches || [])
  .filter((match) => minimum === null || resultTimestamp(match) >= minimum)
  .filter((match) => /^(finished|completed|final|ended)$/i.test(String(match.status || "")))
  .filter((match) => eventIsProductEligible({ name: match.event_name, product_tier: match.product_tier }))
  .filter((match) => resultTimestamp(match) !== null)
  .filter((match) => match.match_id && match.team1_name && match.team2_name && match.winner_name)
  .filter((match) => [match.score1, match.score2].every(n => Number.isInteger(n) && n >= 0)
    && match.score1 !== match.score2 && match.winner_name === (match.score1 > match.score2 ? match.team1_name : match.team2_name))
  .filter(completeSeries)
  .map((match) => ({
    ...(match.source === "pandascore" ? { source: match.source, source_match_id: match.source_match_id,
      scheduled_at: match.scheduled_at, team1_pandascore_id: match.team1_pandascore_id, team2_pandascore_id: match.team2_pandascore_id,
      starts_at: match.starts_at, event_id: match.event_id, ...(match.forfeit ? {forfeit: true} : {}), ...(match.game_results?.length ? {game_results: match.game_results} : {}) } : {}),
    match_id: match.match_id,
    match_date: String(match.starts_at || live.fetched_at_utc || "").slice(0, 10),
    event_name: match.event_name || "CS2 circuit",
    team1_name: match.team1_name,
    team2_name: match.team2_name,
    score1: match.score1,
    score2: match.score2,
    winner_name: match.winner_name,
    tier: match.product_tier,
    best_of: seriesLength(match),
    phase: match.stage_name || "Series",
    stage_name: match.stage_name || "",
    round_name: match.round_name || "",
    is_playoff: /playoff|quarter|semi|final/i.test(String(match.stage_name || "")),
    is_elimination: /elimination/i.test(String(match.stage_name || "")),
    maps: (match.map_results || []).filter((map) => (!map.status || /^(finished|completed|final|ended)$/i.test(map.status))
      && Number(map.score1) !== Number(map.score2) && [map.score1, map.score2].every((score) => score != null && typeof score !== "boolean" && String(score).trim() !== "" && Number.isInteger(Number(score)) && Number(score) >= 0)).map((map) => ({
      map_name: map.map_name,
      score1: map.score1,
      score2: map.score2,
      winner_name: Number(map.score1) > Number(map.score2) ? match.team1_name : match.team2_name,
      picked_by: map.picked_by || null,
    })),
    lineups: {
      team1: (match.lineups?.team1 || []).map((player) => typeof player === "string" ? player : player.nickname).filter(Boolean),
      team2: (match.lineups?.team2 || []).map((player) => typeof player === "string" ? player : player.nickname).filter(Boolean),
    },
  }));
}

async function main() {
  const snapshotPath = process.argv[2];
  if (!snapshotPath) throw new Error("Usage: node scripts/promote-live-snapshot.mjs <snapshot.json>");

  const parse = async (path) => JSON.parse(await readFile(path, "utf8"));
  const live = await parse(snapshotPath);
  if (!live?.ok || !String(live.contract_version || "").startsWith("1.")) {
    throw new Error("Live snapshot contract is invalid.");
  }

  const historyPath = "docs/data/history.json";
  const history = await parse(historyPath);
  const historyRows = historyRowsFromLive(live);
const mergedHistory = mergeHistoryMatches(history, historyRows);
mergedHistory.generated_at_utc = live.fetched_at_utc;
await writeFile(historyPath, `${JSON.stringify(mergedHistory, null, 2)}\n`);

const playersPath = "docs/data/players.json";
const players = await parse(playersPath);
const byId = new Map((players.players || []).map((player) => [String(player.player_id), player]));

for (const incoming of live.players || []) {
  const playerId = String(incoming.player_id || (incoming.hltv_player_id ? `hltv:${incoming.hltv_player_id}` : ""));
  if (!playerId || !incoming.nickname) continue;
  players.lineups_updated_at_utc = live.fetched_at_utc;
  byId.set(playerId, mergePlayerProfile(byId.get(playerId) || {
    player_id: playerId, nickname: incoming.nickname, team_name: incoming.team_name || "Roster pending",
  }, { ...incoming, player_id: playerId }));
}

players.players = [...byId.values()];
const latestIncomingHistory = (live.players || []).flatMap((player) => player.form_timeline || (player.timeline_entry ? [player.timeline_entry] : [])).map((row) => row.date).filter(Boolean).sort().at(-1);
if (live.player_history_through_date || latestIncomingHistory) players.history_through_date = live.player_history_through_date || latestIncomingHistory;
await writeFile(playersPath, `${JSON.stringify(players, null, 2)}\n`);
await writeFile("docs/data/players.js", `window.__STRIKESIGNAL_PLAYERS__ = ${JSON.stringify(players, null, 2)};\n`);

const predictions = await parse("docs/data/predictions.json");
const coverage = predictions.coverage || await parse("docs/data/coverage.json");
coverage.last_verified_utc = live.fetched_at_utc;
await writeFile("docs/data/coverage.json", `${JSON.stringify(coverage, null, 2)}\n`);
await writeFile("docs/data/coverage.js", `window.__STRIKESIGNAL_COVERAGE__ = ${JSON.stringify(coverage, null, 2)};\n`);

console.log(JSON.stringify({ players: players.players.length, history_matches: mergedHistory.matches.length, updated_at: live.fetched_at_utc }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
