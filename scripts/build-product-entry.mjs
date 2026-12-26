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
const compact = JSON.stringify(
  {
    generated_at_utc,
    coverage: {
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
