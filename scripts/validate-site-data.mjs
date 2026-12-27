import { reconcileHistory, compatibleSlot, historyMatchFingerprint } from "../docs/lib/history-identity.js";
import { readFile } from "node:fs/promises";
import { eventIsProductEligible, normalizePlatformSnapshot, productTierForEvent } from "../docs/lib/snapshot.js";

const parse = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));
const base = await parse("../docs/data/predictions.json");
const coverage = await parse("../docs/data/coverage.json");
const teamAssets = await parse("../docs/data/team-assets.json");
const playerSnapshot = await parse("../docs/data/players.json");
const historySnapshot = await parse("../docs/data/history.json");
const modelRegistry = await parse("../docs/data/model-registry.json");
const onlineTrainingRows = (await readFile(new URL("../models/portable-online-training.jsonl", import.meta.url), "utf8")
  .catch((error) => {
    if (error.code === "ENOENT") return ""; // Public checkouts omit private training rows.
    throw error;
  }))
  .split(/\r?\n/).filter(Boolean).map(JSON.parse);
await parse("../contracts/live-snapshot.schema.json");
const snapshot = normalizePlatformSnapshot(base, coverage);

function invariant(condition, message) {
  if (!condition) throw new Error(message);
}

const eventIds = new Set();
let productEventCount = 0;
invariant(String(snapshot.coverage.contract_version).startsWith("1."), "Unsupported coverage contract version.");
for (const event of snapshot.coverage.events) {
  invariant(event.id && event.name, "Every event needs a stable id and name.");
  invariant(!eventIds.has(event.id), `Duplicate event id: ${event.id}`);
  invariant(event.format?.type, `Missing format type: ${event.name}`);
  invariant(["tier_1", "tier_2", "excluded", "pending"].includes(productTierForEvent(event)), `Invalid product tier: ${event.name}`);
  if (eventIsProductEligible(event)) productEventCount += 1;
  invariant(new Set(event.participants).size === event.participants.length, `Duplicate team in ${event.name}`);
  eventIds.add(event.id);
}

const matchIds = new Set();
for (const match of snapshot.coverage.daily_matches) {
  invariant(match.match_id, "Every match needs a stable id.");
  invariant(match.team1_name && match.team2_name && match.team1_name !== match.team2_name, `Invalid matchup: ${match.match_id}`);
  invariant(!matchIds.has(match.match_id), `Duplicate match id: ${match.match_id}`);
  if (match.prob_team1 !== undefined) invariant(Number(match.prob_team1) >= 0 && Number(match.prob_team1) <= 1, `Invalid probability: ${match.match_id}`);
  matchIds.add(match.match_id);
}

const rankingRanks = new Set();
for (const row of snapshot.coverage.vrs?.teams || []) {
  invariant(row.team_name && Number(row.rank) > 0, "Every VRS row needs a team and rank.");
  invariant(!rankingRanks.has(Number(row.rank)), `Duplicate VRS rank: ${row.rank}`);
  rankingRanks.add(Number(row.rank));
}

for (const [teamName, asset] of Object.entries(teamAssets)) {
  invariant(teamName === teamName.toLowerCase(), `Team asset key must be normalized: ${teamName}`);
  invariant(typeof asset.logo_url === "string" && asset.logo_url.length > 0, `Missing crest URL: ${teamName}`);
}

