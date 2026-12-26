import assert from "node:assert/strict";
import { catalogManifest, queryCatalog, validateCatalogDatasets } from "../server/catalog.js";
import catalogHandler, { createDatasetLoader } from "../api/catalog.js";

const datasets = {
  live: {
    ok: true,
    fetched_at_utc: "2026-08-01T12:00:00Z",
    events: [{ id: "major", name: "PGL Major", status: "upcoming", product_tier: "tier_1" }],
    matches: [
      { match_id: "m1", event_id: "major", event_name: "PGL Major", team1_name: "Spirit", team2_name: "Vitality", starts_at: "2099-08-01T12:00:00Z", status: "scheduled", product_tier: "tier_1", maps: ["Nuke"], lineups: { team1: ["donk"] } },
      { match_id: "m2", event_id: "major", event_name: "PGL Major", team1_name: "MOUZ", team2_name: "G2", starts_at: "2099-08-01T13:00:00Z", status: "live", product_tier: "tier_1" },
      { event_id: "major", event_name: "PGL Major", team1_name: "NAVI", team2_name: "FURIA", starts_at: "2099-08-02T12:00:00Z", status: "scheduled", product_tier: "tier_1" },
    ],
    rankings: { teams: [{ rank: 1, team_name: "Spirit", region: "EU" }] },
    product_filter: { event_tiers: { major: "tier_1" } },
  },
  history: {
    generated_at_utc: "2026-07-31T12:00:00Z",
    matches: [{ match_id: "h1", match_date: "2026-01-01", event_name: "CCT 2026 Europe Series 5", team1_name: "Spirit", team2_name: "MOUZ", tier: "tier_2", maps: [{ map_name: "Nuke" }] }],
  },
  players: {
    players: [{ player_id: "p1", nickname: "donk", real_name: "Danil", team_name: "Spirit", rating_3_0: 1.4, form_timeline: [{ rating: 1.4 }], map_profile: [{ map_name: "Nuke" }] }],
  },
  predictions: {
    coverage: { daily_matches: [] },
    upcoming_predictions: [{ match_id: "m1", event_id: "major", event_name: "PGL Major", team1_name: "Spirit", team2_name: "Vitality", prob_team1: 0.64, predicted_winner: "Spirit", product_tier: "tier_1" }],
    major_projection: {
      event_id: "major",
      stage: "Major Swiss",
      stage_status: "live",
      seed_rows: [{ seed: 1, team_name: "Spirit" }],
      current_stage_board: { rounds: [{ round: 1, groups: [] }] },
      playoff_bracket: { quarterfinals: [] },
      final_records: [],
    },
  },
};

assert.equal(catalogManifest(datasets).resources.matches.current, 3);
assert.equal(catalogManifest(datasets).resources.events.current, 1);
const teamMatches = queryCatalog("matches", datasets, { team: "spirit" });
assert.equal(teamMatches.data.length, 1);
assert.deepEqual(teamMatches.data[0].maps, ["Nuke"]);
assert.equal(teamMatches.data[0].lineups, undefined);
assert.equal(teamMatches.data[0].prob_team1, 0.64);
assert.equal(teamMatches.data[0].status, "scheduled");
const fullMatch = queryCatalog("matches", datasets, { id: "m1", detail: "full" });
assert.deepEqual(fullMatch.data[0].maps, ["Nuke"]);
assert.equal(queryCatalog("players", datasets, { detail: "full" }).status, 400);
assert.equal(queryCatalog("players", datasets, { id: "p1", detail: "full" }).data[0].form_timeline.length, 1);
assert.equal(queryCatalog("matches", datasets, { history: "true", team: "Spirit" }).data[0].match_id, "h1");
assert.equal(queryCatalog("matches", datasets, { history: "true", event: "CCT Europe Series 5" }).data[0].match_id, "h1");
assert.equal(queryCatalog("rankings", datasets, { region: "EU" }).data.length, 1);
const firstPage = queryCatalog("matches", datasets, { limit: 1 });
assert.equal(firstPage.data.length, 1);
assert.ok(firstPage.pagination.next_cursor);
const secondPage = queryCatalog("matches", datasets, { limit: 1, cursor: firstPage.pagination.next_cursor });
assert.equal(secondPage.data[0].match_id, "m2");
const synthetic = queryCatalog("matches", datasets, { team: "NAVI" });
assert.equal(synthetic.data[0].match_id, "navi:furia:2099-08-02T12:00:00Z");
assert.equal(queryCatalog("unknown", datasets).status, 400);
assert.equal(queryCatalog("brackets", datasets).status, 400);
const bracket = queryCatalog("brackets", datasets, { event: "major" });
assert.equal(bracket.data[0].stage, "Major Swiss");
assert.equal(bracket.data[0].contract_version, "1.0");
assert.equal(bracket.data[0].lanes[0].id, "swiss");
assert.equal(bracket.data[0].lanes[0].rounds.length, 1);
assert.equal(bracket.data[0].blueprint.playoff_type, "single_elimination");
assert.equal(queryCatalog("brackets", datasets, { event: "missing" }).status, 404);
assert.equal(queryCatalog("brackets", { ...datasets, predictions: { ...datasets.predictions, major_projection: { stage: "Major Swiss" } } }, { event: "unrelated" }).status, 404);
assert.equal(validateCatalogDatasets(datasets), datasets);
let reads = 0;
let unavailable = true;
const fixtureFiles = { "live-snapshot.json": datasets.live, "history.json": datasets.history, "players.json": datasets.players, "predictions.json": datasets.predictions };
const load = createDatasetLoader(async (name) => {
  reads++;
  if (unavailable) throw new Error("Transient read failure");
  return fixtureFiles[name];
});
await assert.rejects(load(), /Transient/);
unavailable = false;
const [recovered, concurrent] = await Promise.all([load(), load()]);
assert.deepEqual(recovered, datasets);
assert.equal(concurrent, recovered);
await load();
assert.equal(reads, 8, "Failed loads must be retryable; successful and concurrent loads must share one cache");
assert.throws(() => validateCatalogDatasets({ ...datasets, live: { ...datasets.live, matches: [{ ...datasets.live.matches[0], product_tier: "excluded" }] } }), /ineligible match/);

