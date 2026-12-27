"""Materialize only structured evidence. Reuses pinned files on a rerun.
Requires gh read access to optimelv/cs2-predictor and its private modeling repo.
No direct requests to match sites. No changes to GitHub or production.
"""

import collections as c
import datetime as dt
import hashlib
import json
import subprocess as sp
from pathlib import Path

out = Path("models/audit")
out.mkdir(exist_ok=True, parents=True)


def get(route, raw=False):
    return sp.check_output(
        ["gh", "api", *(["-H", "Accept: application/vnd.github.raw+json"] if raw else []), route]
    )


repo = "repos/optimelv/cs2-predictor"


def save(name, v):
    (out / name).write_text(
        json.dumps(v, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n"
    )


def read(name):
    return json.loads((out / name).read_text())


def refs(name, since, until):
    if (out / name).is_file():
        return read(name)
    ids = []
    for page in range(1, 21):
        block = json.loads(
            get(
                repo
                + f"/commits?path=docs/data/predictions.json&since={since}T00:00:00Z&until={until}T23:59:59Z&per_page=100&page={page}"
            )
        )
        ids.extend([(i["commit"]["committer"]["date"], i["sha"]) for i in block])
        if len(block) < 100:
            break
    save(name, ids)
    return ids


def state(sha):
    path = f"{sha}.json"
    if not (out / path).exists():
        f = get(repo + f"/contents/docs/data/predictions.json?ref={sha}", True)
        d = json.loads(f)
        s = d["model_state"]
        ranks = {
            r["team_name"]: [
                r.get(k) for k in ("elo", "recent_win_rate_10", "matches", "vrs_points", "vrs_rank")
            ]
            for r in s["teams"]
        }
        save(
            path,
            dict(
                generated=d["generated_at_utc"],
                sha=sha,
                sha256=hashlib.sha256(f).hexdigest(),
                ids=s.get("applied_result_ids", []),
                teams=ranks,
            ),
        )
    return read(path)


def prepare():
    private = repo + "-private-data"
    pin = "f04bf284698c54962ac41abed2b6498434e9ff3f"
    for fn in [
        "portable-online-training.jsonl",
        "portable-training-seed.csv.gz",
        "prematch-feature-observations.jsonl",
        "liquipedia-observed-results.jsonl",
    ]:
        path = Path("models") / fn
        if not path.exists():
            ref = "d111eb5ff524a67e31897420b324f5bc45dd55d5" if fn.startswith("liquipedia") else pin
            path.write_bytes(get(private + f"/contents/{path}?ref={ref}", True))
    path = "repos/optimelv/cs2-predictor-private-data/contents/models/observed-hltv-results.jsonl?ref=f04bf284698c54962ac41abed2b6498434e9ff3f"
    h = json.loads(Path("docs/data/history.json").read_text())
    ids = {m["match_id"] for m in h["matches"] + h["quarantined_matches"]}
    ids.update(
        json.loads(r)["match_id"]
        for r in Path("models/portable-online-training.jsonl").read_text().splitlines()
    )
    if not (out / "results.json").exists():
        b = get(path, True)
        fields = {
            "status",
            "starts_at",
            "score1",
            "score2",
            "winner_name",
            "series_format",
            "team1_name",
            "team2_name",
            "match_id",
            "event_name",
            "maps",
            "forfeit",
            "map_scores",
            "round_scores",
            "result_type",
            "source_match_id",
        }
        res = [json.loads(r) for r in b.splitlines() if r]
        print("fields", c.Counter(k for r in res for k in r).most_common(28), flush=True)
        kept = {
            m["match_id"]: {k: v for k, v in m.items() if k in fields}
            for m in res
            if m["match_id"] in ids
        }
        save("results.json", dict(archive=path, sha256=hashlib.sha256(b).hexdigest(), rows=kept))

    state("ddfc2596dffd9a7945c6a8c8a560fdf4fe1e41b6")
    refs("refs.json", "2026-09-20", "2026-11-02")


if __name__ == "__main__":
    prepare()
    import bisect
    import time

    dates = sorted(read("refs.json"))
    ts = sorted(
        set(
            json.loads(r)["feature_observed_at_utc"]
            for r in Path("models/portable-online-training.jsonl").read_text().splitlines()
        )
    )
    states = {}
    for i, tm in enumerate(ts):
        pos = bisect.bisect_left(dates, [tm])
        assert pos > 0
        d, sha = dates[pos - 1]
        if not (out / f"{sha}.json").exists():
            time.sleep(0.35)
        st = state(sha)
        states[tm] = {
            "released_utc": d,
            "sha": sha,
            "count": len(st["ids"]),
            "generated": st["generated"],
        }
        if i % 20 == 0:
            print(i, tm, d, len(st["ids"]), flush=True)
    save("anchors.json", states)
    print("frozen times", len(states), "unique", len(set(i["sha"] for i in states.values())))
    if not (out / "training-anchors.json").exists():
        checkpoints = {}
        for w in range(39, 45):
            tm = dt.date.fromisocalendar(2026, w, 1).isoformat() + "T00:00:00Z"
            route = "repos/optimelv/cs2-predictor-private-data"
            key = "models/portable-online-training.jsonl"
            d = json.loads(get(route + f"/commits?path={key}&until={tm}&per_page=1"))
            if not d:
                checkpoints[tm] = {"ids": [], "sha": None}
                continue
            sha = d[0]["sha"]
            b = get(route + f"/contents/{key}?ref={sha}", True)
            candidates = {json.loads(r)["match_id"]: json.loads(r) for r in b.splitlines() if r}
            ref = {
                json.loads(r)["match_id"]: json.loads(r)
                for r in Path(key).read_text().splitlines()
                if r
            }
            keys = (
                "target_team1_win",
                "team1_name",
                "team2_name",
                "elo_diff",
                "recent_win_rate_10_diff",
                "vrs_points_diff",
                "vrs_rank_advantage",
                "feature_observed_at_utc",
            )
            same = [
                i
                for i in candidates
                if i in ref and all(candidates[i].get(k) == ref[i].get(k) for k in keys)
            ]
            print(w, d[0]["commit"]["committer"]["date"], len(candidates), len(same))
            checkpoints[tm] = {
                "sha": sha,
                "available_at": d[0]["commit"]["committer"]["date"],
                "sha256": hashlib.sha256(b).hexdigest(),
                "ids": sorted(same),
            }
        save("training-anchors.json", checkpoints)
