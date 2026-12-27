"""Cross-check paired scores with only the Python standard library."""

import collections
import csv
import json
import math
import sys
from pathlib import Path

w = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("models/audit/run1")
if not __debug__:
    raise RuntimeError("Run without -O")
s = json.loads((w / "summary.json").read_text())


def rows(f):
    with (w / f).open(newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


checks = 0
for file, ref in [
    ("online-paired.csv", s["online"]),
    ("published-paired.csv", s["independent"]),
    ("training-paired.csv", s["training"]["vs_current_training"]),
    ("training-later.csv", s["training"]["independent"]["vs_current_training"]),
    ("calibration-paired.csv", s["calibration"]),
]:
    r = rows(file)
    assert len(set(m["match_id"] for m in r)) == len(r)
    for key, v in ref.items():
        assert len(r) == v["rows"]
        y = [int(x["target"]) for x in r]
        p = [float(x[key]) for x in r]
        g = collections.defaultdict(list)
        for t, a in zip(y, p):
            g[min(9, int(a * 10))].append(a - t)
        b = sum((t - a) ** 2 for t, a in zip(y, p)) / len(r)
        log_loss = -sum(math.log(a if t else 1 - a) for t, a in zip(y, p)) / len(r)
        n = sum((a >= 0.5) == bool(t) for t, a in zip(y, p))
        e = sum(abs(sum(z)) for z in g.values()) / len(r)
        for k, a in [("accuracy", n / len(r)), ("log_loss", log_loss), ("brier", b), ("ece", e)]:
            assert abs(a - v["metrics"][k]) <= 0.00000051, (key, k, a, v["metrics"][k])
        checks += 4
        if key in ["as_is", "combined", "omit17", "rebuild_clean"]:
            print(file, key, n, len(r))
for a, b in [
    ("online-paired.csv", "training-paired.csv"),
    ("published-paired.csv", "training-later.csv"),
    ("online-paired.csv", "calibration-paired.csv"),
]:
    for m, n in zip(rows(a), rows(b), strict=True):
        assert all(
            m[k] == n[k]
            for k in (
                "match_id",
                "snapshot_commit",
                "feature_observed_at_utc",
                "target",
                "as_is",
                "combined",
            )
        )
r = rows("cases.csv")
assert len(r) == len(set(x["match_id"] for x in r)) == 189
print(
    "checks",
    checks,
    "sources",
    len(set(x["evidence_url"] for x in r)),
    "counts",
    collections.Counter(x["bo1_evidence"] for x in r),
)
print("eligible for review", s["review_supported"])
assert [len(rows(f)) for f in ("online-paired.csv", "published-paired.csv")] == [473, 71]
assert all(x["evidence_url"].startswith("https://") for x in r)
assert all(x["class_name"] == "forfeit_flag" for x in r if x["scope"] == "held_17")
assert checks == 96
print("base", s["base"])
print("coverage", len(rows("published-paired.csv")) / 143, len(rows("online-paired.csv")) / 523)
