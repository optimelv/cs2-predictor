"""Add verified scorecards to existing results, without touching fixtures or predictions."""
import argparse
import csv
import io
import json
import math
import os
import re
import subprocess
import sys
import unicodedata
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "docs/data"
CITO = "https://www.citoapi.com/datasets/cs2/"
CREDIT = "https://citoapi.com/cs2-dataset/"
DIRECTORY = "https://www.cs2majors.com/players/"
# Use the same exact aliases as the website, including temporary Major names.
ALIASES = json.loads(subprocess.check_output([
    "node", "--input-type=module", "-e",
    "import {clubAliases} from './docs/lib/club-aliases.js';console.log(JSON.stringify(Object.fromEntries(clubAliases)))",
], cwd=ROOT))
BOUNDS = {"matches": 2, "maps": 5, "player_map_stats": 18, "map_vetoes": 4}


def normal(text):
    folded = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub("[^a-z0-9]+", " ", folded.lower()).strip()


def club(text):
    name = normal(text)
    return ALIASES.get(name, name)


def event(text):
    # Exclude qualifiers, academy squads and similarly named events.
    name = re.sub(r" stage [123]$", "", normal(text))
    return {"blast rivals 2026 season 2": "blast rivals fall 2026"}.get(name, name)


def instant(text):
    value = datetime.fromisoformat(text.replace("Z", "+00:00"))
    if value.tzinfo is None:
        raise ValueError("Missing UTC offset")
    return value


def check(ok, label):
    if not ok:
        raise ValueError(label)


def bounded(value, limit, cast=int):
    n = cast(value)
    check(math.isfinite(n) and 0 <= n <= limit, "Out of range")
    return n


def key(row):
    return event(row["event_name"]), tuple(sorted(club(row[s + "_name"]) for s in ("team1", "team2")))


def map_key(row):
    return normal(row["map_name"]), row["score1"], row["score2"]


def validate_maps(match, maps):
    sides = [match["team1_name"], match["team2_name"]]
    n = match["score1"] + match["score2"]
    best_of = match.get("best_of")
    check(best_of in (1, 3, 5) and 0 <= min(match["score1"], match["score2"]) and
          max(match["score1"], match["score2"]) == best_of // 2 + 1 and
          match["score1"] != match["score2"], "Incomplete series")
    check(n == len(maps) and n > 0 and len({normal(m["map_name"]) for m in maps}) == n, "Missing or duplicate maps")
    games = match.get("game_results") or []
    check(not games or sorted(g["position"] for g in games) == list(range(1, n + 1)), "Uncertain map order")
    winners = []
    for pos, m in enumerate(maps, 1):
        a, b = m["score1"], m["score2"]
        hi, lo = max(a, b), min(a, b)
        check(isinstance(a, int) and isinstance(b, int) and lo >= 0 and
              ((hi == 13 and lo <= 11) or (hi >= 16 and (hi - 13) % 3 == 0 and 2 <= hi - lo <= 4)), "Invalid MR12 result")
        winner = sides[int(b > a)]
        check(m["winner_name"] == winner and all(g["winner_name"] == winner for g in games if g["position"] == pos), "Map winner conflicts with provider")
        winners.append(winner)
    check([winners.count(s) for s in sides] == [match["score1"], match["score2"]], "Series tally")
    check(sides[int(match["score2"] > match["score1"])] == match["winner_name"] and winners[-1] == match["winner_name"], "Winner mismatch")


