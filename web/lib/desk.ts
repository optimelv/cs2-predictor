import eventAliases from "../../docs/lib/event-aliases.json";
import {
  canApplySnapshot,
  snapshotFreshness,
} from "../../docs/lib/freshness.js";
import { filterProductLiveSnapshot } from "../../docs/lib/live-feed.js";
import {
  eventIsProductEligible,
  normalizeMatch,
  productTierForEvent,
} from "../../docs/lib/snapshot.js";
import { mergePlayerProfile } from "../../docs/lib/player-history.js";

export interface PlayerLine {
  nickname: string;
  kills: number;
  deaths: number;
  assists: number | null;
  adr: number | null;
}
export type PlayerBox = { team1: PlayerLine[]; team2: PlayerLine[] };
export interface Match {
  box_scores?: {
    source: string;
    by_map: (PlayerBox | null)[];
    series?: PlayerBox;
  };
  player_maps?: (PlayerLine & { map_name: string; position: number })[];
  match_id: string;
  event_id?: string;
  event_name: string;
  team1_name: string;
  team2_name: string;
  starts_at?: string;
  match_date?: string;
  status?: string;
  score1?: number | null;
  score2?: number | null;
  prob_team1?: number | null;
  winner_name?: string;
  series_format?: string;
  round_name?: string;
  stage_name?: string;
  slot_id?: string;
  feeds_from?: string[];
  alternate_match_ids?: string[];
  product_tier?: string;
  data_quality?: string;
  model_coverage?: string;
  predicted_winner?: string;
  game_results?: { position: number; winner_name: string; seconds?: number }[];
  forecast?: {
    prob_team1: number;
    team1_name: string;
    team2_name: string;
    recorded_at: string;
    starts_at: string;
  };
  map_source?: string;
  lineup_source?: string;
  maps?: string[];
  map_results?: {
    map_name: string;
    score1?: number;
    score2?: number;
    status?: string;
  }[];
  lineups?: {
    team1?: ({ player_id?: string; nickname: string } | string)[];
    team2?: ({ player_id?: string; nickname: string } | string)[];
  };
}
export interface Event {
  id: string;
  name: string;
  start_date?: string;
  end_date?: string;
  status?: string;
  tier?: string;
  product_tier?: string;
  fixture_provider?: string;
  location?: string;
  participants?: string[];
  map_pool?: string[];
  matches?: Match[];
  format?: { type?: string; label?: string };
  bracket?: { rounds?: { matches?: Match[] }[] };
}
export interface Player {
  player_id: string;
  nickname: string;
  team_name?: string;
  portrait_url?: string;
  provider_image?: string;
  roster?: { label: string; asOf?: string; source?: string };
  provider_id?: number;
  rating_3_0?: number | null;
  maps_3m?: number | null;
  stats_through_date?: string;
  stats_from_date?: string;
  profile_fetched_at_utc?: string;
  traits_through_date?: string;
  traits?: Record<string, number | null>;
  form_timeline?: {
    date: string;
    rating?: number;
    average_rating?: number;
    opponent_name?: string;
  }[];
  form_summary?: {
    series?: number;
    recent_rating?: number;
    average_adr?: number;
  };
  map_profile?: {
    map_name: string;
    last_date?: string;
    average_rating?: number;
    maps?: number;
    average_adr?: number;
    win_rate?: number;
  }[];
  signal_index?: number;
}
export interface TeamRating {
  team_name: string;
  elo?: number;
  vrs_rank?: number;
  vrs_points?: number;
  matches?: number;
  last_result_utc?: string;
  ranking_date?: string;
}
export interface Snapshot {
  major_projection?: { event_id?: string; event_name?: string };
  generated_at_utc?: string;
  coverage: {
    events: Event[];
    daily_matches: Match[];
    last_verified_utc?: string;
    fixture_provider?: string;
    reports?: {
      through?: string;
      series: number;
      complete: number;
      maps: number;
      playerMaps: number;
      playerSeries: number;
      forecasts: number;
    };
    vrs?: {
      as_of?: string;
      teams?: {
        team_name: string;
        rank?: number;
        points?: number;
        players?: string[];
      }[];
    };
  };
  upcoming_predictions?: Match[];
  model_state?: {
    teams?: TeamRating[];
    map_pool?: string[];
    map_profiles?: Record<string, unknown>;
    veto_profiles?: Record<string, unknown>;
  };
  model_registry?: {
    generated_at_utc?: string;
    champion?: { version?: string; trained_through?: string };
    monitoring?: {
      champion_metrics?: { accuracy?: number; brier?: number };
      champion_test_rows?: number;
      champion_slices?: {
        dimension: string;
        key: string;
        rows: number;
        metrics: { accuracy: number };
      }[];
    };
    baseline?: {
      metrics?: { accuracy?: number; brier?: number; log_loss?: number };
      slices?: {
        dimension: string;
        key: string;
        rows: number;
        metrics: { accuracy: number };
      }[];
    };
  };
}
export interface Club {
  id: number;
  name: string;
  image_url?: string;
  players: { id: number; name: string; image_url?: string }[];
}
export interface DeskData {
  circuit?: {
    checked_at_utc: string;
    teams: Club[];
    forecasts: Record<string, Match["forecast"]>;
  };
  snapshot: Snapshot;
  players: Player[];
  assets: Record<string, { logo_url?: string }>;
  warnings: string[];
  profilesRequested?: boolean;
  identitiesRequested?: boolean;
  participants?: {
    team_name: string;
    nickname: string;
    label: string;
    asOf: string;
  }[];
  feedUnavailable?: boolean;
  pollAfterMs?: number;
}
export const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
export const number = (v: unknown) =>
  v == null ||
  typeof v === "boolean" ||
  String(v).trim() === "" ||
  !Number.isFinite(Number(v))
    ? null
    : Number(v);