const staleDatasets = {
  ...datasets,
  live: {
    ...datasets.live,
    events: [{ id: "old-event", name: "Old Circuit", product_tier: "tier_1", status: "ongoing", start_date: "2020-01-01", end_date: "2020-01-03" }],
    matches: [
      { match_id: "old-match", event_id: "old-event", event_name: "Old Circuit", team1_name: "Alpha", team2_name: "Beta", starts_at: "2020-01-02T12:00:00Z", status: "live", product_tier: "tier_1" },
      { match_id: "old-score", event_id: "old-event", event_name: "Old Circuit", team1_name: "Gamma", team2_name: "Delta", starts_at: "2020-01-02T12:00:00Z", status: "live", score1: 0, score2: 1, product_tier: "tier_1" },
      { match_id: "missing-score", event_id: "old-event", team1_name: "Missing", team2_name: "Unknown", starts_at: "2020-01-02T12:00:00Z", status: "live", score1: null, score2: 2, product_tier: "tier_1" },
      { match_id: "old-finished", event_id: "old-event", event_name: "Old Circuit", team1_name: "Epsilon", team2_name: "Zeta", starts_at: "2020-01-02T12:00:00Z", status: "finished", product_tier: "tier_1" },
    ],
    product_filter: { event_tiers: { "old-event": "tier_1" } },
  },
  predictions: { coverage: { daily_matches: [] }, upcoming_predictions: [] },
};
assert.equal(queryCatalog("matches", staleDatasets, { team: "Alpha" }).data.length, 0);
assert.equal(queryCatalog("matches", staleDatasets, { team: "Missing" }).data.length, 0);
assert.equal(queryCatalog("events", staleDatasets, { status: "historical" }).data[0].display_status, "historical");
console.log("public catalog contract tests ok");

const excluded = { ...datasets.live.matches[0], match_id: "qualifier", event_name: "IEM Open Qualifier", product_tier: "tier_1" };
const curated = { ...datasets, live: { ...datasets.live, matches: [...datasets.live.matches, excluded] },
  history: { matches: [...datasets.history.matches, { ...excluded, tier: "tier_1" }] } };
assert.ok(!queryCatalog("matches", curated).data.some((row) => row.match_id === "qualifier"));
assert.ok(!queryCatalog("matches", curated, { history: "1" }).data.some((row) => row.match_id === "qualifier"));

const officialRankings = { ...datasets, predictions: { ...datasets.predictions, coverage: { vrs: { teams: [{ team_name: "Current Valve team", rank: 1, points: 1800 }] } } } };
assert.equal(queryCatalog("rankings", officialRankings).data[0].team_name, "Current Valve team", "Official standings must take precedence over an empty or stale live collector ranking");

let httpBody, httpStatus;
await catalogHandler({ method: "GET", url: "/api/catalog?resource=rankings&limit=1&limit=2", get query() { throw new Error("Deprecated platform query parser was accessed"); } }, {
  setHeader() {}, status(value) { httpStatus = value; return this; }, json(value) { httpBody = value; return this; },
});
assert.equal(httpStatus, 200);
assert.equal(httpBody.resource, "rankings");
assert.equal(httpBody.data.length, 1, "Repeated parameters retain the original first-value behavior");

const aliased = structuredClone(datasets);
aliased.live.events = [{id:"pandascore:series:11137",name:"BLAST Rivals Fall 2026",product_tier:"tier_1"}];
assert.equal(queryCatalog("brackets",aliased,{event:"blast-rivals-s2-2026"}).ok,true);

{
  const match = {...datasets.history.matches[0], team1_name:"THE ONE", team2_name:"FURIA", lineups:{team1:["fame"],team2:[{nickname:"FalleN"}]}};
  const data = {...datasets,history:{matches:[match]}};
  const count = (team,player) => queryCatalog("matches",data,{team,player,history:"1"}).pagination.total;
  assert.equal(count("1win","FAME"),1);
  assert.equal(count("1win","fame junior"),0);
  assert.equal(count("1win","Fallen"),0);
  assert.equal(count("FURIA","fallen"),1);
  assert.equal(count("FURIA Academy","fallen"),0);
  match.box_scores={source:"fixture",by_map:[{team1:[{nickname:"fame",kills:0}],team2:[{nickname:"FalleN",kills:15}]}]};
  const query=(params)=>queryCatalog("matches",data,{history:"1",...params}).data[0];
  assert.deepEqual(query({team:"1win",player:"fame"}).player_maps,[{map_name:"Nuke",position:1,nickname:"fame",kills:0}]);
  assert.equal(query({team:"FURIA",player:"FalleN"}).player_maps[0].kills,15);
  for(const params of [{},{team:"1win"},{player:"fame"},{team:"1win",player:"fame"}])assert.equal("box_scores" in query(params),false);
  assert.equal(query({}).player_maps,undefined);
  assert.deepEqual(query({id:match.match_id,detail:"full"}).box_scores,match.box_scores);
}