def decode_players(group, match, src, index, rounds):
    check(len(group) == 10 and len({r["player_id"] for r in group}) == 10, "Incomplete scoreboard")
    teams = [[], []]
    for r in group:
        side = index.index(r["team_id"])
        check(club(r["team_name"]) == club(match[f"team{side + 1}_name"]), "Participant team")
        check(r["match_id"] == src["match_id"] and r["player_id"], "Foreign player row")
        nick = r["player_name"].strip()
        check(0 < len(nick) <= 48 and nick.isprintable(), "Player name")
        kills, deaths = bounded(r["kills"], rounds * 5), bounded(r["deaths"], rounds)
        check(int(r["plus_minus"]) == kills - deaths, "K/D mismatch")
        # Null is different from zero. Never average a partial ADR sample into a series.
        teams[side].append(dict(nickname=nick, kills=kills, deaths=deaths,
                                assists=bounded(r["assists"], rounds * 5) if r["assists"] else None,
                                adr=bounded(r["adr"], 600, float) if r["adr"] else None))
    check(all(len(t) == 5 for t in teams) and len({r["nickname"].lower() for t in teams for r in t}) == 10, "Ambiguous roster")
    return {f"team{i+1}": sorted(t, key=lambda x: x["nickname"].lower()) for i, t in enumerate(teams)}


def enrich(match, src, rows, players, picks):
    check(key(match) == key(src) and src["status"] == "completed" and not match.get("forfeit"), "Identity")
    check(abs((instant(match["starts_at"]) - instant(src["starts_at"])).total_seconds()) <= 6 * 3600, "Kickoff")
    reverse = club(match["team1_name"]) != club(src["team1_name"])
    sides = ["team2", "team1"] if reverse else ["team1", "team2"]
    ids = [src[s + "_id"] for s in sides]
    check(all(ids) and ids[0] != ids[1] and key(match)[1][0] != key(match)[1][1], "Teams")
    check(int(src["best_of"]) == match["best_of"] and
          [int(src[s + "_score"]) for s in sides] == [match["score1"], match["score2"]] and
          src["winner_team_id"] == ids[int(match["score2"] > match["score1"])], "Series conflict")
    played = sorted([m for m in rows if m["status"] != "map_not_played"], key=lambda m: int(m["map_number"]))
    maps, boxes = [], []
    for pos, m in enumerate(played, 1):
        check(m["status"] == "completed" and int(m["map_number"]) == pos and m["match_id"] == src["match_id"], "Map order or status")
        a, b = (bounded(m[s + "_score"], 200) for s in sides)
        check(m["winner_team_id"] == ids[int(b > a)] and a + b == int(m["duration_rounds"]), "Rounds conflict")
        name = m["map_name"].strip()
        check(re.fullmatch(r"[a-zA-Z0-9 ]{2,24}", name) and normal(name) not in ("default", "unknown", "tba", "tbd"), "Map name")
        row = dict(map_name=name, score1=a, score2=b, winner_name=match["team1_name" if a > b else "team2_name"])
        pick = [r for r in picks if r["action"] == "pick" and normal(r["map_name"]) == normal(name)]
        if len(pick) == 1 and match["best_of"] > 1:
            for team in ("team1_name", "team2_name"):
                if club(pick[0]["team_name"]) == club(match[team]):
                    row["picked_by"] = match[team]
        maps.append(row)
        try:
            boxes.append(decode_players(players.get(m["map_id"], []), match, src, ids, a + b))
        except (KeyError, ValueError, TypeError):
            boxes.append(None)
    validate_maps(match, maps)
    old = match.get("maps") or []
    check(not old or list(map(map_key, old)) == list(map(map_key, maps)), "Archived maps differ")
    updated = dict(match)
    if not old:
        updated.update(maps=maps, map_source=CREDIT)
    if any(boxes):
        prior = match.get("box_scores") or {}
        saved = prior.get("by_map", [])
        check(not prior or (prior.get("source") == CREDIT and prior.get("source_id") == src["match_id"]), "Different scoreboard source")
        for old_box, new_box in zip(saved, boxes):
            if old_box and new_box:
                for side in ("team1", "team2"):
                    old_by_name = {r["nickname"].lower(): r for r in old_box[side]}
                    for line in new_box[side]:
                        prior_row = old_by_name.get(line["nickname"].lower())
                        check(prior_row and all(line[k] == prior_row[k] for k in ("kills", "deaths")), "Changed player identity or score")
                        for k in ("assists", "adr"):
                            if line[k] is None:
                                line[k] = prior_row.get(k)
        checked = [row or (saved[i] if i < len(saved) else None) for i, row in enumerate(boxes)]
        updated["box_scores"] = dict(source=CREDIT, source_id=src["match_id"], by_map=checked)
        if all(checked):
            lineups = {s: [p["nickname"] for p in checked[0][s]] for s in ("team1", "team2")}
            same = all([p["nickname"] for p in r[s]] == lineups[s] for s in lineups for r in checked)
            for s in lineups:
                current = (match.get("lineups") or {}).get(s) or []
                names = {(p if isinstance(p, str) else p["nickname"]).lower() for p in current}
                check(not current or not same or names == {n.lower() for n in lineups[s]}, "Archived lineup differs")
            if same and not any((match.get("lineups") or {}).values()):
                updated.update(lineups=lineups, lineup_source=CREDIT)
    return updated


