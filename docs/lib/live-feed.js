import eventPolicy from "./event-policy.json" with { type: "json" };
import { eventIsProductEligible, productTierForEvent, slugify } from "./snapshot.js";

const matchEventKey = (match = {}) => String(match.event_id || slugify(match.event_name || ""));

export function filterProductLiveSnapshot(snapshot = {}) {
  const events = (snapshot.events || []).filter(eventIsProductEligible);
  const eligibleEventIds = new Set(events.flatMap((event) => [String(event.id || event.event_id || ""), slugify(event.name || event.event_name || "")]).filter(Boolean));
  const eventTiers = new Map(events.flatMap((event) => {
    const tier = productTierForEvent(event);
    return [String(event.id || event.event_id || ""), slugify(event.name || event.event_name || "")].filter(Boolean).map((key) => [key, tier]);
  }));
  const matches = (snapshot.matches || []).filter((match) => {
    const eventKey = matchEventKey(match);
    if (productTierForEvent({ name: match.event_name, product_tier: match.product_tier, tier: match.event_tier }) === "excluded") return false;
    if (eligibleEventIds.has(eventKey) || eligibleEventIds.has(slugify(match.event_name || ""))) return true;
    return eventIsProductEligible({
      name: match.event_name,
      product_tier: match.product_tier,
      tier: match.event_tier,
    });
  }).map((match) => {
    const eventKey = matchEventKey(match);
    const productTier = eventTiers.get(eventKey)
      || eventTiers.get(slugify(match.event_name || ""))
      || productTierForEvent({ name: match.event_name, product_tier: match.product_tier, tier: match.event_tier });
    return { ...match, product_tier: productTier };
  });

  const eligibleMatchIds = new Set(matches.map((match) => String(match.match_id || match.hltv_match_id || "")).filter(Boolean));
  const lineupPlayers = matches.flatMap((match) => [
    ...(match.lineups?.team1 || []),
    ...(match.lineups?.team2 || []),
  ]).map((player) => {
    const playerId = String(player.player_id || (player.hltv_player_id ? `hltv:${player.hltv_player_id}` : "")).trim();
    return playerId ? { ...player, player_id: playerId } : null;
  }).filter(Boolean);
  const playerIds = new Set(lineupPlayers.map((player) => player.player_id));
  const playersById = new Map((snapshot.players || []).flatMap((player) => {
    const playerId = String(player.player_id || (player.hltv_player_id ? `hltv:${player.hltv_player_id}` : "")).trim();
    return playerId && playerIds.has(playerId) ? [[playerId, { ...player, player_id: playerId }]] : [];
  }));
  lineupPlayers.forEach((player) => playersById.set(player.player_id, { ...(playersById.get(player.player_id) || {}), ...player }));
  const players = [...playersById.values()];

  return {
    ...snapshot,
    events,
    matches,
    players,
    product_filter: {
      policy_version: eventPolicy.version,
      eligible_tiers: ["tier_1", "tier_2"],
      events_kept: events.length,
      matches_kept: matches.length,
      players_kept: players.length,
      event_tiers: Object.fromEntries(events.map((event) => [String(event.id || event.name), productTierForEvent(event)])),
      eligible_match_ids: [...eligibleMatchIds],
    },
  };
}

export function requireUsableFeed(feed) {
  if (!feed.matches?.length) throw new Error("No eligible fixtures or results");
  if (feed.source !== "pandascore") return feed;
  const cutoff = Date.parse(feed.model_eligible_since_utc);
  const fetched = Date.parse(feed.fetched_at_utc);
  if (!Number.isFinite(cutoff) || !Number.isFinite(fetched) || cutoff > fetched) throw new Error("Invalid activation time");
  const sourceIds = new Set(), ids = new Set();
  for (const m of feed.matches) {
    if (m.source !== feed.source || !Number.isSafeInteger(m.pandascore_match_id) || m.pandascore_match_id < 1
        || m.source_match_id !== "pandascore:" + m.pandascore_match_id
        || (m.match_id !== m.source_match_id && !/^hltv:\d+$/.test(m.match_id))
        || sourceIds.has(m.source_match_id) || ids.has(m.match_id)
        || ![m.team1_name,m.team2_name].every(t => typeof t === "string" && t.trim())
        || m.team1_name === m.team2_name || !["upcoming","postponed","cancelled","live","finished"].includes(m.status)) {
      throw new Error("Invalid or duplicate fixture identity");
    }
    sourceIds.add(m.source_match_id);
    ids.add(m.match_id);
    if (m.status === "finished" && (
        !/(Z|[+-]\d\d:\d\d)$/.test(m.starts_at) || !Number.isFinite(Date.parse(m.starts_at)) || Date.parse(m.starts_at) > fetched
        || ![m.score1,m.score2].every(n => Number.isSafeInteger(n) && n >= 0)
        || m.score1 === m.score2 || m.winner_name !== (m.score1 > m.score2 ? m.team1_name : m.team2_name))) {
      throw new Error("Unverified final score or timestamp");
    }
  }
  return feed;
}
