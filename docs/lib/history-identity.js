// A score is evidence about an encounter, never its identity. Only compare
// exact, reviewed tournament names. A qualifier is not its main event.
const text = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase();
const key = (value) =>
  text(value)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "")
    .replace(/^natusvincere$/, "navi");

const aliases = new Map();
// Liquipedia participant labels on the specified 2026 CCT Europe sheets only.
// Rebrands, temporary tags and academy names must not leak into other seasons.
for (const [label, name, editions] of [
  ["1w", "1win", [5]],
  ["BG", "benched gods", [5]],
  ["CSH.Prosp", "CYBERSHOKE Prospects", [5]],
  ["Endless", "Endless Journey", [5]],
  ["INOX", "INOX Division", [5, 7, 8, 9, 11, 12]],
  ["JustP", "Just Players", [5, 6, 7, 8, 9]],
  ["Nordic", "Nordic Partners", [5, 6]],
  ["Phoenix", "Black Phoenix", [5, 6, 7, 8, 9, 10, 11]],
  ["Rune", "Rune Eaters", [5, 6, 11]],
  ["SAW Y.", "SAW Youngsters", [5]],
  ["kogutos", "los kogutos", [5, 6]],
  ["ARC", "ARCRED", [6]],
  ["CYBSHOKE", "CYBERSHOKE", [6]],
  ["GOne", "GenOne", [6, 7, 11, 12]],
  ["IC.Acad", "Inner Circle Academy", [6, 12]],
  ["NV", "NEW VISION", [6]],
  ["ex-YN", "ex-Young Ninjas", [6]],
  ["BW", "Bushido Wildcats", [7, 8, 9, 11]],
  ["DTH", "Drip Too Hard", [7]],
  ["HSP", "HYPERSPIRIT", [7]],
  ["MASON", "MASONIC", [7, 10]],
  ["W.PCF", "PCIFIC", [7, 8, 10]],
  ["ex-Z10", "ex-Zero Tenacity", [7, 8, 10, 11]],
  ["MZP", "Metizport", [8]],
  ["PsyFace", "PsychoFace", [8]],
  ["TLR", "The Last Resort", [8, 11]],
  ["Iber. Soul", "Iberian Soul", [9, 10]],
  ["NAVI Jr.", "NAVI Junior", [9]],
  ["Spirit.A", "Spirit Academy", [9, 11, 12]],
  ["Noir", "Noir Verse", [10]],
  ["PHTM.Ac", "Phantom Academy", [10]],
  ["FORZE.Rld", "FORZE Reload", [11, 12]],
  ["NTR", "Nuclear TigeRES", [11]],
  ["SSins", "Saint Sinners", [11, 12]],
  ["6yuB", "6yuBoJlbl", [12]],
  ["Apogee", "Betclic", [12]],
  ["ACES", "Black Phoenix", [11, 12]],
  ["Sökerorg", "LFO 10", [11, 12]],
  ["ex-INOX", "INOX Division", [11, 12]],
  ["33", "BET-M", [6]],
  ["WOPA", "STATE", [7, 9]],
  ["ex-6666", "6666", [11]],
]) {
  for (const n of editions) aliases.set(n + "/" + text(label), name);
}

