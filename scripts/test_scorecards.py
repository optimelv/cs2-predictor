"""Network-free contract checks for optional map reports, photos and archived results."""
import copy
import json
import unittest
from unittest.mock import patch

import sync_scorecards as sync


def sample():
    match = dict(match_id="pandascore:1", winner_name="NAVI", team1_name="NAVI", team2_name="FURIA",
                 event_name="Open 2026", score1=1, score2=0, best_of=1, source="pandascore", tier="tier_1",
                 starts_at="2026-12-01T10:00:00Z", game_results=[dict(position=1, winner_name="NAVI")])
    source = dict(match_id="m", team1_id="a", team2_id="b", team1_name="FURIA", team2_name="Natus Vincere",
                  team1_score="0", team2_score="1", best_of="1", event_name=match["event_name"],
                  starts_at=match["starts_at"], status="completed", winner_team_id="b")
    game = dict(match_id="m", map_id="g", map_name="Mirage", team1_score="0", team2_score="13",
                duration_rounds="13", winner_team_id="b", map_number="1", status="completed")
    players = [dict(match_id="m", map_id="g", team_id="a" if i < 5 else "b",
                    team_name="FURIA" if i < 5 else "NAVI", player_id=str(i), player_name=f"Player{i}",
                    kills="0" if i < 5 else "13", deaths="13" if i < 5 else "0",
                    plus_minus="-13" if i < 5 else "13", assists="0" if i else "", adr="" if i < 5 else "105.2")
               for i in range(10)]
    return dict(matches=[match], scope={}), dict(matches=[source], maps=[game], player_map_stats=players, map_vetoes=[])


class ScorecardTests(unittest.TestCase):
    def test_reverse_identity_zero_null_and_replay(self):
        archive, tables = sample()
        with patch.object(sync, "download", side_effect=AssertionError("network")):
            self.assertEqual(sync.integrate(archive, tables), {"updated": 1})
            m = archive["matches"][0]
            self.assertEqual(m["maps"][0]["score1"], 13)
            self.assertEqual(m["lineups"]["team1"][0], "Player5")
            lines = m["box_scores"]["by_map"][0]["team2"]
            self.assertIsNone(lines[0]["assists"])
            self.assertIsNone(lines[0]["adr"])
            self.assertEqual(lines[1]["assists"], 0)
            self.assertEqual(sync.integrate(archive, tables), {"retained": 1})
            tables["player_map_stats"][-1]["adr"] = ""
            self.assertEqual(sync.integrate(archive, tables), {"retained": 1})

    def test_ambiguity_and_wrong_scope(self):
        for change in (dict(starts_at="2026-12-02T10:00:00Z"), dict(team1_name="FURIA Academy"),
                       dict(event_name="Open 2026 qualifier"), dict(status="cancelled")):
            hist, tables = sample()
            tables["matches"][0].update(change)
            self.assertFalse(sync.integrate(hist, tables))
            self.assertNotIn("maps", hist["matches"][0])
        hist, tables = sample()
        tables["matches"] *= 2
        self.assertEqual(sync.integrate(hist, tables), {"quarantined": 1})
        self.assertNotIn("maps", hist["matches"][0])
        hist, tables = sample()
        hist["matches"][0]["tier"] = "tier_3"
        self.assertFalse(sync.integrate(hist, tables))

    def test_invalid_maps_leave_original_intact(self):
        for change in (dict(map_number="2"), dict(duration_rounds="5"), dict(winner_team_id="a"),
                       dict(map_name="TBD"), dict(team1_score="12", duration_rounds="25"),
                       dict(status="abandoned"), dict(team1_score="6", duration_rounds="19")):
            hist, tables = sample()
            sync.integrate(hist, tables)
            previous = copy.deepcopy(hist)
            tables["maps"][0].update(change)
            self.assertEqual(sync.integrate(hist, tables), {"quarantined": 1})
            self.assertEqual(hist, previous)
        hist, tables = sample()
        tables["maps"][0].update(team1_score="14", team2_score="16", duration_rounds="30")
        self.assertEqual(sync.integrate(hist, tables), {"updated": 1})

    def test_incomplete_or_duplicate_players_only_import_valid_maps(self):
        for change in (dict(player_id="2"), dict(team_id="b"), dict(player_name="Player1"),
                       dict(adr="NaN"), dict(kills="-1"), dict(plus_minus="11")):
            hist, tables = sample()
            tables["player_map_stats"][0].update(change)
            sync.integrate(hist, tables)
            m = hist["matches"][0]
            self.assertIn("maps", m)
            self.assertNotIn("lineups", m)
            self.assertNotIn("box_scores", m)
        hist, tables = sample()
        sync.integrate(hist, tables)
        before = copy.deepcopy(hist)
        del tables["player_map_stats"][1]
        sync.integrate(hist, tables)
        self.assertEqual(hist, before)

    def test_portrait_requires_exact_unambiguous_identity(self):
        row = '<tr><a href="/players/p1/">One</a><a href="/teams/nt/">NAVI</a><img src="/media/avatars/p1-96.webp"></tr>'
        index = sync.PortraitIndex()
        index.feed(row.replace("p1-96", "other-96") + row.replace("/media/", "https://example.com/media/"))
        self.assertEqual(index.entries, {})
        index.feed(row)
        self.assertIn("p1-96.webp", index.entries["natus vincere|one"][0])
        index.feed(row.replace("p1", "p2"))
        self.assertIsNone(index.entries["natus vincere|one"])

    def test_published_reports(self):
        history = json.loads((sync.DATA / "history.json").read_text())
        major = json.loads((sync.DATA / "singapore-2026.json").read_text())
        played = sync.Counter()
        for m in history["matches"]:
            if m.get("source") != "pandascore" or not m.get("maps") or m.get("forfeit"):
                continue
            sync.validate_maps(m, m["maps"])
            if m["event_name"] == major["event"]:
                for s in ("team1", "team2"):
                    played[sync.club(m[s + "_name"])] += len(m["maps"])
            if not m.get("box_scores"):
                continue
            report = m["box_scores"]
            self.assertEqual(len(report["by_map"]), len(m["maps"]))
            for b in report["by_map"]:
                if b:
                    for side in ("team1", "team2"):
                        self.assertEqual(len(b[side]), 5)
                        self.assertEqual(len({p["nickname"].lower() for p in b[side]}), 5)
            if report.get("series") and all(report["by_map"]):
                for side in ("team1", "team2"):
                    for p in report["series"][side]:
                        for key in ("kills", "deaths", "assists"):
                            self.assertEqual(p[key], sum(r[key] for b in report["by_map"] for r in b[side]
                                                        if r["nickname"] == p["nickname"]))
        self.assertEqual(set(played), set(major["teams"]))
        for team, roster in major["teams"].items():
            self.assertEqual(len(roster), 5)
            self.assertEqual({r["maps"] for r in roster}, {played[team]})


if __name__ == "__main__":
    unittest.main()