export const teamKey = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
import { organization } from "../../docs/lib/club-aliases.js";
export const clubKey = (name: string): string => organization(name);
export function participantNames(names: string[]) {
  const clubs = new Map<string, string>();
  for (const name of names) {
    if (!name) continue;
    const key = clubKey(name);
    if (key && key !== "tbd") clubs.set(key, name);
  }
  return [...clubs.values()];
}
export const isFinal = (m: Match) =>
  /^(finished|completed|ended|final|locked)$/i.test(m.status || "");
export const probability = (m: Match) => {
  if (
    /cancelled|canceled|postponed|delayed/i.test(m.status || "") ||
    m.model_coverage === "limited"
  )
    return null;
  const n = number(m.prob_team1);
  return n !== null && n > 0 && n < 1 ? n : null;
};
export const percent = (v: unknown, digits = 1) =>
  number(v) === null
    ? "N/A"
    : new Intl.NumberFormat("en-GB", {
        style: "percent",
        maximumFractionDigits: digits,
      }).format(Number(v));
export const dateLabel = (s?: string) =>
  s && Number.isFinite(Date.parse(s))
    ? new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? s + "T12:00:00" : s))
    : "Date to be announced";
export const timeLabel = (s?: string) =>
  s && !/^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s))
    ? new Intl.DateTimeFormat("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(s))
    : "Time pending";
export function sourceAge(stamp?: string, now = Date.now()) {
  const v = Date.parse(stamp || "");
  return Number.isFinite(v) && v <= now ? Math.max(0, now - v) : null;
}
export function matchState(m: Match, now = Date.now()) {
  if (isFinal(m)) return "Final";
  if (/cancelled|canceled/i.test(m.status || "")) return "Cancelled";
  if (/postponed|delayed/i.test(m.status || "")) return "Postponed";
  if (m.status === "live" && !(Date.parse(m.starts_at || "") < now - 86400000))
    return "Live in source";
  return Date.parse(m.starts_at || "") < now ? "Awaiting result" : "Upcoming";
}
export function matchPriority(m: Match, now = Date.now()) {
  if (m.status === "live" && !(Date.parse(m.starts_at || "") < now - 86400000))
    return 0;
  if (/cancelled|canceled|postponed|delayed/i.test(m.status || "")) return 4;
  if (isFinal(m)) return 3;
  return Date.parse(m.starts_at || "") >= now - 86400000 ? 1 : 5;
}
export function winner(m: Match) {
  if (!isFinal(m)) return null;
  const a = number(m.score1),
    b = number(m.score2);
  return a !== null && b !== null && a !== b
    ? a > b
      ? m.team1_name
      : m.team2_name
    : [m.team1_name, m.team2_name].includes(m.winner_name || "")
      ? m.winner_name!
      : null;
}
async function json(path: string, signal: AbortSignal): Promise<unknown> {
  const r = await fetch(path, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
    cache: "no-cache",
  });
  if (!r.ok) throw new Error(`Data unavailable (${r.status})`);
  return r.json();
}
function matches(values: unknown): Match[] {
  return (Array.isArray(values) ? values : [])
    .filter(record)
    .map((m) => normalizeMatch(m))
    .filter(
      (m): m is Match =>
        !!m &&
        eventIsProductEligible({
          name: m.event_name,
          product_tier: m.product_tier,
        }),
    );
}
function events(values: unknown): Event[] {
  return (Array.isArray(values) ? values : [])
    .filter(
      (e): e is Record<string, unknown> & Event =>
        record(e) && typeof e.id === "string" && typeof e.name === "string",
    )
    .filter(eventIsProductEligible)
    .map((e) => ({
      ...e,
      participants: Array.isArray(e.participants)
        ? e.participants.filter((s): s is string => typeof s === "string")
        : [],
      product_tier: productTierForEvent(e),
    }));
}
// A result cannot regress to a stale schedule; fixture identity keeps its slot.
export function mergeMatches(previous: Match[], incoming: Match[]) {
  const byId = new Map(previous.map((m) => [m.match_id, m]));
  for (const m of incoming) {
    const old = byId.get(m.match_id);
    if (old && isFinal(old) && !isFinal(m)) continue;
    byId.set(m.match_id, {
      ...old,
      ...m,
      prob_team1:
        probability(m) ??
        (old &&
        teamKey(old.team1_name) === teamKey(m.team1_name) &&
        teamKey(old.team2_name) === teamKey(m.team2_name)
          ? probability(old)
          : null),
      slot_id: old?.slot_id || m.slot_id,
    });
  }
  return [...byId.values()];
}
export function allMatches(data: DeskData) {
  return mergeMatches(
    data.snapshot.upcoming_predictions || [],
    data.snapshot.coverage.daily_matches,
  );
}
export function simulatorPath(data: DeskData | null) {
  const id = data?.snapshot.major_projection?.event_id;
  return id
    ? "/legacy.html?event=" + encodeURIComponent(id) + "#featured"
    : "/legacy.html#featured";
}
export const canonicalEventId = (id?: string) =>
  id ? (eventAliases as Record<string, string>)[id] || id : undefined;
