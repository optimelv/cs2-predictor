import { readFile, writeFile } from "node:fs/promises";
import { mergeHistoryMatches } from "../docs/lib/history.js";

export function historyFromObservation(row) {
  const tier = /^[SA]-Tier$/i.test(row.source_tier)
    ? "tier_1"
    : /^B-Tier$/i.test(row.source_tier)
      ? "tier_2"
      : null;
  if (
    !tier ||
    !String(row.observation_id).startsWith("liquipedia:") ||
    !Number.isFinite(Date.parse(row.starts_at)) ||
    !/Z$/.test(String(row.starts_at || "")) ||
    !row.source_url ||
    !row.winner_name
  )
    return null;
  return {
    match_id: row.observation_id,
    match_date: row.starts_at.slice(0, 10),
    starts_at: row.starts_at,
    event_name: row.event_name,
    team1_name: row.team1_name,
    team2_name: row.team2_name,
    score1: row.score1,
    score2: row.score2,
    winner_name: row.winner_name,
    tier,
    best_of: row.best_of ?? null,
    ...(row.score_conflicts?.length ? { score_conflicts: row.score_conflicts } : {}),
    phase: "Series",
    stage_name: "Series",
    maps: [],
    lineups: { team1: [], team2: [] },
    source: "Liquipedia MediaWiki API",
    source_url: row.source_url,
  };
}

export async function reconcileArchive(archivePath, historyPath, snapshot) {
  const archive = (await readFile(archivePath, "utf8")).split(/\r?\n/).filter(Boolean).map(JSON.parse);
  const history = snapshot || JSON.parse(await readFile(historyPath, "utf8"));
  const known = new Set(history.matches.map((m) => m.match_id));
  const held = new Set(
    (history.quarantined_matches || []).flatMap((m) => [
      m.match_id,
      ...(m.alternate_sources || []).map((s) => s.match_id),
    ]),
  );
  const linked = new Map(history.matches.flatMap((m) => (m.alternate_sources || []).map((s) => [s.match_id, s])));
  const incoming = [];
  for (const row of archive) {
    const match = historyFromObservation(row);
    if (!match || held.has(match.match_id)) continue;
    const previous = linked.get(match.match_id);
    if (
      previous?.resolution &&
      [
        "starts_at",
        "team1_name",
        "team2_name",
        "event_name",
        "score1",
        "score2",
        "winner_name",
        "best_of",
        "source_url",
      ].every((k) => previous[k] === match[k]) &&
      !match.score_conflicts?.length
    )
      continue;
    incoming.push(match);
  }
  const merged = mergeHistoryMatches(history, incoming);
  const added = merged.matches.filter((row) => !known.has(row.match_id)).length;
  return { merged, added };
}

export async function promote(archivePath, historyPath) {
  const { merged, added } = await reconcileArchive(archivePath, historyPath);
  await writeFile(historyPath, JSON.stringify(merged, null, 2) + "\n");
  return { added, total: merged.matches.length };
}

if (process.argv[1]?.endsWith("/promote-liquipedia-history.mjs")) {
  const [archivePath = "models/liquipedia-observed-results.jsonl", historyPath = "docs/data/history.json"] =
    process.argv.slice(2);
  console.log(JSON.stringify(await promote(archivePath, historyPath)));
}
