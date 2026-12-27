import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { queryCatalog } from "../server/catalog.js";
import {
  historyEvents,
  historyMatchesForTeam,
  historyOpponents,
  mergeHistoryMatches,
  summarizeHeadToHead,
} from "../docs/lib/history.js";
import { compatibleSlot, completeSeries, historyTeamKey, reconcileHistory } from "../docs/lib/history-identity.js";
import { rosterHistoryForTeam } from "../docs/lib/rosters.js";
import { historyRowsFromLive } from "./promote-live-snapshot.mjs";
import { historyFromObservation } from "./promote-liquipedia-history.mjs";
import { checkCard } from "./reconcile-cct-2026.mjs";

const history = JSON.parse(await readFile(new URL("../docs/data/history.json", import.meta.url), "utf8"));
const select = (id) => history.matches.find((m) => m.match_id === id);
const butterfly = select("hltv:2399328"),
  academy = select("hltv:2399514");
const partial = butterfly.alternate_sources.find((s) => s.match_id === "liquipedia:33a941182333a56709f5");
const alias = academy.alternate_sources.find((s) => s.match_id === "liquipedia:efc9c940e19f79a0cc58");
assert.deepEqual(
  [partial.team1_name, partial.score1, partial.score2, partial.best_of, partial.resolution],
  ["Butterfly", 1, 0, null, "unconfirmed_result"],
);
assert.equal(alias.team1_name, "IC.Acad");
assert.equal(alias.resolution, "confirmed");
assert.deepEqual(
  butterfly.maps.map((m) => [m.map_name, m.score1, m.score2]),
  [
    ["Nuke", 13, 5],
    ["Dust2", 10, 13],
    ["Ancient", 6, 13],
  ],
);
assert.equal(butterfly.winner_name, "Lavked");
assert.equal(academy.winner_name, "Lavked");
assert.equal(academy.score2, 2);
assert.equal(academy.score1, 0);

const clean = ({ alternate_sources, resolution, ...row }) => row;
const raw = { contract_version: "1.0", matches: [partial, academy, butterfly, alias].map(clean) };
const before = structuredClone(raw);
const merged = mergeHistoryMatches(raw);
assert.deepEqual(raw, before);
assert.equal(merged.matches.length, 2);
assert.deepEqual(mergeHistoryMatches(merged, [clean(alias), clean(partial)]), merged);

const catalog = (snapshot, params) =>
  queryCatalog(
    "matches",
    {
      history: snapshot,
      live: { events: [], matches: [] },
    },
    { history: "true", ...params },
  ).data;
for (const snapshot of [raw, merged, history]) {
  const day = (date) => ({ date_from: date, date_to: date });
  for (const [source, primary] of [
    [partial, butterfly],
    [alias, academy],
  ]) {
    for (const id of [source.match_id, primary.match_id]) {
      const row = catalog(snapshot, { id, detail: "full" });
      assert.equal(row.length, 1);
      assert.equal(row[0].match_id, primary.match_id);
      assert.equal(row[0].winner_name, "Lavked");
    }
  }
  for (const team of ["IC.Acad", "Inner Circle Academy", "Lavked"])
    assert.deepEqual(
      catalog(snapshot, { team, ...day("2026-10-27") }).map((m) => m.match_id),
      [academy.match_id],
    );
  assert.equal(catalog(snapshot, { team: "Inner Circle", ...day("2026-10-27") }).length, 0);
  assert.equal(
    catalog(snapshot, {
      team: "Lavked",
      player: "xm1nd",
      event: "CCT 2026 Europe Series 11",
      ...day("2026-10-22"),
    }).length,
    1,
  );
  assert.equal(catalog(snapshot, { team: "Butterfly", player: "xm1nd", ...day("2026-10-22") }).length, 0);
  const meetings = summarizeHeadToHead(snapshot, "Lavked", "Butterfly", butterfly.lineups.team2);
  assert.deepEqual(
    [meetings.wins, meetings.losses, meetings.current_era_wins, meetings.maps.length],
    [1, 0, 1, 3],
  );
  assert.equal(meetings.maps.find((m) => m.map_name === "Nuke").round_diff, -8);
  assert.equal(summarizeHeadToHead(snapshot, "Butterfly", "Lavked").wins, 0);
  assert.equal(summarizeHeadToHead(snapshot, "IC.Acad", "Lavked").losses, 1);
  assert.equal(
    historyOpponents(snapshot, "Lavked").find((o) => o.team_name === "Inner Circle Academy").matches,
    1,
  );
  assert.equal(historyMatchesForTeam(snapshot, "IC.Acad").filter((m) => m.match_date === "2026-10-27").length, 1);
  assert.equal(
    rosterHistoryForTeam(snapshot, "Lavked").filter((m) => m.match_id === butterfly.match_id).length,
    1,
  );
}
assert.deepEqual(
  catalog(history, { team: "Lavked", date_from: "2026-10-22", date_to: "2026-10-22" })
    .map((m) => m.match_id)
    .sort(),
  ["hltv:2399328", "hltv:2399495"],
);
assert.equal(historyEvents(raw).flatMap((e) => e.matches).length, 2);

