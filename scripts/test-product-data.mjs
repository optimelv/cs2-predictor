import assert from "node:assert/strict";
import { build } from "esbuild";
const result = await build({
  entryPoints: ["web/lib/desk.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const desk = await import(
  "data:text/javascript;base64," +
    Buffer.from(result.outputFiles[0].text).toString("base64")
);
const now = new Date().toISOString(),
  old = new Date(Date.now() - 86_400_000).toISOString();
const match = {
  match_id: "test:1",
  event_id: "test:event",
  event_name: "IEM Test",
  product_tier: "tier_1",
  team1_name: "A",
  team2_name: "B",
  starts_at: now,
  status: "upcoming",
  prob_team1: 0.65,
};
const data = {
  snapshot: {
    coverage: {
      events: [{ id: "test:event", name: "IEM Test", product_tier: "tier_1" }],
      daily_matches: [match],
      last_verified_utc: old,
    },
  },
  players: [],
  assets: {},
  warnings: [],
};
for (const value of [undefined, null, "", false, true, "bad"])
  assert.equal(desk.number(value), null);
assert.equal(desk.number(0), 0);
assert.deepEqual(
  desk.participantNames([
    "Natus Vincere",
    "FUT",
    "NAVI",
    "FUT Esports",
    "NAVI Junior",
    "TBD",
  ]),
  ["NAVI", "FUT Esports", "NAVI Junior"],
);
assert.equal(desk.clubKey("NIP"), desk.clubKey("Ninjas in Pyjamas"));
assert.equal(desk.probability({ ...match, status: "cancelled" }), null);
assert.equal(desk.probability({ ...match, model_coverage: "limited" }), null);
assert.ok(
  desk.matchPriority({
    ...match,
    starts_at: new Date(Date.now() + 3600000).toISOString(),
  }) < desk.matchPriority({ ...match, status: "cancelled", starts_at: old }),
);
assert.equal(desk.sourceAge("bad"), null);
assert.equal(desk.sourceAge(new Date(Date.now() + 60_000).toISOString()), null);
assert.equal(desk.matchState({ ...match, starts_at: old }), "Awaiting result");
assert.equal(
  desk.winner({ ...match, status: "finished", score1: null, score2: 2 }),
  null,
);
assert.equal(desk.winner({ ...match, predicted_winner: "A" }), null);
assert.equal(
  desk.winner({ ...match, status: "finished", score1: 0, score2: 2 }),
  "B",
);
const final = {
  ...match,
  status: "finished",
  score1: 2,
  score2: 0,
  winner_name: "A",
  slot_id: "round:1",
};
assert.deepEqual(desk.mergeMatches([final], [match]), [final]);
assert.equal(
  desk.mergeMatches(
    [match],
    [{ ...match, team2_name: "C", prob_team1: null }],
  )[0].prob_team1,
  null,
);
assert.equal(
  desk.mergeMatches(
    [{ ...match, slot_id: "semi:2" }],
    [{ ...match, slot_id: "semi:1", prob_team1: null }],
  )[0].slot_id,
  "semi:2",
);
const canonical = desk.canonicalEvents([
  {
    id: "stored",
    name: "IEM Test",
    location: "Berlin",
    participants: ["A"],
    format: { type: "gsl", label: "GSL groups" },
  },
  { id: "provider", name: "IEM Test", status: "finished", participants: ["B"] },
]);
const aliases = desk.canonicalEvents(
  [
    {
      id: "blast-rivals-s2-2026",
      name: "BLAST Rivals 2026 Season 2",
      start_date: "2026-11-09",
      matches: [match],
    },
    {
      id: "pandascore:series:11137",
      name: "BLAST Rivals Fall 2026",
      start_date: "2026-11-11",
      matches: [],
    },
  ],
  true,
);
assert.equal(aliases.length, 1);
assert.equal(aliases[0].id, "blast-rivals-s2-2026");
assert.equal(aliases[0].start_date, "2026-11-11");
assert.deepEqual(aliases[0].matches, []);
assert.equal(canonical.length, 1);
assert.equal(canonical[0].id, "stored");
assert.equal(canonical[0].status, "finished");
assert.equal(canonical[0].format.type, "gsl");
assert.deepEqual(canonical[0].participants, ["A", "B"]);
let replies = {};
const originalFetch = globalThis.fetch;
globalThis.fetch = async (path) => {
  if (replies[path] instanceof Error) throw replies[path];
  return new Response(JSON.stringify(replies[path]), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};
try {
  replies = {
    "/next/desk.json": data.snapshot,
    "/data/players.json": new Error("offline"),
    "/data/team-assets.json": new Error("offline"),
  };
  const partial = await desk.loadDesk(new AbortController().signal);
  assert.equal(partial.snapshot.coverage.daily_matches.length, 1);
  assert.equal(partial.warnings.length, 2);
  assert.deepEqual(partial.players, []);
  replies["/next/desk.json"] = { coverage: { events: null } };
  await assert.rejects(() => desk.loadDesk(new AbortController().signal));
  replies["/api/live-snapshot"] = {
    ok: true,
    contract_version: "1.1",
    fetched_at_utc: now,
    matches: [
      final,
      {
        ...match,
        match_id: "excluded",
        event_name: "Regional Cash Cup",
        product_tier: "excluded",
      },
    ],
    events: [],
    players: [],
  };
  const updated = await desk.refreshFeed(data, new AbortController().signal);
  assert.equal(updated.snapshot.coverage.daily_matches.length, 1);
  assert.equal(updated.snapshot.coverage.daily_matches[0].status, "finished");
  assert.equal(updated.snapshot.coverage.last_verified_utc, now);
  const pandaEvent = {
    id: "provider",
    name: "IEM Test",
    product_tier: "tier_1",
    participants: ["A", "B"],
    matches: [final],
    bracket: { rounds: [] },
  };
  replies["/api/live-snapshot"] = {
    ...replies["/api/live-snapshot"],
    source: "pandascore",
    events: [pandaEvent],
  };
  const panda = await desk.refreshFeed(
    {
      ...data,
      snapshot: {
        ...data.snapshot,
        upcoming_predictions: [{ ...match, match_id: "obsolete" }],
        coverage: {
          ...data.snapshot.coverage,
          daily_matches: [match, { ...match, match_id: "old-fixture" }],
        },
      },
    },
    new AbortController().signal,
  );
  assert.deepEqual(
    desk.allMatches(panda).map((m) => m.match_id),
    [match.match_id],
    "PandaScore owns the current board without replaying old fixtures",
  );
  assert.equal(panda.snapshot.coverage.fixture_provider, "pandascore");
  assert.equal(panda.snapshot.coverage.events[0].id, "test:event");
  assert.deepEqual(
    panda.snapshot.coverage.events[0].bracket,
    pandaEvent.bracket,
  );
  replies["/api/live-snapshot"].fetched_at_utc = old;
  assert.equal(
    await desk.refreshFeed(updated, new AbortController().signal),
    updated,
  );
  replies["/api/live-snapshot"].source_health = { access_error: "paused" };
  assert.equal(
    (await desk.refreshFeed(updated, new AbortController().signal))
      .feedUnavailable,
    true,
  );
  replies["/api/live-snapshot"].fetched_at_utc = "invalid";
  await assert.rejects(() =>
    desk.refreshFeed(updated, new AbortController().signal),
  );
  const incoming = {
    ...data,
    players: [
      {
        player_id: "p1",
        nickname: "one",
        rating_3_0: 1.2,
        stats_window: "past_3_months",
        stats_through_date: now.slice(0, 10),
      },
    ],
  };
  const merged = desk.mergeDesk(updated, incoming);
  assert.equal(merged.snapshot.coverage.last_verified_utc, now);
  assert.equal(merged.players[0].rating_3_0, 1.2);
  console.log(
    "Product data checks passed: missing values, status, winners, stable slots, changed opponents, aliases, partial failures, monotonic source time, independent profiles.",
  );
} finally {
  globalThis.fetch = originalFetch;
}

const reference = Date.parse("2026-11-02T12:00:00Z");
assert.equal(desk.eventPhase({ end_date: "2026-11-01" }, reference), "archive");
assert.equal(
  desk.eventPhase({ start_date: "2026-11-03" }, reference),
  "current",
);
assert.equal(
  desk.eventPhase({ matches: [{ ...final, starts_at: undefined }] }, reference),
  "archive",
);
assert.equal(desk.eventPhase({}, reference), "unscheduled");
assert.equal(
  desk.eventPhase(
    { matches: [{ ...match, starts_at: "2026-11-03T12:00:00Z" }] },
    reference,
  ),
  "current",
);

assert.equal(
  desk.eventPhase({ end_date: "2026-11-05", matches: [final] }, reference),
  "current",
  "A partial completed round does not archive an ongoing event",
);

const ranked = {
  ...data,
  snapshot: {
    ...data.snapshot,
    model_state: {
      teams: [
        {
          team_name: "Team Alpha",
          elo: 1800,
          vrs_rank: 8,
          vrs_points: 1200,
          ranking_date: "2026-10-01",
        },
      ],
    },
    coverage: {
      ...data.snapshot.coverage,
      vrs: {
        as_of: "2026-11-01",
        teams: [
          { team_name: "Team Alpha", rank: 3, points: 1700 },
          { team_name: "New Team", rank: 1, points: 1900 },
        ],
      },
    },
  },
};
assert.equal(desk.teamRating(ranked, "team alpha").vrs_rank, 3);
assert.equal(desk.teamRating(ranked, "team alpha").elo, 1800);
assert.equal(desk.teamRating(ranked, "New Team").vrs_rank, 1);
assert.equal(desk.teamRating(ranked, "Unknown"), undefined);
ranked.snapshot.coverage.vrs.as_of = "2026-09-01";
assert.equal(desk.teamRating(ranked, "Team Alpha").vrs_rank, 8);
ranked.snapshot.coverage.vrs.teams.push({
  team_name: "Team Alpha",
  rank: 10,
  points: 900,
});
assert.equal(desk.teamRating(ranked, "Team Alpha").vrs_rank, undefined);

const archived = { ...final, match_id: "old-fin", score1: 2, score2: 0 };
const retracted = { ...match, match_id: "old-start" };
const [retained] = desk.canonicalEvents(
  [
    {
      id: "pgl-singapore-major-2026",
      name: "PGL Singapore Major 2026",
      matches: [archived, retracted],
      bracket: {
        rounds: [{ name: "Stage 1 · Round", matches: [archived, retracted] }],
      },
    },
    {
      id: "pandascore:series:11176",
      name: "PGL Major Singapore 2026",
      matches: [],
      status: "finished",
    },
  ],
  true,
);
assert.equal(retained.id, desk.canonicalEventId("pandascore:series:11176"));
assert.deepEqual(retained.matches, [archived]);
assert.deepEqual(
  retained.bracket.rounds.flatMap((r) => r.matches),
  [archived],
);
assert.equal(desk.winner({ ...archived, winner_name: "B" }), "A");
assert.equal(
  desk.matchState({ ...match, starts_at: "2020-01-01", status: "live" }),
  "Awaiting result",
);
assert.ok(
  desk.matchPriority({ ...match, starts_at: "2020-01-01", status: "live" }) > 3,
);

assert.equal(desk.timeLabel("2026-03-30"), "Time pending");
assert.equal(desk.matchPriority({ ...match, status: "delayed" }), 4);
assert.equal(desk.probability({ ...match, status: "delayed" }), null);

// Realistic but isolated inputs, independent of next month's ranking or transfers.
{
  const bundle = await build({
    entryPoints: ["web/lib/roster.ts"],
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
  });
  const { rosterFor, rosterDirectory, rosterPortrait } = await import(
    "data:text/javascript;base64," +
      Buffer.from(bundle.outputFiles[0].text).toString("base64")
  );
  const vrs = {
    as_of: "2026-12-07",
    teams: [
      { team_name: "Astralis", players: ["phzy", "ryu", "siuhy", "Staehr"] },
    ],
  };
  const source = {
    snapshot: { coverage: { vrs } },
    players: [
      { team_name: "Astralis", nickname: "RYU", player_id: "record:1" },
      { team_name: "Other", nickname: "phzy", player_id: "record:2" },
    ],
  };
  const roster = rosterFor(source, "Astralis");
  assert.equal(roster.officialCount, 4);
  assert.equal(roster.members.length, 5);
  assert.ok(roster.source);
  assert.equal(roster.members[0].player_id, "roster:astralis:phzy");
  assert.equal(roster.members[1].player_id, "record:1");
  const directory = rosterDirectory(source);
  assert.equal(new Set(directory.map((p) => p.player_id)).size, 6);
  assert.ok(
    roster.members.every((p) =>
      directory.some((d) => d.player_id === p.player_id),
    ),
  );
  vrs.as_of = "2027-01-01";
  assert.equal(rosterFor(source, "Astralis").members.length, 4);
  assert.ok(rosterPortrait({ team_name: "FURIA", nickname: "FalleN" })?.source);
  assert.match(
    rosterPortrait({ team_name: "GOSH", nickname: "asap" }).src,
    /\/player\/image\/23805\//,
  );
  assert.equal(desk.clubKey("GOSH"), desk.clubKey("BC.Game Esports"));
  const archived = rosterDirectory({ ...source,
    players: [{ nickname:"device", player_id:"test:1", team_name:"100 Thieves" },{ nickname:"Techno", player_id:"test:2", team_name:"The MongolZ" }],
    participants:[{ team_name:"100 Thieves", nickname:"dev1ce" },{ team_name:"TheMongolz", nickname:"Techno4K" },{ team_name:"Other", nickname:"Techno4K" }] });
  assert.equal(archived.filter(p=>p.nickname==="Techno4K").length, 1);
  assert.equal(archived.find(p=>p.nickname==="Techno4K").team_name, "Other");
  assert.equal(archived.filter(p=>p.nickname==="dev1ce").length, 0);
  assert.match(rosterPortrait({team_name:"FUT Esports",nickname:"coolio"}).src,/futesports\.gg/);
  assert.match(rosterPortrait({team_name:"Wildcard",nickname:"fr3nd"}).src,/prosettings\.net/);
  assert.equal(
    rosterPortrait({ team_name: "FURIA Academy", nickname: "FalleN" }),
    undefined,
  );
}

{
 const compiled=await build({entryPoints:["web/lib/box-score.ts"],bundle:true,format:"esm",platform:"node",write:false});
 const {aggregateBox}=await import("data:text/javascript;base64,"+Buffer.from(compiled.outputFiles[0].text).toString("base64"));
 const five=prefix=>Array.from({length:5},(_,i)=>({nickname:prefix+i,kills:i,deaths:12,assists:0,adr:50}));
 const map={team1:five("a"),team2:five("b")},second=structuredClone(map);
 second.team1[0].adr=100;second.team2[0].adr=null;second.team2[0].assists=null;
 second.team1.reverse();
 const all=aggregateBox([map,second],[15,20]);
 assert.deepEqual(all.team1[0],{nickname:"a0",kills:0,deaths:24,assists:0,adr:78.6});
 assert.equal(all.team2[0].adr,null);
 assert.equal(all.team2[0].assists,null);
 assert.equal(aggregateBox([map,null],[15,20]),undefined);
 second.team2[0].nickname="sub";
 assert.equal(aggregateBox([map,second],[15,20]),undefined);
 const thin={...data,players:[{nickname:"Test",player_id:"1"}],identitiesRequested:true,profilesRequested:false};
 assert.deepEqual(desk.mergeDesk(thin,{...data,profilesRequested:true}).players,[],"Never promote a thin identity to a statistical profile");
}
