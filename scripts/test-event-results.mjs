import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  collectEventResults,
  completeKnockoutRounds,
  uniqueEventResults,
} from "../server/event-results.js";
import { compileBracketContract } from "../server/bracket-contract.js";
import { queryCatalog } from "../server/catalog.js";
const load = async (name) =>
  JSON.parse(await readFile(`docs/data/${name}.json`, "utf8"));
const datasets = {
  predictions: await load("predictions"),
  live: await load("live-snapshot"),
  history: await load("history"),
  players: await load("players"),
};
const blast = queryCatalog("brackets", datasets, {
  id: "blast-bounty-s2-finals-2026",
}).data[0];
assert.equal(blast.source, "reconstructed");
assert.deepEqual(
  blast.lanes[0].rounds.map((r) => r.matches.length),
  [4, 2, 1],
);
assert.equal(
  blast.lanes[0].rounds.flatMap((r) => r.matches).flatMap((m) => m.feeds_from)
    .length,
  6,
);
assert.equal(blast.unassigned.length, 0);
assert.ok(blast.matches.every((m) => m.status === "finished"));
const ewc = queryCatalog("brackets", datasets, { id: "esports-world-cup-2026" })
  .data[0];
assert.ok(ewc.matches.length >= 56);
assert.notEqual(ewc.source, "reconstructed");
assert.equal(
  new Set(
    [
      ...ewc.lanes.flatMap((l) => l.rounds.flatMap((r) => r.matches)),
      ...ewc.unassigned,
    ].map((m) => m.match_id),
  ).size,
  ewc.matches.length,
);
const m = (id, a, b, score1 = 2, score2 = 0) => ({
  match_id: id,
  event_name: "Test",
  team1_name: a,
  team2_name: b,
  status: "finished",
  score1,
  score2,
  match_date: "2026-01-01",
});
const rows = [m("a", "A", "B"), m("b", "C", "D"), m("f", "A", "C")];
const event = {
  id: "test",
  name: "Test",
  format: { type: "single_elimination" },
  bracket: {
    rounds: [
      {
        name: "Grand Final",
        matches: [{ ...rows[2], status: "live", score1: null, score2: null }],
      },
    ],
  },
};
assert.equal(
  collectEventResults(event, [], rows, []).find((m) => m.match_id === "f")
    .status,
  "finished",
);
assert.deepEqual(
  completeKnockoutRounds(event, rows).map((r) => r.matches.length),
  [2, 1],
);
assert.equal(completeKnockoutRounds(event, rows.slice(1)), null);
assert.equal(
  completeKnockoutRounds(event, [...rows, m("extra", "B", "D")]),
  null,
);
assert.equal(
  completeKnockoutRounds(
    event,
    rows.map((m) => ({ ...m, score1: null })),
  ),
  null,
);
assert.equal(
  completeKnockoutRounds(
    { ...event, format: { type: "double_elimination" } },
    rows,
  ),
  null,
);
assert.equal(completeKnockoutRounds({ ...event, bracket: null }, rows), null);
const reversed = {
  ...event,
  bracket: {
    rounds: [
      { name: "Playoffs · Grand Final", matches: [rows[2]] },
      { name: "Playoffs · Semifinals", matches: rows.slice(0, 2) },
      { name: "Group A · Round 1", matches: [m("g", "E", "F")] },
    ],
  },
};
const draw = compileBracketContract(reversed, []);
assert.equal(draw.lanes.length, 2);
assert.deepEqual(draw.lanes[0].rounds[1].matches[0].feeds_from, ["a", "b"]);
assert.deepEqual(
  draw.lanes[0].rounds.map((r) => r.label),
  ["Semifinals", "Grand Final"],
);
console.log(
  "Event results: archived finals preserved, complete winner paths, partial draw coverage and stage ordering passed.",
);

const cross = [m("hltv:1", "A", "B"), m("pandascore:2", "B", "A", 0, 2)];
assert.deepEqual(
  uniqueEventResults(cross).map((m) => m.match_id),
  ["pandascore:2"],
);
assert.deepEqual(uniqueEventResults(cross)[0].alternate_match_ids, ["hltv:1"]);
assert.equal(uniqueEventResults([{...cross[0],stage_name:"Upper Final"}, {...cross[1],stage_name:"Grand Final"}]).length,2);
assert.equal(uniqueEventResults([{...cross[0],starts_at:"2026-01-01T10:00:00Z"}, {...cross[1],starts_at:"2026-01-01T17:00:00Z"}]).length,2);
assert.equal(
  uniqueEventResults([...cross, m("hltv:3", "A", "B")]).length,
  3,
  "Ambiguous same-day rematches must stay separate",
);
assert.equal(
  uniqueEventResults([cross[0], { ...cross[1], score1: 1 }]).length,
  2,
  "Conflicting results must not be silently collapsed",
);