const playerIds = new Set();
let playerTimelineCount = 0;
for (const player of playerSnapshot.players || []) {
  invariant(player.player_id && player.nickname && player.team_name, "Every player needs a stable id, nickname, and team.");
  invariant(!playerIds.has(player.player_id), `Duplicate player id: ${player.player_id}`);
  invariant(player.rating_3_0 === null || Number(player.rating_3_0) > 0, `Invalid player rating: ${player.player_id}`);
  invariant(Number(player.signal_index) >= 0 && Number(player.signal_index) <= 100, `Invalid player signal index: ${player.player_id}`);
  const timeline = player.form_timeline || [];
  invariant(Array.isArray(timeline) && timeline.length <= 18, `Invalid player timeline length: ${player.player_id}`);
  if (timeline.length) playerTimelineCount += 1;
  const timelineIds = new Set();
  let previousDate = "";
  for (const row of timeline) {
    invariant(row.match_id && row.date && row.opponent_name, `Malformed player timeline row: ${player.player_id}`);
    invariant(!timelineIds.has(row.match_id), `Duplicate player timeline match: ${player.player_id} ${row.match_id}`);
    invariant(!previousDate || row.date >= previousDate, `Player timeline is not chronological: ${player.player_id}`);
    invariant(Number(row.rating) > 0 && Number(row.adr) >= 0 && Number(row.kd_ratio) >= 0, `Invalid player timeline metric: ${player.player_id}`);
    timelineIds.add(row.match_id);
    previousDate = row.date;
  }
  const mapProfile = player.map_profile || [];
  invariant(Array.isArray(mapProfile) && mapProfile.length <= 9, `Invalid player map profile: ${player.player_id}`);
  const mapNames = new Set();
  for (const row of mapProfile) {
    invariant(row.map_name && !mapNames.has(row.map_name), `Duplicate player map row: ${player.player_id} ${row.map_name}`);
    invariant(Number(row.maps) > 0 && Number(row.wins) >= 0 && Number(row.losses) >= 0, `Invalid player map sample: ${player.player_id} ${row.map_name}`);
    invariant((row.average_rating === null || Number(row.average_rating) > 0) && (row.average_adr === null || Number(row.average_adr) >= 0) && Number(row.kd_ratio) >= 0, `Invalid player map metric: ${player.player_id} ${row.map_name}`);
    mapNames.add(row.map_name);
  }
  invariant(Array.isArray(player.roster_eras || []), `Invalid roster eras: ${player.player_id}`);
  playerIds.add(player.player_id);
}
invariant(String(playerSnapshot.contract_version).startsWith("1."), "Unsupported player snapshot contract.");
invariant(playerTimelineCount >= 40, "Player timeline coverage regressed below 40 profiles.");
invariant(playerSnapshot.history_through_date, "Player history needs a verified through-date.");
invariant(Number(playerSnapshot.map_profile_count) >= 40, "Player map coverage regressed below 40 profiles.");
invariant(playerSnapshot.map_history_through_date, "Player map history needs a verified through-date.");

invariant(String(historySnapshot.contract_version).startsWith("1."), "Unsupported history snapshot contract.");
invariant((historySnapshot.matches || []).length >= 900, "Tier 1/2 history coverage regressed below 900 matches.");
const resolvedHistory = reconcileHistory(historySnapshot.matches);
invariant(resolvedHistory.matches.length === historySnapshot.matches.length, "Unreconciled or disputed history result.");
const historyIds = new Set();
for (const match of historySnapshot.matches || []) {
  invariant(["tier_1", "tier_2"].includes(match.tier), `History leaked an ineligible tier: ${match.match_id}`);
  invariant(match.match_id && match.match_date && match.team1_name && match.team2_name && match.winner_name, `Malformed history match: ${match.match_id}`);
  invariant(!historyIds.has(match.match_id), `Duplicate history match: ${match.match_id}`);
  historyIds.add(match.match_id);
}
for (const match of [...historySnapshot.matches, ...(historySnapshot.quarantined_matches || [])]) {
  if (match.reason) {
    invariant(!historyIds.has(match.match_id), "Quarantined series was also counted: " + match.match_id);
    historyIds.add(match.match_id);
  }
  for (const source of match.alternate_sources || []) {
    invariant(source.match_id && !historyIds.has(source.match_id), "Source ID was counted twice: " + source.match_id);
    historyIds.add(source.match_id);
    if (!match.reason && source.resolution) {
      invariant(historyMatchFingerprint(match) === historyMatchFingerprint(source) && compatibleSlot(match, source),
        "Source evidence belongs to another match: " + source.match_id);
    }
  }
}