const eventNames = new Map();
function eventParts(row) {
  const name = String(row.event_name || "").trim();
  if (eventNames.has(name)) return eventNames.get(name);
  const [, base, suffix = ""] = name.match(
    /^(.*?) - (Round \d+|Group [A-Z]|Playoffs|Quarterfinals|Semifinals|Grand Final)$/i,
  ) || ["", name];
  const event = text(base)
    .replace(/^cct eu 2026 series #(\d+)$/, "cct 2026 europe series $1")
    .replace(/^cct sa 2026 series #(\d+)$/, "cct 2026 south america series $1")
    .replace(
      /^ecl season 52: ([ns])a cup #(\d+)$/,
      (_, side, num) =>
        "esl challenger league season 52 " + (side === "s" ? "south" : "north") + " america cup " + num,
    )
    .replace(/^thunderpick world champ\. '26$/, "thunderpick world championship 2026");
  const parts = { event, suffix, edition: Number(event.match(/^cct 2026 europe series (\d+)$/)?.[1]) || null };
  eventNames.set(name, parts);
  return parts;
}

export const cctEdition = (row) => eventParts(row).edition;
export const historyTeamName = (row, name) => aliases.get(cctEdition(row) + "/" + text(name)) || name;
export const historyTeamKey = (row, name) => key(historyTeamName(row, name));
export const isSecondary = (row) => String(row.match_id).startsWith("liquipedia:");
const isPrimary = (row) => /^(hltv|pandascore):/.test(row.match_id);
const day = (row) => String(row.match_date || row.starts_at || "").slice(0, 10);

export function historyMatchFingerprint(row) {
  const { event } = eventParts(row);
  const teams = [row.team1_name, row.team2_name].map((name) => historyTeamKey(row, name)).sort();
  if (!event || !/^\d{4}-\d\d-\d\d$/.test(day(row)) || !teams[0] || teams[0] === teams[1]) return null;
  return [day(row), event, ...teams].join("|");
}

function stage(row) {
  const specific = (v) =>
    /^(?:(?:scheduled|completed) series|series|regular|unknown|n\/a|tbd)$/i.test(v || "")
      ? ""
      : text(v).replaceAll("_", " ");
  const { suffix } = eventParts(row);
  const label = specific(row.stage_name) || specific(row.phase);
  const round = specific(row.round_name);
  const combined = [suffix, label, round, row.reviewed_stage].join(" ").toLowerCase();
  return {
    label,
    round,
    phase: specific(row.phase),
    group: combined.match(/\bgroup [a-z]\b/)?.[0],
    number: combined.match(/\bround \d+\b/)?.[0],
    playoffs:
      /\bplayoffs?\b/.test(combined) ||
      (!/\bgroup [a-z]\b/.test(combined) &&
        (row.is_playoff || /\b(?:quarterfinals?|semifinals?|grand final)\b/.test(combined))),
    final: combined.match(/\b(?:quarterfinal|semifinal|grand final)s?\b/)?.[0].replace(/s$/, ""),
  };
}

export function compatibleSlot(a, b) {
  if (a.event_id && b.event_id && a.event_id !== b.event_id) {
    const provider = (id) => (String(id).includes(":") ? String(id).split(":")[0] : "");
    if (provider(a.event_id) === provider(b.event_id)) return false;
  }
  const x = stage(a),
    y = stage(b);
  for (const field of ["label", "round", "phase", "group", "number", "final"]) {
    if (x[field] && y[field] && x[field] !== y[field]) return false;
  }
  if ((x.playoffs && (y.group || y.number)) || (y.playoffs && (x.group || x.number))) return false;
  if (a.starts_at && b.starts_at) {
    const delta = Math.abs(Date.parse(a.starts_at) - Date.parse(b.starts_at));
    if (!(delta <= 15 * 60_000)) return false;
  }
  // An archived result card is a completion timestamp, not a scheduled start.
  for (const [card, fixture] of [
    [a, b],
    [b, a],
  ]) {
    if (!card.result_recorded_at || !fixture.starts_at) continue;
    const elapsed = (Date.parse(card.result_recorded_at) - Date.parse(fixture.starts_at)) / 60_000;
    if (!(elapsed >= 25 && elapsed <= 300)) return false;
  }
  return true;
}

// Shared date and teams alone cannot distinguish a same-day rematch.
function hasSlotEvidence(primary, row) {
  if (row.starts_at && (primary.starts_at || primary.result_recorded_at)) return true;
  const x = stage(primary),
    y = stage(row);
  return ["group", "number", "final", "round", "label"].some((k) => x[k] && x[k] === y[k]);
}

export function seriesLength(row) {
  const value = row.best_of ?? row.series_format;
  return Number(String(value ?? "").match(/^(?:bo)?([1357])$/i)?.[1]) || null;
}

export function completeSeries(row) {
  const { score1: a, score2: b, winner_name: winner } = row;
  if (![a, b].every((n) => Number.isInteger(n) && n >= 0) || a === b || row.score_conflicts?.length) return false;
  if (
    !row.team1_name ||
    !row.team2_name ||
    !winner ||
    historyTeamKey(row, row.team1_name) === historyTeamKey(row, row.team2_name) ||
    historyTeamKey(row, winner) !== historyTeamKey(row, a > b ? row.team1_name : row.team2_name)
  )
    return false;
  if (row.forfeit) return true; // Explicit walkovers remain visible, never training labels.
  const length = seriesLength(row);
  if (row.best_of != null && row.series_format && seriesLength({ series_format: row.series_format }) !== length)
    return false;
  if (!length && (row.best_of != null || row.series_format)) return false;
  return length ? Math.max(a, b) === (length + 1) / 2 : [2, 3].includes(Math.max(a, b));
}

export function validMap(row, map) {
  const { score1: a, score2: b, winner_name: winner } = map;
  return (
    [a, b].every((n) => Number.isInteger(n) && n >= 0) &&
    Math.max(a, b) >= 13 &&
    Math.abs(a - b) >= 2 &&
    !!winner &&
    historyTeamKey(row, winner) === historyTeamKey(row, a > b ? row.team1_name : row.team2_name)
  );
}

function provenByMaps(row) {
  if (!seriesLength(row) || !completeSeries(row) || row.maps?.length !== row.score1 + row.score2) return false;
  return (
    row.maps.every((map) => validMap(row, map)) &&
    row.maps.filter((map) => map.score1 > map.score2).length === row.score1
  );
}

function agrees(primary, secondary) {
  const same = historyTeamKey(primary, primary.team1_name) === historyTeamKey(secondary, secondary.team1_name);
  return (
    primary.score1 === (same ? secondary.score1 : secondary.score2) &&
    primary.score2 === (same ? secondary.score2 : secondary.score1)
  );
}

function evidence(row, resolution) {
  const copy = { ...row, resolution };
  if (!copy.maps?.length) delete copy.maps;
  if (!copy.lineups?.team1?.length && !copy.lineups?.team2?.length) delete copy.lineups;
  return copy;
}

// Works with frozen API/desktop snapshots. Never mutate a caller's observations.
export function reconcileHistory(rows) {
  const kept = new Map(rows.map((row) => [row.match_id ?? Symbol(), row]));
  const quarantine = new Map(),
    buckets = new Map();
  function hold(row, reason) {
    kept.delete(row.match_id);
    quarantine.set(row.match_id, { ...row, reason });
  }
  for (const row of kept.values()) {
    if (!isSecondary(row) && !isPrimary(row)) continue;
    const fingerprint = historyMatchFingerprint(row);
    if (!fingerprint) {
      if (isSecondary(row)) hold(row, "missing_identity");
      continue;
    }
    const group = buckets.get(fingerprint) || [];
    group.push(row);
    buckets.set(fingerprint, group);
  }
  for (const group of buckets.values()) {
    const primaries = group.filter(isPrimary);
    const observations = group.filter(isSecondary);
    // Keep distinct primary IDs even for identical scores on the same day.
    const proposals = new Map();
    for (const row of observations) {
      const possible = primaries.filter((primary) => compatibleSlot(primary, row));
      if (possible.length > 1) {
        hold(row, "ambiguous_rematch");
      } else if (possible.length === 1) {
        if (!hasSlotEvidence(possible[0], row)) {
          hold(row, "unverified_slot");
          continue;
        }
        const id = possible[0].match_id;
        const list = proposals.get(id) || [];
        list.push(row);
        proposals.set(id, list);
      } else if (!completeSeries(row)) {
        hold(row, "unconfirmed_result");
      } else if (observations.some((other) => other !== row && compatibleSlot(row, other))) {
        hold(row, "ambiguous_observation");
      }
    }
    for (const original of primaries) {
      const id = original.match_id;
      const candidates = proposals.get(id) || [];
      const edition = cctEdition(original);
      // Do not retrospectively reinterpret unrelated legacy provider formats.
      if ((candidates.length || (edition >= 5 && edition <= 12)) && !completeSeries(original)) {
        hold(original, "unconfirmed_result");
        for (const row of candidates) hold(row, "unresolved_primary");
        continue;
      }
      if (!candidates.length) continue;
      const alternatives = new Map((original.alternate_sources || []).map((s) => [s.match_id, s]));
      const slots = [...alternatives.values(), ...candidates]
        .map((r) => Date.parse(r.starts_at))
        .filter(Number.isFinite);
      const stages = [...alternatives.values(), ...candidates].map((row) => ({ ...row, starts_at: null }));
      const competing =
        (slots.length && Math.max(...slots) - Math.min(...slots) > 30 * 60_000) ||
        stages.some((row) => stages.some((other) => other !== row && !compatibleSlot(row, other)));
      let unresolved = false;
      for (const row of candidates) {
        if (competing && !alternatives.has(row.match_id)) {
          hold(row, "ambiguous_rematch");
          continue;
        }
        const complete = completeSeries(row);
        const agreesOnFormat =
          !seriesLength(row) || !seriesLength(original) || seriesLength(row) === seriesLength(original);
        const confirmed = complete && agreesOnFormat && agrees(original, row);
        if (!confirmed && !provenByMaps(original) && (complete || row.score_conflicts?.length)) unresolved = true;
        alternatives.set(
          row.match_id,
          evidence(row, confirmed ? "confirmed" : complete ? "conflicting_score" : "unconfirmed_result"),
        );
        kept.delete(row.match_id);
      }
      if (!alternatives.size) continue;
      const merged = {
        ...original,
        alternate_sources: [...alternatives.values()].sort((a, b) => a.match_id.localeCompare(b.match_id)),
      };
      if (unresolved) hold(merged, "conflicting_results");
      else kept.set(id, merged);
    }
  }
  return { matches: [...kept.values()], quarantined_matches: [...quarantine.values()] };
}

// Immutable-by-convention data snapshots are replaced wholesale on refresh.
const checked = new WeakMap();
export function canonicalHistory(snapshot) {
  if (!snapshot?.matches) return { matches: [], quarantined_matches: [] };
  if (!checked.has(snapshot)) {
    const resolved = reconcileHistory(snapshot.matches);
    checked.set(snapshot, {
      matches: resolved.matches,
      quarantined_matches: [...(snapshot.quarantined_matches || []), ...resolved.quarantined_matches],
    });
  }
  return checked.get(snapshot);
}