export const hasArchivedScore = (m: Match) =>
  isFinal(m) &&
  number(m.score1) !== null &&
  number(m.score2) !== null &&
  !!m.match_id;
function providerBracket(old: Event, incoming: Event) {
  // Keep only completed series outside the new provider window. A rescheduled
  // or reassigned match must occupy exactly one slot in its new round.
  const ids = new Set(
    [
      ...(incoming.matches || []),
      ...(incoming.bracket?.rounds || []).flatMap((r) => r.matches || []),
    ].map((m) => m.match_id),
  );
  const archive = (old.bracket?.rounds || []).flatMap((r) => {
    const recorded = (r.matches || []).filter(
      (m) => hasArchivedScore(m) && !ids.has(m.match_id),
    );
    return recorded.length ? [{ ...r, matches: recorded }] : [];
  });
  if (!archive.length) return incoming.bracket;
  return {
    ...incoming.bracket,
    rounds: [...(incoming.bracket?.rounds || []), ...archive],
  };
}
export function canonicalEvents(rows: Event[], ownsFixtures = false) {
  const byName = new Map<string, Event>();
  for (const e of rows) {
    const aliases = eventAliases as Record<string, string>;
    const key =
      aliases[e.id] ||
      (Object.values(aliases).includes(e.id) ? e.id : teamKey(e.name));
    const old = byName.get(key);
    byName.set(
      key,
      old
        ? {
            ...old,
            ...e,
            id: old.id,
            start_date: e.start_date || old.start_date,
            end_date: e.end_date || old.end_date,
            location: e.location || old.location,
            format:
              old.format?.label &&
              !/pending|event schedule/i.test(old.format.label)
                ? old.format
                : e.format || old.format,
            bracket: ownsFixtures
              ? providerBracket(old, e)
              : old.bracket?.rounds?.length
                ? old.bracket
                : e.bracket,
            participants: [
              ...new Set([
                ...(!ownsFixtures ||
                (eventPhase(e) === "archive" && !e.participants?.length)
                  ? old.participants || []
                  : []),
                ...(e.participants || []),
              ]),
            ],
            matches: ownsFixtures
              ? mergeMatches(old.matches || [], e.matches || []).filter(
                  (m) =>
                    hasArchivedScore(m) ||
                    (e.matches || []).some((n) => n.match_id === m.match_id),
                )
              : mergeMatches(old.matches || [], e.matches || []),
          }
        : { ...e, id: aliases[e.id] || e.id },
    );
  }
  return [...byName.values()];
}
export function eventMatches(e: Event, data: DeskData) {
  return mergeMatches(
    e.matches || [],
    allMatches(data).filter(
      (m) =>
        canonicalEventId(m.event_id) === e.id ||
        teamKey(m.event_name) === teamKey(e.name),
    ),
  );
}
export async function loadDesk(
  signal: AbortSignal,
  includeProfiles = true,
  includeIdentities = false,
): Promise<DeskData> {
  const results = await Promise.allSettled([
    json("/next/desk.json", signal),
    includeProfiles
      ? json("/data/players.json", signal)
      : includeIdentities
        ? json("/next/identities.json", signal)
        : Promise.resolve({ players: [] }),
    json("/data/team-assets.json", signal),
    json("/data/circuit.json", signal),
    includeProfiles || includeIdentities
      ? json("/next/participant-index.json", signal)
      : Promise.resolve([]),
  ]);
  const raw = results[0].status === "fulfilled" ? results[0].value : null;
  if (
    !record(raw) ||
    !record(raw.coverage) ||
    !Array.isArray(raw.coverage.events) ||
    !Array.isArray(raw.coverage.daily_matches)
  )
    throw new Error("The published match data could not be read.");
  const profiles = results[1].status === "fulfilled" ? results[1].value : null,
    assets = results[2].status === "fulfilled" ? results[2].value : null;
  const meta = results[3].status === "fulfilled" ? results[3].value : null;
  const circuit =
    record(meta) && Array.isArray(meta.teams) && record(meta.forecasts)
      ? (meta as unknown as DeskData["circuit"])
      : undefined;
  const media: DeskData["assets"] = {};
  const images = new Map<string, { id: number; url: string }>();
  for (const t of circuit?.teams || []) {
    if (!t || !t.name || !Array.isArray(t.players)) continue;
    if (
      t.image_url?.startsWith(
        "https://cdn-api.pandascore.co/images/team/image/" + t.id + "/",
      )
    )
      media[clubKey(t.name)] = { logo_url: t.image_url };
    for (const p of t.players) {
      if (
        !p.name ||
        !p.image_url?.startsWith(
          "https://cdn-api.pandascore.co/images/player/image/" + p.id + "/",
        )
      )
        continue;
      images.set(clubKey(t.name) + "|" + p.name.toLowerCase(), {
        id: p.id,
        url: p.image_url,
      });
    }
  }
  return {
    circuit,
    snapshot: {
      ...raw,
      coverage: {
        ...raw.coverage,
        events: canonicalEvents(events(raw.coverage.events)),
        daily_matches: matches(raw.coverage.daily_matches),
      },
      upcoming_predictions: matches(raw.upcoming_predictions),
    } as Snapshot,
    profilesRequested: includeProfiles,
    identitiesRequested: includeIdentities || includeProfiles,
    participants:
      results[4].status === "fulfilled" && Array.isArray(results[4].value)
        ? results[4].value.filter(
            (p) =>
              p &&
              typeof p.team_name === "string" &&
              typeof p.nickname === "string" &&
              typeof p.label === "string" &&
              typeof p.asOf === "string",
          )
        : undefined,
    players:
      record(profiles) && Array.isArray(profiles.players)
        ? profiles.players
            .filter(
              (p): p is Player =>
                record(p) &&
                typeof p.player_id === "string" &&
                typeof p.nickname === "string",
            )
            .map((p) => {
              const photo = images.get(
                clubKey(p.team_name || "") + "|" + p.nickname.toLowerCase(),
              );
              return photo
                ? { ...p, provider_image: photo.url, provider_id: photo.id }
                : p;
            })
        : [],
    assets: {
      ...(record(assets) ? (assets as DeskData["assets"]) : {}),
      ...media,
    },
    warnings: [
      ...(!record(profiles) || !Array.isArray(profiles.players)
        ? ["Player profiles could not be loaded. Refresh to try again."]
        : []),
      ...(!record(assets)
        ? ["Team artwork could not be loaded. Initials remain available."]
        : []),
    ],
  };
}
export async function refreshFeed(
  data: DeskData,
  signal: AbortSignal,
): Promise<DeskData> {
  const raw = await json("/api/live-snapshot", signal);
  if (
    !record(raw) ||
    raw.ok !== true ||
    !String(raw.contract_version || "").startsWith("1.") ||
    !Array.isArray(raw.matches) ||
    snapshotFreshness(raw.fetched_at_utc).state === "unknown"
  )
    throw new Error("Invalid source snapshot");
  if (
    !canApplySnapshot(
      raw.fetched_at_utc,
      data.snapshot.coverage.last_verified_utc,
    )
  )
    return record(raw.source_health) && raw.source_health.access_error
      ? { ...data, feedUnavailable: true }
      : data;
  const feed = filterProductLiveSnapshot(raw),
    byPlayer = new Map(data.players.map((p) => [p.player_id, p]));
  for (const p of Array.isArray(feed.players) ? feed.players : []) {
    if (typeof p.player_id === "string" && typeof p.nickname === "string")
      byPlayer.set(p.player_id, {
        ...mergePlayerProfile(byPlayer.get(p.player_id), p),
        player_id: p.player_id,
        nickname: p.nickname,
      } as Player);
  }
  const ownsFixtures = raw.source === "pandascore";
  const incomingMatches = matches(feed.matches);
  const currentMatches = mergeMatches(allMatches(data), incomingMatches);
  const currentIds = new Set(incomingMatches.map((m) => m.match_id));
  const coverage = {
    ...data.snapshot.coverage,
    fixture_provider: ownsFixtures
      ? "pandascore"
      : data.snapshot.coverage.fixture_provider,
    events: canonicalEvents(
      [...data.snapshot.coverage.events, ...events(feed.events)],
      ownsFixtures,
    ),
    daily_matches: ownsFixtures
      ? currentMatches.filter((m) => currentIds.has(m.match_id))
      : currentMatches,
    last_verified_utc: String(raw.fetched_at_utc),
  };
  return {
    ...data,
    snapshot: {
      ...data.snapshot,
      coverage,
      upcoming_predictions: ownsFixtures
        ? (data.snapshot.upcoming_predictions || []).filter((m) =>
            currentIds.has(m.match_id),
          )
        : data.snapshot.upcoming_predictions,
    },
    players: [...byPlayer.values()],
    feedUnavailable: !!(
      record(raw.source_health) && raw.source_health.access_error
    ),
    pollAfterMs: Math.max(
      60_000,
      Math.min(900_000, Number(raw.poll_after_ms) || 180_000),
    ),
  };
}

