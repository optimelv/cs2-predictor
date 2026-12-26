import assert from "node:assert/strict";
import { historyRowsFromLive, resultTimestamp } from "./promote-live-snapshot.mjs";

assert.equal(resultTimestamp({ starts_at: null }), null);
assert.ok(resultTimestamp({ starts_at: "2026-09-18T18:00:00Z" }) > 0);

const rows = historyRowsFromLive({
  fetched_at_utc: "2026-09-20T04:55:46Z",
  matches: [
    {
      match_id: "missing-time",
      status: "finished",
      product_tier: "tier_2",
      starts_at: null,
      event_name: "CCT Europe Series 9",
      team1_name: "Alpha",
      team2_name: "Beta",
      score1: 2,
      score2: 0,
      winner_name: "Alpha",
    },
    {
      match_id: "live-partial",
      status: "live",
      product_tier: "tier_2",
      starts_at: "2026-09-20T04:00:00Z",
      event_name: "CCT Europe Series 9",
      team1_name: "Alpha",
      team2_name: "Beta",
      score1: 1,
      score2: 0,
      winner_name: "Alpha",
    },
    {
      match_id: "anchored-result",
      status: "finished",
      product_tier: "tier_2",
      starts_at: "2026-09-18T18:00:00Z",
      event_name: "CCT Europe Series 9",
      team1_name: "Alpha",
      team2_name: "Beta",
      score1: 2,
      score2: 0,
      winner_name: "Alpha",
      map_results: [
        { map_name: "Nuke", status: "finished", score1: 13, score2: 0 },
        { map_name: "Ancient", status: "upcoming", score1: null, score2: null },
        { map_name: "Mirage", score1: null, score2: 13 },
        { map_name: "Dust2", score1: "", score2: 13 },
        { map_name: "Inferno", score1: false, score2: 13 },
        { map_name: "Anubis", status: "live", score1: 5, score2: 7 },
      ],
    },
  ],
});

assert.deepEqual(rows.map((row) => row.match_id), ["anchored-result"]);
assert.equal(rows[0].match_date, "2026-09-18");
assert.deepEqual(rows[0].maps.map((map) => map.map_name), ["Nuke"], "Unplayed, live and unknown-score maps cannot become historical wins");
assert.equal(rows[0].maps[0].score2, 0, "A verified zero score remains valid");
console.log("live history promotion timestamp/status tests ok");

const providerResult = {match_id:"pandascore:1",status:"finished",event_name:"IEM Test",product_tier:"tier_1",team1_name:"A",team2_name:"B",score1:2,score2:0,winner_name:"A",starts_at:"2026-11-01T10:00:00Z"};
assert.throws(()=>historyRowsFromLive({source:"pandascore",matches:[providerResult]}),/activation/);
assert.equal(historyRowsFromLive({source:"pandascore",model_eligible_since_utc:"2026-11-02T00:00:00Z",matches:[providerResult]}).length,0);
assert.equal(historyRowsFromLive({source:"pandascore",model_eligible_since_utc:"2026-11-01T00:00:00Z",matches:[providerResult]}).length,1);

import { rememberForecasts, attachForecast, combine } from "./circuit-data.mjs";
import { mergeHistoryMatches as updateArchive } from "../docs/lib/history.js";

{
  const home = { match_id: "pandascore:34", team1_name: "Alpha", team2_name: "Beta", status:"upcoming", prob_team1:0.6, starts_at:"2026-12-01T10:00:00Z", tier:"tier_1" };
  const journal = {};
  const capture = (changes, stamp) => rememberForecasts(journal, {
    generated_at_utc: "2026-12-01T09:00:00Z", upcoming_predictions: [{...home,...changes}]
  },stamp);
  const stamp = "2026-12-01T09:01:00Z";
  capture({},home.starts_at);
  capture({status:"live"},stamp);
  capture({prob_team1:null},stamp);
  capture({},"2026-12-01T08:30:00Z");
  assert.deepEqual(journal,{});
  capture({},stamp);
  capture({},"2026-12-01T09:12:00Z");
  const saved = journal[home.match_id];
  assert.equal(saved.recorded_at, stamp);
  for(const changes of [{team1_name:"Other"},{starts_at:stamp},{forfeit:true}]) {
    const row={...home,...changes};
    attachForecast(row,saved);
    assert.equal(row.forecast,undefined);
  }
  const done = {...home,status:"finished",score1:2,score2:0,winner_name:"Alpha",maps:[{map_name:"Dust2"}],game_results:[{},{}],lineups:{team1:["a"]},match_date:"2026-12-01"};
  attachForecast(done,saved);
  assert.equal(done.forecast.prob_team1,0.6);
  const savedArchive={contract_version:"1.0",matches:[done]};
  const revised = (delta) => updateArchive(savedArchive,[{...home,maps:[],score1:2,score2:0,...delta}]).matches[0];
  assert.equal(revised({}).maps.length,1);
  assert.equal(revised({score2:1}).maps.length,0);
  assert.equal(revised({score2:1}).game_results,undefined);
  assert.equal(revised({team2_name:"Other"}).forecast,undefined);
  assert.equal(revised({team1_name:"Other"}).lineups.team1.length,0);
  assert.throws(()=>combine({matches:[],source:"pandascore"},{matches:[{}],source:"other"}), /activation mismatch/);
}