def integrate(history, tables):
    ix = defaultdict(list)
    for row in history["matches"]:
        if row.get("source") == "pandascore" and row.get("tier") in ("tier_1", "tier_2") and row.get("starts_at") and not row.get("forfeit"):
            ix[key(row)].append(row)
    groups = {}
    for table, field in [("maps", "match_id"), ("player_map_stats", "map_id"), ("map_vetoes", "match_id")]:
        groups[table] = defaultdict(list)
        for row in tables[table]:
            groups[table][row[field]].append(row)
    candidates = defaultdict(list)
    for src in tables["matches"]:
        if src["status"] != "completed" or key(src) not in ix:
            continue
        choices = [m for m in ix[key(src)] if abs((instant(m["starts_at"]) - instant(src["starts_at"])).total_seconds()) <= 21600]
        if len(choices) == 1:
            candidates[choices[0]["match_id"]].append((choices[0], src))
    counter = Counter()
    for mid, pair in candidates.items():
        try:
            check(len(pair) == 1, "Ambiguous match")
            match, src = pair[0]
            updated = enrich(match, src, groups["maps"][src["match_id"]], groups["player_map_stats"], groups["map_vetoes"][src["match_id"]])
            counter["updated" if match != updated else "retained"] += 1
            match.update(updated)
        except (ValueError, KeyError, TypeError) as err:
            counter["quarantined"] += 1
            print("Skipped", mid, str(err)[:80], file=sys.stderr)
    history["scope"].update(maps=sum(len(m.get("maps", [])) for m in history["matches"]),
                            lineup_rows=sum(len(v) for m in history["matches"] for v in m.get("lineups", {}).values()))
    return dict(counter)


class PublicOnly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def download(url, limit):
    # No credentials, cross-host redirects, inferred media URLs, retries or image downloads.
    opener = urllib.request.build_opener(PublicOnly())
    req = urllib.request.Request(url, headers={"User-Agent": "StrikeSignal/1.0 (scheduled open dataset check)"})
    with opener.open(req, timeout=12) as res:
        check(res.status == 200 and not res.headers.get_content_type().startswith("image/"), "Unexpected media")
        payload = res.read(limit + 1)
    check(0 < len(payload) <= limit, "Response size")
    return payload.decode("utf-8-sig")


class PortraitIndex(HTMLParser):
    def __init__(self):
        super().__init__()
        self.row = None
        self.field = ""
        self.entries = {}

    def handle_starttag(self, tag, attrs):
        if tag == "tr":
            self.row = {}
            self.field = ""
        if self.row is None:
            return
        attrs = dict(attrs)
        link = attrs.get("href") or ""
        if tag == "a" and re.fullmatch(r"/(players|teams)/[a-z0-9-]+/", link):
            self.field = link.split("/")[1]
            self.row[self.field] = ""
            if self.field == "players":
                self.row["source"] = link
        elif tag == "img" and re.fullmatch(r"/media/avatars/[a-z0-9-]+-96\.webp", attrs.get("src") or ""):
            self.row["avatar"] = attrs["src"]

    def handle_data(self, value):
        if self.row is not None and getattr(self, "field", "") in ("players", "teams"):
            self.row[self.field] += value

    def handle_endtag(self, tag):
        if tag == "a":
            self.field = ""
        if tag == "tr" and self.row is not None:
            self.field = ""
            item, self.row = self.row, None
            if not all(item.get(k) for k in ("avatar", "source", "players", "teams")):
                return
            slug = item["source"].split("/")[2]
            if item["avatar"] != "/media/avatars/" + slug + "-96.webp":
                return
            identity = club(item["teams"]) + "|" + item["players"].strip().lower()
            base = "https://www.cs2majors.com"
            entry = [base + item["avatar"], base + item["source"]]
            self.entries[identity] = entry if self.entries.get(identity, entry) == entry else None