// A rolling feed can drop any specific tournament. Keep archive lag reproducible.
const fixtureFinal = {
  ...m("pandascore:fixture", "Alpha", "Bravo"),
  event_id: "fixture",
  event_name: "IEM QA fixture",
  product_tier: "tier_1",
  round_name: "Grand Final",
  starts_at: "2026-01-01T10:00:00Z",
};
const fixtureData = {
  ...datasets,
  history: { matches: [] },
  live: {
    ...datasets.live,
    matches: [],
    events: [
      {
        id: "fixture",
        name: fixtureFinal.event_name,
        product_tier: "tier_1",
        matches: [fixtureFinal],
      },
    ],
  },
};
const latestFinal = queryCatalog("brackets", fixtureData, {
  id: "fixture",
}).data[0].matches.find((r) => r.match_id === fixtureFinal.match_id);
assert.ok(latestFinal, "The current event must expose its published final");
const detail = queryCatalog("matches", fixtureData, {
  history: "1",
  id: latestFinal.match_id,
  detail: "full",
});
assert.equal(
  detail.data.length,
  1,
  "A published final must open even before the historical export catches up",
);
assert.equal(detail.data[0].status, "finished");
assert.equal(detail.data[0].score1, latestFinal.score1);
for (const change of [{score1:1, winner_name:"Alpha"}, {score1:1, series_format:"bo3"}, {status:"live"}]) {
  const lag = structuredClone(fixtureData);
  Object.assign(lag.live.events[0].matches[0], change);
  assert.equal(queryCatalog("matches", lag, {history:"1",id:fixtureFinal.match_id}).data.length, 0,
    "The fallback must not turn a partial result into a historical win");
}
const stable = compileBracketContract(
  {
    id: "slots",
    bracket: {
      rounds: [
        {
          name: "Semifinals",
          matches: [
            { ...rows[0], slot_id: "original:a" },
            { ...rows[1], slot_id: "original:b" },
          ],
        },
        {
          name: "Grand Final",
          matches: [
            {
              ...rows[2],
              slot_id: "original:f",
              feeds_from: ["original:a", "original:b"],
            },
          ],
        },
      ],
    },
  },
  rows.map((m) => ({ ...m, slot_id: m.match_id, feeds_from: [] })),
);
assert.deepEqual(stable.lanes[0].rounds[1].matches[0].feeds_from, [
  "original:a",
  "original:b",
]);
assert.equal(stable.lanes[0].rounds[0].matches[0].slot_id, "original:a");

assert.equal(
  uniqueEventResults([cross[0], { ...cross[1], status: "live" }]).length,
  2,
  "An unfinished series is not a duplicate final",
);

const stageRows = [1, 2, 3].flatMap((stage) =>
  [5, 2, 1, 4, 3].map((round) => ({
    ...m("pandascore:" + stage + "-" + round, "Alpha", "Bravo"),
    stage_name: "Stage " + stage,
    round_name: "Round " + round,
  })),
);
const stagesDraw = compileBracketContract(
  {
    id: "major-qa",
    name: "Major QA",
    bracket: {
      rounds: [1, 2, 3].map((stage) => ({
        id: "block-" + stage,
        name: "Stage " + stage + " · Round",
        matches: stageRows.filter(
          (r) =>
            r.stage_name === "Stage " + stage &&
            r.match_id !== "pandascore:1-1",
        ),
      })),
    },
  },
  stageRows,
  null,
);
assert.deepEqual(
  stagesDraw.lanes.map((l) => l.label),
  ["Stage 1", "Stage 2", "Stage 3"],
);
for (const lane of stagesDraw.lanes) {
  assert.deepEqual(
    lane.rounds.map((r) => r.label),
    [1, 2, 3, 4, 5].map((n) => "Round " + n),
  );
  assert.equal(new Set(lane.rounds.map((r) => r.id)).size, 5);
  assert.ok(
    lane.rounds.every(
      (r) =>
        r.matches.length === 1 &&
        r.matches[0].stage_name === lane.label &&
        !r.matches[0].feeds_from.length,
    ),
  );
}
assert.deepEqual(stagesDraw.unassigned, []);
const actual = (datasets.live.matches || []).find(
  (m) =>
    m.status === "finished" &&
    m.match_id &&
    m.score1 != null &&
    m.score2 != null,
);
if (actual) {
  const logged = queryCatalog("matches", datasets, {
    id: actual.match_id,
    detail: "full",
    history: "1",
  }).data[0];
  assert.equal(logged?.match_id, actual.match_id);
  assert.deepEqual(
    [logged.score1, logged.score2],
    [actual.score1, actual.score2],
  );
}
