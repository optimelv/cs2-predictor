// One-time migration against the structured result archive; never fetches a source.
// Run on the 2026 archive before the regular Liquipedia promotion. The reviewed
// boards each have five Swiss rounds (8,8,8,6,3) then a 16-team knockout.
// These exact ID ranges are a cross-check for the historical boards only.
import { readFile, writeFile } from "node:fs/promises";
import { cctEdition, compatibleSlot, historyMatchFingerprint } from "../docs/lib/history-identity.js";
import { historyFromObservation, reconcileArchive } from "./promote-liquipedia-history.mjs";

const boardStart = new Map([
  [5, 2395923],
  [6, 2396105],
  [7, 2396643],
  [8, 2397245],
  [9, 2397808],
  [10, 2398366],
  [11, 2399294],
  [12, 2399485],
]);

function sameResult(match, card) {
  return (
    card?.status === "finished" &&
    card.series_format === "bo" + match.best_of &&
    card.source_url?.startsWith("https://www.hltv.org/matches/" + match.match_id.slice(5) + "/") &&
    ["match_id", "event_name", "team1_name", "team2_name", "score1", "score2", "winner_name"].every(
      (k) => card[k] === match[k],
    )
  );
}

export function checkCard(match, card) {
  const edition = cctEdition(match);
  // Same pair in the upper final and grand final, two distinct result IDs.
  // https://www.dust2.us/news/77460/voca-top-esl-challenger-league-s52-cup-1-over-marsborne-in-reverse-sweep
  const rematch =
    ["hltv:2397182", "hltv:2397185"].includes(match.match_id) &&
    match.event_name === "ESL Challenger League Season 52 North America Cup 1";
  if ((!boardStart.has(edition) && !rematch) || !/^hltv:\d+$/.test(match.match_id)) return null;
  const id = Number(match.match_id.slice(5));
  const index = rematch ? null : id - boardStart.get(edition);
  if (!sameResult(match, card) || (!rematch && (index < 0 || index >= 48)))
    throw new Error("Unverified result identity " + match.match_id);
  const recorded = Date.parse(card.starts_at);
  const shift = (Date.parse(match.match_date) - Date.parse(card.starts_at.slice(0, 10))) / 86400000;
  if (
    !Number.isFinite(recorded) ||
    !card.starts_at.endsWith("Z") ||
    !(shift >= 0 && shift <= 5) ||
    match.starts_at
  )
    throw new Error("Unexpected date evidence " + match.match_id);
  const round = [8, 16, 24, 30, 33].findIndex((end) => index < end);
  return {
    ...match,
    ...(shift ? { previous_match_date: match.match_date, match_date: card.starts_at.slice(0, 10) } : {}),
    result_recorded_at: card.starts_at,
    reviewed_stage: rematch
      ? id === 2397182
        ? "Upper final"
        : "Grand final"
      : round === -1
        ? "Playoffs"
        : "Round " + (round + 1),
  };
}

// Previously skipped by the old score-only importer, outside the CCT Europe
// review. No independent proof of a schedule change versus another encounter.
const unresolved = new Set([
  "liquipedia:0d7396d288a0dee6e401",
  "liquipedia:604ce310cec133076230",
  "liquipedia:f7a99a74eff5b9bf1c3f",
  "liquipedia:19a2f74e309fea4fd066",
  "liquipedia:22c4823951a562404980",
  "liquipedia:88328af8b294fe4107dc",
]);

if (process.argv[1]?.endsWith("/reconcile-cct-2026.mjs")) {
  const [
    results = "models/observed-hltv-results.jsonl",
    observations = "models/liquipedia-observed-results.jsonl",
    historyPath = "docs/data/history.json",
  ] = process.argv.slice(2);
  const jsonl = async (path) => (await readFile(path, "utf8")).split(/\r?\n/).filter(Boolean).map(JSON.parse);
  const history = JSON.parse(await readFile(historyPath, "utf8"));
  const cards = new Map((await jsonl(results)).map((row) => [row.match_id, row]));
  history.matches = history.matches.map((m) => checkCard(m, cards.get(m.match_id)) || m);
  const sourceRows = await jsonl(observations);
  const knownSlots = new Set(sourceRows.map(historyFromObservation).filter(Boolean).map(historyMatchFingerprint));
  for (const match of history.matches) {
    if (
      match.starts_at ||
      match.result_recorded_at ||
      !match.match_id.startsWith("hltv:") ||
      !knownSlots.has(historyMatchFingerprint(match))
    )
      continue;
    const card = cards.get(match.match_id);
    if (!sameResult(match, card) || card.starts_at.slice(0, 10) !== match.match_date)
      throw new Error("Unverified legacy link " + match.match_id);
    match.result_recorded_at = card.starts_at;
  }
  const held = new Map((history.quarantined_matches || []).map((m) => [m.match_id, m]));
  for (const row of sourceRows) {
    if (unresolved.has(row.observation_id))
      held.set(row.observation_id, { ...historyFromObservation(row), reason: "unverified_legacy_slot" });
  }
  history.quarantined_matches = [...held.values()];
  const matches = [...history.matches, ...held.values()].filter((m) => cctEdition(m) && m.result_recorded_at);
  if (matches.length !== 347) throw new Error("Incomplete 2026 CCT review board");
  // The old publisher skipped some other events by score alone. Cross-check
  // restored links with their independent clock before writing any changes.
  const { merged, added } = await reconcileArchive(observations, historyPath, history);
  for (const match of merged.matches) {
    if (!match.alternate_sources?.length) continue;
    if (!match.starts_at && !match.result_recorded_at) throw new Error("Missing primary clock " + match.match_id);
    for (const source of match.alternate_sources) {
      if (
        !source.starts_at ||
        !compatibleSlot(match, source) ||
        historyMatchFingerprint(match) !== historyMatchFingerprint(source)
      )
        throw new Error("Inconsistent source slot " + source.match_id);
    }
  }
  const ids = (row) => [row.match_id, ...(row.alternate_sources || []).map((s) => s.match_id)];
  const allIds = [...merged.matches, ...merged.quarantined_matches].flatMap(ids);
  const known = new Set(allIds);
  if (
    known.size !== allIds.length ||
    [...history.matches, ...held.values()].flatMap(ids).some((id) => !known.has(id))
  )
    throw new Error("Missing or repeated source identity");
  await writeFile(historyPath, JSON.stringify(merged, null, 2) + "\n");
  console.log({
    reviewed: matches.length,
    corrected: matches.filter((m) => m.previous_match_date).length,
    added,
    total: merged.matches.length,
  });
}