def read_tables(folder, history):
    tables = {}
    for kind, mb in BOUNDS.items():
        if folder:
            data = (folder / f"cs2_{kind}_30d.csv").read_text(encoding="utf-8-sig")
        else:
            data = download(CITO + "cs2-" + kind.replace("_", "-") + "-sample-30d.csv", mb * 1024 * 1024)
        rows = list(csv.DictReader(io.StringIO(data, newline=""), strict=True))
        check(rows and all(r.get("match_id") and None not in r and None not in r.values() for r in rows), "Bad " + kind)
        tables[kind] = rows
        if kind == "matches" and not folder:
            needed = {key(m) for m in history["matches"] if m.get("source") == "pandascore" and
                      not (m.get("maps") and all((m.get("box_scores") or {}).get("by_map") or [None]))}
            if not any(key(r) in needed for r in rows):
                return None
    return tables


def save(path, data, compact=False):
    output = json.dumps(data, ensure_ascii=False, allow_nan=False, indent=None if compact else 2,
                        separators=(",", ":") if compact else None) + "\n"
    if not path.exists() or path.read_text(encoding="utf-8") != output:
        tmp = path.with_suffix(".staging")
        tmp.write_text(output, encoding="utf-8")
        tmp.replace(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--refresh", action="store_true", help="Fetch the open sample and the avatar directory")
    source.add_argument("--folder", type=Path, help="Local CSV sample for offline replay")
    parser.add_argument("--data", type=Path, default=DATA)
    args = parser.parse_args()
    history_path = args.data / "history.json"
    hist = json.loads(history_path.read_text())
    lines = []
    try:
        tables = read_tables(args.folder, hist)
        if tables is not None:
            counts = integrate(hist, tables)
            lines.append("Cito map reports " + str(counts))
            if counts.get("updated"):
                save(history_path, hist)
        else:
            lines.append("No additional eligible series in the public Cito window.")
    except (OSError, ValueError, TypeError, KeyError, csv.Error) as err:
        if not args.refresh:
            raise
        lines.append("::warning::Cito update unavailable (" + type(err).__name__ + "). Keeping verified reports.")
    if args.refresh:
        try:
            index = PortraitIndex()
            index.feed(download(DIRECTORY, 5 * 1024 * 1024))
            check(len(index.entries) >= 50, "Unrecognized directory")
            clubs = json.loads((args.data / "circuit.json").read_text())["teams"]
            targets = {club(c["name"]) + "|" + p["name"].lower() for c in clubs for p in c["players"] if p.get("name")}
            path = args.data / "portrait-index.json"
            refs = json.loads(path.read_text())
            new = {k: v for k, v in index.entries.items() if k in targets and v and k not in refs}
            if new:
                save(path, dict(sorted({**refs, **new}.items())))
            lines.append(f"{len(new)} new team and nickname matches in the photo directory.")
        except (OSError, ValueError, TypeError, KeyError) as err:
            lines.append("::warning::Photo directory unavailable (" + type(err).__name__ + "). Keeping existing URLs.")
    reports = [r for r in hist["matches"] if r.get("source") == "pandascore"]
    scored = [m for m in reports if m.get("maps")]
    boxes = [m for m in reports if m.get("box_scores")]
    lines.append(f"Series with round scores {len(scored)}/{len(reports)}, player reports {len(boxes)}/{len(reports)}.")
    print("\n".join(lines))
    if os.getenv("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as out:
            out.write("\n\n### Match detail coverage\n" + "\n\n".join(lines) + "\n")


if __name__ == "__main__":
    main()