invariant(String(modelRegistry.contract_version).startsWith("1."), "Unsupported model registry contract.");
invariant(modelRegistry.champion?.version && modelRegistry.champion?.metrics, "The production model needs a version and metrics.");
for (const metric of ["accuracy", "log_loss", "brier", "ece"]) {
  invariant(Number.isFinite(Number(modelRegistry.champion.metrics[metric])), `Missing champion metric: ${metric}`);
}
if (modelRegistry.champion.kind === "portable_logistic_blend") {
  invariant(modelRegistry.champion.weights.length === modelRegistry.champion.features.length + 1, "Portable logistic artifact is malformed.");
}
if (modelRegistry.champion.kind === "portable_gbdt_blend") {
  invariant(modelRegistry.champion.trees?.length === modelRegistry.champion.n_estimators, "Portable GBDT artifact is malformed.");
}
invariant(base.model_registry?.champion?.version === modelRegistry.champion.version, "Published predictions do not embed the production champion.");
if (modelRegistry.champion.segment_calibration) {
  invariant(modelRegistry.champion.segment_calibration.version, "Segment calibration requires a version.");
  invariant(Number(modelRegistry.champion.segment_calibration.tier_2_shrink) > 0 && Number(modelRegistry.champion.segment_calibration.tier_2_shrink) <= 1, "Tier 2 calibration shrink is invalid.");
}
invariant(modelRegistry.monitoring?.window === "purged_chronological_cv", "Model monitoring must use purged chronological folds.");
invariant(Number(modelRegistry.monitoring?.minimum_slice_rows) >= 30, "Model slice gate is too small.");
for (const metric of ["accuracy", "log_loss", "brier", "ece"]) {
  invariant(Number.isFinite(Number(modelRegistry.monitoring?.champion_metrics?.[metric])), `Missing rolling champion metric: ${metric}`);
}
const sliceKeys = new Set();
for (const slice of modelRegistry.monitoring?.champion_slices || []) {
  invariant(slice.key && !sliceKeys.has(slice.key), `Duplicate model monitoring slice: ${slice.key}`);
  invariant(Number(slice.rows) >= 0 && typeof slice.eligible === "boolean", `Invalid monitoring slice: ${slice.key}`);
  if (slice.rows) for (const metric of ["accuracy", "log_loss", "brier", "ece"]) invariant(Number.isFinite(Number(slice.metrics?.[metric])), `Missing ${slice.key} metric: ${metric}`);
  sliceKeys.add(slice.key);
}
invariant(["tier_1", "tier_2", "bo1", "bo3", "bo5"].every((key) => sliceKeys.has(key)), "Required model monitoring slices are missing.");
for (const row of onlineTrainingRows) {
  invariant(row.match_id && row.match_date && Number(row.match_timestamp) > 0, `Online training row is not chronologically anchored: ${row.match_id}`);
  invariant(["T1", "T1_5", "T2"].includes(row.model_tier), `Online training leaked an ineligible tier: ${row.match_id}`);
}
for (const row of base.upcoming_predictions || []) {
  if (row.product_tier !== "tier_2") continue;
  invariant(row.calibration_version === modelRegistry.champion.segment_calibration?.version, `Tier 2 prediction is not calibrated: ${row.match_id}`);
  invariant(Number(row.calibration_shrink) === Number(modelRegistry.champion.segment_calibration?.tier_2_shrink), `Tier 2 calibration mismatch: ${row.match_id}`);
}

const mapProfiles = base.model_state?.map_profiles || {};
const vetoProfiles = base.model_state?.veto_profiles || {};
invariant(Object.keys(mapProfiles).length >= 40, "Map strategy coverage regressed below 40 teams.");
invariant(Object.keys(vetoProfiles).length >= 40, "Veto strategy coverage regressed below 40 teams.");
for (const [teamKey, profile] of Object.entries(vetoProfiles)) {
  invariant(Number(profile.sample_matches) >= 5, `Veto profile has insufficient sample: ${teamKey}`);
  invariant(profile.maps && Object.keys(profile.maps).length > 0, `Veto profile has no map actions: ${teamKey}`);
}

invariant(productEventCount > 0, "The public Tier 1/2 circuit cannot be empty.");
console.log(`site data ok: ${productEventCount}/${eventIds.size} public Tier 1/2 events, ${matchIds.size} current matches, ${historySnapshot.matches.length} historical matches, ${rankingRanks.size} VRS lineups, ${playerIds.size} players, ${playerTimelineCount} timelines, ${Object.keys(mapProfiles).length} map profiles, ${Object.keys(vetoProfiles).length} veto profiles`);