// Two series in the same event on the same UTC day, including upper and grand finals.
// https://www.dust2.us/news/78766/faze-defeat-navi-junior-twice-to-secure-roman-imperium-cup-ix-championship
const rematches = ["hltv:2399052", "hltv:2399055"].map(select);
assert.equal(rematches[0].match_date, rematches[1].match_date);
assert.equal(rematches[0].event_name, rematches[1].event_name);
assert.equal(reconcileHistory(rematches).matches.length, 2);
assert.equal(
  reconcileHistory([rematches[0], { ...rematches[0], match_id: rematches[1].match_id }]).matches.length,
  2,
);
const ambiguous = reconcileHistory([...rematches, { ...rematches[0], match_id: "liquipedia:no-slot" }]);
assert.equal(ambiguous.matches.length, 2);
assert.equal(ambiguous.quarantined_matches[0].reason, "ambiguous_rematch");
assert.deepEqual(
  ["hltv:2397182", "hltv:2397185"].map((id) => select(id).match_date),
  ["2026-08-31", "2026-09-02"],
);

const a = { ...clean(academy), starts_at: alias.starts_at };
const b = clean(alias);
const resolve = (delta, primary = a) => reconcileHistory([primary, { ...b, ...delta }]);
for (const change of [
  { event_name: "CCT EU 2026 Series #13 - Round 4" },
  { event_name: "CCT EU 2026 Series #12 Qualifier" },
  { event_name: "CCT EU 2026 Series #12 - Round 5" },
  { event_name: "CCT EU 2026 Series #12 - Playoffs" },
  { starts_at: "2026-10-27T23:00:00Z" },
  { team1_name: "Inner Circle" },
  { match_date: "2026-10-28", starts_at: "2026-10-28T18:00:00Z" },
]) {
  assert.equal(resolve(change).matches.length, 2, JSON.stringify(change));
}
const unslotted = reconcileHistory([{ ...a, reviewed_stage: null, starts_at: null, result_recorded_at: null }, b]);
assert.equal(unslotted.matches.length, 1);
assert.equal(unslotted.quarantined_matches[0].reason, "unverified_slot");
assert.equal(compatibleSlot({ event_id: "cup-a" }, { event_id: "cup-b" }), false);
assert.equal(compatibleSlot({ stage_name: "Group A" }, { stage_name: "Group B" }), false);
assert.equal(compatibleSlot({ round_name: "Upper Final" }, { round_name: "Grand Final" }), false);
assert.equal(compatibleSlot({ phase: "swiss" }, { phase: "playoffs" }), false);
assert.notEqual(historyTeamKey(a, "Spirit.A"), historyTeamKey(a, "Spirit"));
assert.equal(historyTeamKey(a, "Spirit.A"), historyTeamKey(a, "Spirit Academy"));
assert.notEqual(
  historyTeamKey({ event_name: "Another event" }, "IC.Acad"),
  historyTeamKey(a, "Inner Circle Academy"),
);
const conflict = resolve({ score1: 2, score2: 0, winner_name: "IC.Acad" });
assert.equal(conflict.matches.length, 0);
assert.equal(conflict.quarantined_matches[0].alternate_sources[0].resolution, "conflicting_score");
assert.equal(resolve({ score_conflicts: [{ score1: 2, score2: 0 }] }).matches.length, 0);
assert.equal(reconcileHistory([partial]).matches.length, 0);
assert.equal(completeSeries({ ...partial, best_of: 1 }), true);
assert.equal(completeSeries({ ...partial, best_of: 3 }), false);
assert.equal(completeSeries({ ...partial, best_of: null }), false);
assert.equal(completeSeries({ ...b, score2: 2.5 }), false);
assert.equal(completeSeries({ ...b, winner_name: "IC.Acad" }), false);
assert.equal(historyEvents({ matches: [b] })[0].matches[0].series_format, null);
assert.equal(
  historyFromObservation({ ...alias, observation_id: alias.match_id, source_tier: "B-Tier", score2: 3 }).best_of,
  null,
);
const live = { ...partial, match_id: "hltv:test", product_tier: "tier_2", status: "finished" };
assert.equal(historyRowsFromLive({ matches: [live] }).length, 0);
assert.equal(historyRowsFromLive({ matches: [{ ...live, series_format: "bo1" }] })[0].best_of, 1);
assert.equal(historyRowsFromLive({ matches: [{ ...live, series_format: "bo3" }] }).length, 0);
const corrected = mergeHistoryMatches(merged, [
  { ...clean(academy), score1: 2, score2: 0, winner_name: "Inner Circle Academy" },
]);
assert.equal(corrected.matches.length, 1);
assert.equal(corrected.quarantined_matches[0].alternate_sources[0].match_id, alias.match_id);
const held = history.quarantined_matches.find((m) => m.match_id === "hltv:2399298");
assert.equal(held.reason, "unconfirmed_result");
assert.equal(catalog(history, { id: held.match_id }).length, 0);
assert.equal(
  mergeHistoryMatches({ contract_version: "1.0", matches: [], quarantined_matches: [held] }, [held]).matches
    .length,
  0,
);
const card = {
  ...butterfly,
  starts_at: butterfly.result_recorded_at,
  source_url: "https://www.hltv.org/matches/2399328/example",
  status: "finished",
  series_format: "bo3",
};
assert.throws(() => checkCard(butterfly, { ...card, score2: 0 }), /identity/);
assert.throws(() => checkCard(butterfly, { ...card, source_url: "https://example.com/" }), /identity/);
assert.throws(() => checkCard(butterfly, { ...card, starts_at: "2026-09-18T12:00:00Z" }), /date/);
console.log("CCT reconciliation, rematches, catalog, team and player history tests ok");
