import { organization } from "../docs/lib/club-aliases.js";
import { readFile, writeFile } from "node:fs/promises";
const entry = await readFile("docs/next/index.html", "utf8");
if (!entry.includes("/next/assets/"))
  throw new Error("React entry has no production assets");
await writeFile("docs/index.html", entry);

// Send React only the fields it reads. The full catalog and classic tools keep original evidence.
const release = JSON.parse(
  await readFile("docs/data/predictions.json", "utf8"),
);
const {
  generated_at_utc,
  coverage,
  model_registry,
  upcoming_predictions,
  model_state,
  major_projection,
} = release;
const archive = JSON.parse(await readFile("docs/data/history.json", "utf8"));
const tracked = archive.matches.filter(
  (m) => m.source === "pandascore" && !m.forfeit,
);
const reports = {
  through: tracked
    .map((m) => m.match_date)
    .filter(Boolean)
    .sort()
    .at(-1),
  series: tracked.length,
  complete: tracked.filter(
    (m) =>
      m.maps?.length === m.score1 + m.score2 &&
      m.maps?.length &&
      m.maps.every(
        (r) =>
          r.map_name &&
          Number.isInteger(r.score1) &&
          Number.isInteger(r.score2),
      ),
  ).length,
  maps: tracked.reduce((n, m) => n + (m.maps?.length || 0), 0),
  playerMaps: tracked.reduce(
    (n, m) => n + (m.box_scores?.by_map?.filter(Boolean).length || 0),
    0,
  ),
  playerSeries: tracked.filter(
    (m) =>
      m.box_scores?.by_map?.length === m.score1 + m.score2 &&
      m.box_scores?.by_map?.length &&
      m.box_scores.by_map.every(Boolean),
  ).length,
  forecasts: tracked.filter((m) => m.forecast).length,
};
const compact = JSON.stringify(
  {
    generated_at_utc,
    coverage: {
      reports,
      events: coverage.events,
      daily_matches: coverage.daily_matches,
      vrs: coverage.vrs,
      last_verified_utc: coverage.last_verified_utc,
      fixture_provider: coverage.fixture_provider,
    },
    model_registry,
    upcoming_predictions,
    model_state: {
      teams: model_state.teams,
      map_pool: model_state.map_pool,
      map_profiles: model_state.map_profiles,
    },
    major_projection: {
      event_id: major_projection?.event_id,
      event_name: major_projection?.event_name,
    },
  },
  (key, value) =>
    [
      "player_stats",
      "veto_text",
      "detail_fetched_at_utc",
      "source_url",
      "event_url",
    ].includes(key)
      ? undefined
      : value,
);
await writeFile("docs/next/desk.json", compact + "\n");
console.log("React desk:", Buffer.byteLength(compact), "bytes");

// Match and club pages need identity and artwork, not all past statistical windows.
const profiles = JSON.parse(await readFile("docs/data/players.json", "utf8"));
const identities = profiles.players.map(
  ({ player_id, nickname, team_name, portrait_url }) => ({
    player_id,
    nickname,
    team_name,
    portrait_url,
  }),
);
await writeFile(
  "docs/next/identities.json",
  JSON.stringify({ players: identities }) + "\n",
);
// Expose confirmed historical alternatives as dated entries, never as the current five.
const tournament = JSON.parse(
  await readFile("docs/data/singapore-2026.json", "utf8"),
);
const historical = new Map();
for (const m of archive.matches) {
  if (!m.box_scores || m.source !== "pandascore") continue;
  for (const side of ["team1", "team2"]) {
    const team = m[side + "_name"];
    for (const entry of m.lineups?.[side] || []) {
      const nickname = typeof entry === "string" ? entry : entry.nickname;
      if (!historical.has(organization(team) + "|" + nickname.toLowerCase()))
        historical.set(organization(team) + "|" + nickname.toLowerCase(), {
          nickname,
          team_name: team,
          label: m.event_name,
          asOf: m.match_date,
        });
    }
  }
}
for (const [team, rows] of Object.entries(tournament.teams)) {
  const label = archive.matches.find(
    (m) =>
      m.event_name === tournament.event &&
      [m.team1_name, m.team2_name].some((name) => organization(name) === team),
  );
  if (!label) continue;
  const team_name = [label.team1_name, label.team2_name].find(
    (name) => organization(name) === team,
  );
  for (const { nickname } of rows)
    historical.set(team + "|" + nickname.toLowerCase(), {
      nickname,
      team_name,
      label: tournament.event,
      asOf: tournament.end_date,
    });
}
await writeFile(
  "docs/next/participant-index.json",
  JSON.stringify([...historical.values()]) + "\n",
);