export function mergeDesk(
  current: DeskData | null,
  incoming: DeskData,
): DeskData {
  if (!current) return incoming;
  // Lightweight identity records must never be treated as full profiles after a failed route transition.
  const loadingDetails =
    incoming.profilesRequested && !current.profilesRequested;
  const byId = new Map(
    (loadingDetails ? [] : current.players).map((p) => [p.player_id, p]),
  );
  for (const p of incoming.players)
    byId.set(p.player_id, {
      ...mergePlayerProfile(byId.get(p.player_id), p),
      player_id: p.player_id,
      nickname: p.nickname,
    } as Player);
  const snapshot = canApplySnapshot(
    incoming.snapshot.coverage.last_verified_utc,
    current.snapshot.coverage.last_verified_utc,
  )
    ? incoming.snapshot
    : current.snapshot;
  return {
    ...incoming,
    circuit: incoming.circuit ?? current.circuit,
    participants: incoming.participants ?? current.participants,
    snapshot,
    players: [...byId.values()],
    assets: { ...current.assets, ...incoming.assets },
  };
}

export function eventPhase(
  event: Event,
  now = Date.now(),
): "current" | "archive" | "unscheduled" {
  const end = Date.parse(
    event.end_date ? event.end_date.slice(0, 10) + "T23:59:59Z" : "",
  );
  if (
    /finished|completed|cancelled|canceled/.test(event.status || "") ||
    (Number.isFinite(end) && end < now)
  )
    return "archive";
  const rows = event.matches || [];
  if (Number.isFinite(end) && end >= now) return "current";
  if (rows.length && rows.every(isFinal)) return "archive";
  const latest = Math.max(
    ...rows
      .map((m) => Date.parse(m.starts_at || m.match_date || ""))
      .filter(Number.isFinite),
  );
  if (!event.start_date && latest < now - 86400000 && Number.isFinite(latest))
    return "archive";
  if (
    event.start_date ||
    rows.some((m) => Date.parse(m.starts_at || "") >= now)
  )
    return "current";
  return "unscheduled";
}

type Standing = NonNullable<
  NonNullable<Snapshot["coverage"]["vrs"]>["teams"]
>[number];
type RatingIndex = {
  modelRows: TeamRating[] | undefined;
  vrsRows: Standing[] | undefined;
  modelLength: number;
  vrsLength: number;
  model: Map<string, TeamRating>;
  vrs: Map<string, Standing[]>;
};
const indexes = new WeakMap<Snapshot, RatingIndex>();
function ratingIndex({ snapshot }: DeskData) {
  const cached = indexes.get(snapshot);
  const modelRows = snapshot.model_state?.teams,
    vrsRows = snapshot.coverage.vrs?.teams;
  if (
    cached &&
    cached.modelRows === modelRows &&
    cached.vrsRows === vrsRows &&
    cached.modelLength === (modelRows?.length || 0) &&
    cached.vrsLength === (vrsRows?.length || 0)
  )
    return cached;
  const model = new Map<string, TeamRating>(),
    vrs = new Map<string, Standing[]>();
  for (const t of snapshot.model_state?.teams || []) {
    const key = clubKey(t.team_name);
    const old = model.get(key);
    if (!old || (t.matches || 0) > (old.matches || 0)) model.set(key, t);
  }
  for (const t of snapshot.coverage.vrs?.teams || []) {
    const key = clubKey(t.team_name);
    vrs.set(key, [...(vrs.get(key) || []), t]);
  }
  const index = {
    model,
    vrs,
    modelRows,
    vrsRows,
    modelLength: modelRows?.length || 0,
    vrsLength: vrsRows?.length || 0,
  };
  indexes.set(snapshot, index);
  return index;
}
// Valve ranks rosters; an ambiguous organization cannot inherit one roster’s rank.
export function teamRating(
  data: DeskData,
  name: string,
): TeamRating | undefined {
  const index = ratingIndex(data);
  const key = clubKey(name);
  const model = index.model.get(key);
  const standings = data.snapshot.coverage.vrs;
  const rows = index.vrs.get(clubKey(name)) || [];
  if (rows.length > 1)
    return model
      ? { ...model, vrs_rank: undefined, vrs_points: undefined }
      : undefined;
  if (
    rows.length === 1 &&
    (!model?.ranking_date || (standings?.as_of || "") >= model.ranking_date)
  ) {
    return {
      ...model,
      team_name: rows[0].team_name,
      vrs_rank: rows[0].rank,
      vrs_points: rows[0].points,
      ranking_date: standings?.as_of,
    };
  }
  return model;
}
