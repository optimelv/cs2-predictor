"""Offline, paired evaluation against the pinned d00d38d production tree."""

import csv
import gzip
import hashlib
import json
import platform
import re
import subprocess as sp
import sys
import unicodedata
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import sklearn
from evidence import BOARDS, FORFEITS, NOTES

sys.path.insert(0, str(Path.cwd()))
from work.cs2_predictor import promote_portable_model as model
from work.cs2_predictor.export_site_predictions import (
    normalize_team_name,
    projection_probability,
)
from work.cs2_predictor.result_eligibility import excluded_history_ids

BASE = "d00d38d30daeac69eb5ae3dee1751f8b111eca24"
START = "ddfc2596dffd9a7945c6a8c8a560fdf4fe1e41b6"
if not __debug__:
    raise RuntimeError("Run without -O so the integrity checks execute.")
D = Path("models/audit")
pins = Path(__file__).with_name("pinned-inputs.json")
expected = json.loads(pins.read_text())
for source, digest in expected["inputs"].items():
    assert hashlib.sha256(Path(source).read_bytes()).hexdigest() == digest, source
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else D / "output"
assert OUT.resolve().is_relative_to(D.resolve()) and OUT.resolve() != D.resolve()
OUT.mkdir(parents=True, exist_ok=True)

assert not sp.check_output(["git", "diff", "--name-only", BASE, "--", "work", "docs/data", "infra"])


def read(p):
    return json.loads(Path(p).read_bytes())


def lines(p):
    return [json.loads(line) for line in Path(p).read_text().splitlines() if line.strip()]


def write(n, d):
    (OUT / n).write_text(
        json.dumps(d, ensure_ascii=False, indent=2, sort_keys=True, allow_nan=False) + "\n"
    )


def table(n, rows):
    with (OUT / n).open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)


def stamp(s):
    return int(datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp())


def tag(s):
    return re.sub("[^a-z0-9]", "", unicodedata.normalize("NFKD", s).casefold())


def pair(m):
    return tuple(sorted(tag(m[k]) for k in ("team1_name", "team2_name")))


def top(m):
    return max(m["score1"], m["score2"])


def number(m):
    return int(m["match_id"].split(":")[-1])


def day(r):
    return (r.get("starts_at") or r["match_date"])[:10]


def short(i):
    return "hltv:" + str(i)


def origin(n):
    return short(n if len(n) == 7 else "239" + n)


def known(m):
    return (m["team1_name"] if m["score1"] > m["score2"] else m["team2_name"]).casefold() == m[
        "winner_name"
    ].casefold()


def mr12(m):
    a, b = sorted([m["score1"], m["score2"]])
    return (b == 13 and 0 <= a <= 11) or (b >= 16 and (b - 13) % 3 == 0 and 2 <= b - a <= 4)


def eq(x, y):
    return abs(float(x) - float(y)) < 1e-8


h = read("docs/data/history.json")
pred = read("docs/data/predictions.json")
reg = read("docs/data/model-registry.json")
state = pred["model_state"]
champ = state["portable_model"]
assert champ["kind"] == "heuristic" and champ["segment_calibration"]["tier_2_shrink"] == 0.5
ap = state["applied_result_ids"]
seed = list(csv.DictReader(gzip.open("models/portable-training-seed.csv.gz", "rt")))
online = lines("models/portable-online-training.jsonl")
prematch = lines("models/prematch-feature-observations.jsonl")
t = {r["match_id"]: r for r in online}
pr = {r["match_id"]: r for r in prematch}
cards = read(D / "results.json")["rows"]
anchors = read(D / "anchors.json")
train_asof = read(D / "training-anchors.json")
start = read(D / (START + ".json"))
idx = {r["match_id"]: r for r in h["matches"] + h["quarantined_matches"]}
assert not start["ids"] and len(set(ap)) == len(ap) == 799 and set(ap) <= set(idx)
assert len(idx) == len(h["matches"]) + len(h["quarantined_matches"])
assert len(t) == len(online) == 512 and len(pr) == len(prematch) == 523 and set(t) <= set(pr)
assert len(set(short(r["match_id"]) for r in seed)) == len(seed) == 757
assert not set(short(r["match_id"]) for r in seed) & (set(t) | set(ap))
assert len(anchors) == 82 and len(set(x["sha"] for x in anchors.values())) == 77
seed_ids = {short(r["match_id"]) for r in seed}
held = {r["match_id"] for r in h["quarantined_matches"] if r["match_id"] in ap}
legacy = {
    m["match_id"] for m in h["matches"] if (top(m) == 1 and m.get("best_of") == 3) or top(m) > 4
}
ff = {origin(i): url for ids, url in FORFEITS for i in ids.split()}
bo = {}
for lo, count, date, event, url in BOARDS:
    ids = [short(k) for k in range(lo, lo + count)]
    group = [idx[i] for i in ids]
    assert len({pair(r) for r in group}) == count
    assert all(
        r["event_name"] == event and day(cards[r["match_id"]]) == date and mr12(r) and known(r)
        for r in group
    )
    tally = Counter(n for m in group for n in pair(m))
    assert set(tally.values()) == ({5} if count == 30 else {1})
    if count == 30:
        # Two disjoint six-team groups. Only use this board if all 30 schedules
        # independently confirm the series format before the event.
        assert all(pr[i]["best_of"] == 1 for i in ids)
        for n in tally:
            pool = {k for r in group if n in pair(r) for k in pair(r)}
            assert len(pool) == 6 and sum(set(pair(r)) <= pool for r in group) == 15
    for r in group:
        if r["maps"]:
            assert len(r["maps"]) == 1 and all(
                r["maps"][0][k] == r[k] for k in ("score1", "score2")
            )
        bo[r["match_id"]] = url
assert sum(len(ids.split()) for ids, url in FORFEITS) == len(ff)
assert len(held) == 17 and len(legacy) == 172 and not held & legacy
assert len(bo) == 79 and len(ff) == 110 and not bo.keys() & ff.keys()
assert (set(bo) | set(ff)) == (held | legacy)
assert set(ff) == {i for i in legacy | held if top(idx[i]) == 1}
assert len(held & set(t)) == 8 and len(set(ff) & set(ap)) == 49
assert len(set(ff) & seed_ids) == 3 and len(set(bo) & seed_ids) == 0
assert all(m["match_id"] not in ap for r in idx.values() for m in r.get("alternate_sources", []))
alt = {s["match_id"]: r["match_id"] for r in idx.values() for s in r.get("alternate_sources", [])}
assert not alt.keys() & (set(t) | seed_ids)
# A conservative rematch screen across public and retained Liquipedia evidence.
by_pair = defaultdict(dict)
for m in [*idx.values(), *lines("models/liquipedia-observed-results.jsonl")]:
    i = m.get("match_id") or m["observation_id"]
    by_pair[pair(m)][i] = cards.get(i, m)
records = []
for i in sorted(legacy | held):
    m = idx[i]
    c = cards[i]
    assert all(
        m[k].casefold() == c[k].casefold()
        for k in ("team1_name", "team2_name", "event_name", "winner_name")
    )
    assert known(m) and (m["score1"], m["score2"]) == (c["score1"], c["score2"])
    assert c["status"] == "finished" and m["best_of"] == 3 and c["series_format"] == "bo3"
    if i in t:
        assert t[i]["target_team1_win"] == int(m["score1"] > m["score2"])
    others = [
        k
        for k, r in by_pair[pair(m)].items()
        if k != i and abs(stamp(day(r) + "T00:00:00Z") - stamp(day(c) + "T00:00:00Z")) <= 86400
    ]
    assert all(day(by_pair[pair(m)][j]) != day(c) for j in others)
    if others:
        assert number(m) in (2397742, 2397746, 2396523)
    kind = "bo1_round_score" if i in bo else "forfeit_flag"
    if number(m) == 2399183:
        kind = "partial_forfeit"
    if number(m) in (2398461, 2398494):
        kind = "conflicting_status"
    records.append(
        dict(
            match_id=i,
            scope="held_17" if i in held else "legacy_172",
            event_name=m["event_name"],
            archive_date=m["match_date"],
            result_card_utc=c["starts_at"],
            team1=m["team1_name"],
            team2=m["team2_name"],
            score1=m["score1"],
            score2=m["score2"],
            winner=m["winner_name"],
            archived_best_of=m["best_of"],
            class_name=kind,
            independent_map_score=bool(i in bo and m["maps"]),
            bo1_evidence=(
                "prematch_and_map"
                if i in pr and m["maps"]
                else "prematch"
                if i in pr
                else "map"
                if m["maps"]
                else "stage_and_round_score"
            )
            if i in bo
            else "",
            prematch_bo=pr.get(i, {}).get("best_of"),
            applied_elo=i in ap,
            online=i in t,
            seed=i in seed_ids,
            adjacent_utc_ids=" ".join(sorted(others)),
            evidence_url=ff.get(i) or bo[i],
            note=NOTES.get(number(m), ""),
        )
    )
table("cases.csv", records)

# Reproduce the actual order each update became available, not the dates
# printed on legacy result rows. Input VRS, team spellings and feature times
# stay fixed. Only team form, Elo and resulting team-state presence can vary.

name = normalize_team_name


def initial(st):
    return {name(k): list(v[:3]) for k, v in st["teams"].items()}


def step(state, m, single=False):
    u, v = [name(m[f"team{n}_name"]) for n in (1, 2)]
    x, y = [state.setdefault(k, [1500.0, 0.5, 0]) for k in (u, v)]
    win = int(m["score1"] > m["score2"])
    margin = 1 if single else abs(m["score1"] - m["score2"])
    delta = 22 * min(1.35, 1 + 0.12 * margin) * (win - 1 / (1 + 10 ** ((y[0] - x[0]) / 400)))
    for r, sign, w in [(x, 1, win), (y, -1, 1 - win)]:
        r[0] = round(r[0] + sign * delta, 2)
        r[1] = round(r[1] + (2.0 / 11) * (w - r[1]), 4)
        r[2] += 1


def replay(st, lookup, ids, skip=(), singles=()):
    x = initial(st)
    for k in ids:
        if k not in skip:
            step(x, lookup[k], k in singles)
    return x


keys = ("as_is", "omit17", "no_admin", "bo1_only", "combined", "keep_disputed")
disputed = {short(k) for k in (2398461, 2398494)}
policies = {
    "as_is": (set(), set()),
    "omit17": (held, set()),
    "no_admin": (set(ff), set()),
    "bo1_only": (set(), set(bo)),
    "combined": (set(ff), set(bo)),
    "keep_disputed": (set(ff) - disputed, set(bo)),
}
assert tuple(policies) == keys


def frozen(s):
    return {
        "teams": {
            r["team_name"]: [
                r["elo"],
                r["recent_win_rate_10"],
                r["matches"],
                r["vrs_points"],
                r["vrs_rank"],
            ]
            for r in s["teams"]
        },
        "ids": s["applied_result_ids"],
    }


prefixes = {}


def scenarios(st):
    ids = st["ids"]
    k = len(ids)
    assert ids == ap[:k]
    if k not in prefixes:
        prefixes[k] = {
            variant: replay(start, idx, ids, skip, singles)
            for variant, (skip, singles) in policies.items()
        }
    assert prefixes[k]["as_is"] == initial(st), f"Reconstruction diverged at {k}"
    return prefixes[k]


end = scenarios(frozen(state))
deltas = {}
for key, x in end.items():
    changes = []
    for club, old in end["as_is"].items():
        new = x.get(club, [1500, 0.5, 0])
        if old == new:
            continue
        changes.append(
            dict(
                team=club,
                before=old[0],
                after=new[0],
                delta=round(new[0] - old[0], 2),
                removed_results=old[2] - new[2],
                missing_after=club not in x,
            )
        )
    deltas[key] = sorted(changes, key=lambda r: (-abs(r["delta"]), r["team"]))
write("elo-deltas.json", deltas)


def tier(row):
    return "tier_2" if row["model_tier"] == "T2" else "tier_1"


def features(r, st, x):
    # Mirror append_live_training_rows casefold keys, which differ from
    # projection_team for a small number of historical tags.
    by_name = {k.casefold(): k for k in st["teams"]}
    names = [r[k] for k in ("team1_name", "team2_name")]
    a, b = [
        x.get(name(by_name.get(k.casefold(), k)), [1500, 0.5, 0])
        if k.casefold() in by_name
        else [1500, 0.5, 0]
        for k in names
    ]
    u, v = [st["teams"].get(by_name.get(k.casefold()), [1500, 0.5, 0, 0, None]) for k in names]
    dif = a[0] - b[0]
    pts = max(-650, min(650, (u[3] or 0) - (v[3] or 0)))
    ranks = max(-40, min(40, v[4] - u[4])) if u[4] and v[4] else 0
    assert eq(pts, r["vrs_points_diff"]) and eq(ranks, r["vrs_rank_advantage"])
    return dict(
        r,
        elo_diff=dif,
        elo_prob_team1=1 / (1 + 10 ** (-dif / 400)),
        recent_win_rate_10_diff=max(-0.5, min(0.5, a[1] - b[1])),
    )


def live_state(st, x):
    return dict(
        portable_model=champ,
        teams=[
            dict(
                team_name=k,
                team_key=name(k),
                elo=x[name(k)][0],
                recent_win_rate_10=x[name(k)][1],
                matches=x[name(k)][2],
                vrs_points=v[3],
                vrs_rank=v[4],
            )
            for k, v in st["teams"].items()
            if name(k) in x
        ],
    )


def score(r, st):
    return projection_probability(
        r["team1_name"],
        r["team2_name"],
        st,
        context=r
        if "product_tier" in r
        else dict(product_tier=tier(r), series_format="bo" + str(r["best_of"])),
    )


def pack(i, tm, ref, r, p, truth):
    return dict(
        match_id=i,
        feature_observed_at_utc=tm,
        snapshot_commit=ref,
        event=r["event_name"],
        tier=r.get("product_tier") or tier(r),
        team1_name=r["team1_name"],
        team2_name=r["team2_name"],
        target=int(truth),
        **p,
    )


rows = {k: {} for k in keys}
predictions = []
evaluated_ids = set()
dropped = defaultdict(list)
excluded = excluded_history_ids()
for tm, rec in sorted(anchors.items()):
    st = read(D / (rec["sha"] + ".json"))
    variants = scenarios(st)
    assert st["sha"] == rec["sha"] and st["generated"] <= rec["released_utc"] <= tm
    assert all(cards[k]["starts_at"] < tm for k in st["ids"])
    states = {k: live_state(st, x) for k, x in variants.items()}
    for i, r in sorted(t.items()):
        if r["feature_observed_at_utc"] != tm:
            continue
        card = cards[i]
        prior = pr[i]
        assert i not in st["ids"] and model.verified_online_row(r)
        assert all(r[k] == prior[k] for k in prior if k not in ("match_timestamp", "match_date"))
        assert stamp(tm) + 900 <= min(r["match_timestamp"], prior["match_timestamp"])
        assert r["match_timestamp"] == stamp(card["starts_at"])
        assert all(card[k].casefold() == r[k].casefold() for k in ("team1_name", "team2_name"))
        assert r["target_team1_win"] == int(card["score1"] > card["score2"]) and known(card)
        for key, x in variants.items():
            rows[key][i] = features(r, st, x)
        assert all(
            eq(rows["as_is"][i][k], r[k])
            for k in ("elo_prob_team1", "elo_diff", "recent_win_rate_10_diff")
        )
        if top(card) == 1 and r["best_of"] == 3:
            dropped["administrative_or_unverified_1_0"].append(i)
            continue
        if r["match_timestamp"] <= prior["match_timestamp"]:
            dropped["finish_before_scheduled_start"].append(i)
            continue
        assert (r["best_of"] == 1 and i in bo) or top(card) == (r["best_of"] + 1) // 2
        p = {k: score(r, v) for k, v in states.items()}
        predictions.append(pack(i, tm, rec["sha"], r, p, r["target_team1_win"]))
        evaluated_ids.add(i)
assert set(t) - evaluated_ids == set().union(*dropped.values()) and not evaluated_ids & excluded
assert len(rows["as_is"]) == len(t) and len(predictions) == len(evaluated_ids) == 473
assert (
    len(dropped["administrative_or_unverified_1_0"]) == 34
    and len(dropped["finish_before_scheduled_start"]) == 5
)
assert len({(pair(t[i]), t[i]["event_name"], day(cards[i])) for i in t}) == 512
table("online-paired.csv", predictions)


# Further validation on actually published forecasts, including later Tier 1.
def local_states():
    logs = (
        sp.check_output(
            [
                "git",
                "log",
                "--max-count=100",
                "--format=%H %ct",
                BASE,
                "--",
                "docs/data/predictions.json",
            ]
        )
        .decode()
        .splitlines()[::-1]
    )
    for r in logs:
        ref, comm = r.split()
        p = json.loads(sp.check_output(["git", "show", ref + ":docs/data/predictions.json"]))
        yield ref, int(comm), p


published = []
pub_skipped = []
seen = set()
public_inputs = {}
pub = {i: r for i, r in idx.items() if r.get("forecast")}
for ref, comm, p in local_states():
    for r in p["upcoming_predictions"]:
        i = r["match_id"]
        if i not in pub:
            continue
        m = pub[i]
        f = m["forecast"]
        if comm != stamp(f["recorded_at"]):
            continue
        assert i not in seen
        seen.add(i)
        assert r["status"] == "upcoming" and r["model_version"] == f["model"] == champ["version"]
        assert r["prob_team1"] == f["prob_team1"] and r["starts_at"] == f["starts_at"]
        assert all(r[k] == m[k] == f[k] for k in ("team1_name", "team2_name"))
        assert (
            p["model_state"]["portable_model"].get("segment_calibration")
            == champ["segment_calibration"]
        )
        assert (
            i not in p["model_state"]["applied_result_ids"] and stamp(p["generated_at_utc"]) <= comm
        )
        assert known(m) and top(m) == (m["best_of"] + 1) // 2
        st = frozen(p["model_state"])
        variants = scenarios(st)
        probabilities = {k: round(score(r, live_state(st, x)), 4) for k, x in variants.items()}
        assert probabilities["as_is"] == r["prob_team1"] == round(score(r, p["model_state"]), 4)
        if i in t:
            pub_skipped.append((i, "overlap_with_earlier_cohort"))
            continue
        assert i.startswith("pandascore:") and r["product_tier"] == "tier_1"
        if comm + 900 > min(stamp(m["starts_at"]), stamp(f["starts_at"])):
            pub_skipped.append((i, "short_lead"))
            continue
        assert not any(
            pair(m) == pair(t[n])
            and abs(stamp(m["starts_at"]) - t[n]["match_timestamp"]) < 48 * 3600
            for n in t
        )
        public_inputs[i] = (r, st)
        published.append(
            pack(i, f["recorded_at"], ref, r, probabilities, m["score1"] > m["score2"])
        )
assert max(r["feature_observed_at_utc"] for r in predictions) < min(
    r["feature_observed_at_utc"] for r in published
)
assert len(pub) == len(seen) == 85 and len(published) == 71 and len(pub_skipped) == 14
assert len({(pair(idx[m["match_id"]]), day(idx[m["match_id"]])) for m in published}) == len(
    published
)
table("published-paired.csv", published)
write(
    "excluded.json",
    dict(online=dropped, publication=pub_skipped, without_label=sorted(set(pr) - set(t))),
)


# Fixed incumbent and fixed production registry challenger. Do not select a
# hyperparameter or adjust the acceptance gates on the holdout.
def week_at(tm):
    d = datetime.fromtimestamp(stamp(tm), timezone.utc).date()
    return (d - timedelta(days=d.weekday())).isoformat() + "T00:00:00Z"


def metrics(items, k):
    y = [r["target"] for r in items]
    p = [r[k] for r in items]
    context = [
        {
            "model_tier": "T2" if r["tier"] == "tier_2" else "T1",
            "best_of": (pr.get(r["match_id"]) or idx[r["match_id"]])["best_of"],
        }
        for r in items
    ]
    return dict(
        rows=len(items),
        folds=len({week_at(r["feature_observed_at_utc"]) for r in items}),
        metrics=model.summarize(y, p),
        slices=model.evaluation_slices(context, y, p),
    )


def loss_contrib(rows, k):
    p = np.array([r[k] for r in rows], dtype=float)
    y = np.array([r["target"] for r in rows])
    return np.stack([-np.log(np.where(y, p, 1 - p)), (p - y) ** 2], axis=1)


def comparison(items, key, reference, block):
    # Paired event cluster bootstrap (same sampled clusters in both arms).
    # Report descriptively for the later 3-event cohort. Do not treat 3 as large.
    test = metrics(items, key)
    base = metrics(items, reference)
    d = loss_contrib(items, key) - loss_contrib(items, reference)
    clusters = defaultdict(list)
    for i, r in enumerate(items):
        clusters[r[block]].append(i)
    counts = np.array([len(ix) for ix in clusters.values()])
    sums = np.array([d[ix, :].sum(axis=0) for ix in clusters.values()])
    inds = np.random.default_rng(20261227).integers(len(clusters), size=(10000, len(clusters)))
    samples = sums[inds].sum(axis=1) / counts[inds].sum(axis=1)[:, None]
    lo, hi = np.quantile(samples, [0.025, 0.975], axis=0)
    # Sensitivity to one large event. Omit a block in both arms together.
    leave_out = (sums.sum(axis=0) - sums) / (counts.sum() - counts)[:, None]
    return dict(
        reference=reference,
        delta={k: round(v - base["metrics"][k], 7) for k, v in test["metrics"].items()},
        changed=sum(abs(r[key] - r[reference]) > 1e-10 for r in items),
        flips=sum((r[key] >= 0.5) != (r[reference] >= 0.5) for r in items),
        blocks=len(clusters),
        cluster_by=block,
        leave_one_event_out={
            k: dict(
                min=round(float(leave_out[:, j].min()), 7),
                max=round(float(leave_out[:, j].max()), 7),
                negative=int((leave_out[:, j] < 0).sum()),
            )
            for j, k in enumerate(["log_loss", "brier"])
        },
        intervals={
            k: [round(float(lo[j]), 7), round(float(hi[j]), 7)]
            for j, k in enumerate(["log_loss", "brier"])
        },
        gate=model.promotion_passes(test, base),
        slice_gate=model.slice_gate(test, base),
        improvement_supported=bool(
            len(clusters) >= 10 and hi[0] < 0 and hi[1] < 0 and model.promotion_passes(test, base)
        ),
    )


def summarize(items, options, reference):
    out = {}
    for k in options:
        result = metrics(items, k)
        if k != reference:
            result.update(comparison(items, k, reference, "event"))
        out[k] = result
    return out


def feature_version(key, i):
    # Restore VRS/context as saved. Only Elo and form, including their derived
    # probability, may change under replay.
    r = rows[key][i]
    assert all(
        r[k] == t[i][k]
        for k in r
        if k not in ("elo_diff", "elo_prob_team1", "recent_win_rate_10_diff")
    )
    return r


def sorted_rows(rs):
    return sorted(rs, key=lambda r: (int(r["match_timestamp"]), r["match_id"]))


def study_training():
    cfg = {
        k: v
        for k, v in reg["challenger"].items()
        if k
        in (
            "family",
            "features",
            "n_estimators",
            "max_depth",
            "min_samples_leaf",
            "learning_rate",
            "blend_weight",
        )
    }
    assert cfg["family"] == "gradient_boosting" and cfg["features"] == model.CORE_FEATURES
    # Only use a weekly dated label manifest. Strict additional seven-day purge
    # precedes the first feature time of the week, also for the first fold.
    variants = [
        ("registry_current", "as_is", "current"),
        ("rebuild_17", "omit17", "current"),
        ("only_exclusions", "as_is", "clean"),
        ("rebuild_clean", "combined", "clean"),
    ]
    forecasts = []
    fold_sizes = []
    # One later holdout. Freeze weights before November, also for the last event.
    # Use only the Oct 25 label commit for this arm, even if later files exist.
    holdout = "2026-11-02T00:00:00Z"
    for cutoff, snapshot in sorted(
        {**train_asof, holdout: train_asof["2026-10-26T00:00:00Z"]}.items()
    ):
        later = cutoff == holdout
        batch = (
            published
            if later
            else [r for r in predictions if week_at(r["feature_observed_at_utc"]) == cutoff]
        )
        if not batch:
            continue
        limit = stamp(cutoff) - 7 * 86400
        assert not snapshot["ids"] or snapshot["available_at"] < cutoff
        assert all(
            t[i]["match_timestamp"] <= stamp(snapshot["available_at"]) for i in snapshot["ids"]
        )
        candidates = {
            i
            for i in snapshot["ids"]
            if t[i]["match_timestamp"] < limit and model.verified_online_row(t[i])
        }
        assert not candidates & {r["match_id"] for r in batch}
        batch_pred = [
            {
                k: r[k]
                for k in (
                    "match_id",
                    "feature_observed_at_utc",
                    "snapshot_commit",
                    "event",
                    "tier",
                    "target",
                    "as_is",
                    "combined",
                )
            }
            for r in batch
        ]
        sizes = {}
        for instance, scenario, mode in variants:
            # Current PR33 gates remove eight online rows, already excluded when
            # benchmarking the baseline training alternative. Exclude training-only
            # weak labels too in the clean arm, without treating them as public rows.
            keep = candidates - excluded if mode == "current" else candidates & evaluated_ids
            seed_arm = (
                seed if mode == "current" else [s for s in seed if short(s["match_id"]) not in ff]
            )
            train = sorted_rows(seed_arm + [feature_version(scenario, i) for i in sorted(keep)])
            assert all(int(r["match_timestamp"]) < limit for r in train)
            assert len(model.chronological_training_rows(train)) == len(train)
            # Build only an in-memory object. Use the actual serialized-tree evaluator
            # including alias resolution, calibration, unseen teams and final clipping.
            artifact = model.fit_artifact(train, cfg, {})
            artifact["segment_calibration"] = champ["segment_calibration"]
            for j, item in enumerate(batch):
                assert stamp(item["feature_observed_at_utc"]) >= stamp(cutoff)
                mid = item["match_id"]
                if later:
                    source, st = public_inputs[mid]
                else:
                    source = t[mid]
                    st = read(D / (item["snapshot_commit"] + ".json"))
                local = prefixes[len(st["ids"])][scenario]
                view = live_state(st, local)
                reference = score(source, view)
                assert (round(reference, 4) if later else reference) == item[scenario]
                view["portable_model"] = artifact
                prob = score(source, view)
                batch_pred[j][instance] = round(prob, 4) if later else prob
            sizes[instance] = dict(total=len(train), seed=len(seed_arm), online=len(keep))
        fold_sizes.append(
            dict(
                week_start=cutoff,
                train_before=limit,
                label_commit=snapshot.get("sha"),
                training=sizes,
                n_test=len(batch),
                metrics={
                    k: model.summarize(
                        [r["target"] for r in batch_pred], [r[k] for r in batch_pred]
                    )
                    for k in batch_pred[0]
                    if k in ["as_is", "combined"] + [v[0] for v in variants]
                },
            )
        )
        if later:
            late = batch_pred
        else:
            forecasts.extend(batch_pred)
    assert (
        len(forecasts) == len(predictions) and len(fold_sizes) == 7 and len(late) == len(published)
    )
    assert set(r["match_id"] for r in late).isdisjoint(r["match_id"] for r in forecasts)
    table("training-later.csv", late)
    table("training-paired.csv", forecasts)
    return dict(
        fixed_challenger=cfg,
        folds=fold_sizes[:-1],
        independent=dict(
            details=fold_sizes[-1],
            vs_current_training=summarize(late, [v[0] for v in variants], "registry_current"),
            vs_served_formula={k: comparison(late, k, "as_is", "event") for k, _, _ in variants},
        ),
        vs_current_training=summarize(forecasts, [v[0] for v in variants], "registry_current"),
        vs_served_formula={k: comparison(forecasts, k, "as_is", "event") for k, _, _ in variants},
    )


def segment_variants():
    # Evaluate the production 0.5 Tier 2 shrink and the no-shrink diagnostic
    # with exactly the same state and other serving-time adjustments.
    result = []
    for r in predictions:
        item = {**r}
        rec = anchors[r["feature_observed_at_utc"]]
        st = read(D / (rec["sha"] + ".json"))
        for key in ("as_is", "combined"):
            view = live_state(st, prefixes[rec["count"]][key])
            view["portable_model"] = {**champ, "segment_calibration": {"tier_2_shrink": 1.0}}
            item["raw_" + key] = score(t[r["match_id"]], view)
        result.append(item)
    table("calibration-paired.csv", result)
    return summarize(result, ["as_is", "raw_as_is", "combined", "raw_combined"], "as_is")


summary = dict(
    base=BASE,
    champion=champ["version"],
    tier_2_shrink=champ["segment_calibration"]["tier_2_shrink"],
    audit_counts={
        scope: Counter(r["class_name"] for r in records if r["scope"] == scope)
        for scope in ("legacy_172", "held_17")
    },
    date_differences=sum(r["archive_date"] != r["result_card_utc"][:10] for r in records),
    verified_prefixes=len(prefixes),
    exact_replay=dict(
        applied=len(ap),
        teams=len(end["as_is"]),
        online_features=len(t),
        publication_checks=len(seen),
    ),
    intake=dict(
        total_observations=len(pr),
        with_label=len(t),
        online_comparable=len(predictions),
        test_coverage_labeled=len(predictions) / len(t),
        missing_label=len(pr) - len(t),
        online_dropped={k: len(v) for k, v in dropped.items()},
        seed_raw=len(seed),
        seed_clean=len(seed_ids - set(ff)),
        applied_admin=len(set(ff) & set(ap)),
        applied_rounds=len(set(bo) & set(ap)),
        online_before=len(t),
        online_current=len(set(t) - excluded),
        online_clean=len(evaluated_ids),
        online_held17=len(set(t) & held),
        online_legacy_ff=len(set(t) & legacy & set(ff)),
        online_legacy_bo1=len(set(t) & set(bo)),
        confirmed_legacy_maps=sum(r["independent_map_score"] for r in records),
        unscored_1_0_outside_scope=sorted(
            set(dropped["administrative_or_unverified_1_0"]) - set(ff)
        ),
        public_total=len(pub),
        panda_applied=sum(i.startswith("pandascore:") for i in ap),
        panda_with_forecast=len([i for i in pub if i.startswith("pandascore:")]),
        public_later_eligible=len(published),
    ),
    intervention={
        k: dict(
            updates_skipped=len(omit & set(ap)),
            round_scores_as_one=len(single & set(ap)),
            affected_clubs=len(deltas[k]),
            max_abs_elo=max((abs(r["delta"]) for r in deltas[k]), default=0),
        )
        for k, (omit, single) in policies.items()
    },
    online=summarize(predictions, keys, "as_is"),
    independent=summarize(published, keys, "as_is"),
    calibration=segment_variants(),
    training=study_training(),
)
# Both tests are paired. Never select a candidate purely on point estimates.
assert len(seen) == 85 and set(evaluated_ids).isdisjoint(public_inputs)
assert len(excluded & set(t)) == 8 and len(set(t) - excluded) == 504
summary["review_supported"] = [
    section + "/" + key
    for section, group in {
        "elo": summary["online"],
        "calibration": summary["calibration"],
        "intake": summary["training"]["vs_current_training"],
        "challenger": summary["training"]["vs_served_formula"],
    }.items()
    for key, v in group.items()
    if v.get("improvement_supported")
]
write("summary.json", summary)
files = (
    [Path("docs/data") / fn for fn in ("predictions.json", "history.json", "model-registry.json")]
    + [
        Path("models") / f
        for f in ("portable-online-training.jsonl", "portable-training-seed.csv.gz")
    ]
    + [
        Path("models") / fn
        for fn in ("prematch-feature-observations.jsonl", "liquipedia-observed-results.jsonl")
    ]
)
files += [
    D / f for f in ("anchors.json", "training-anchors.json", "results.json", START + ".json")
] + [D / (sha + ".json") for sha in sorted({s["sha"] for s in anchors.values()})]
write(
    "input-manifest.json",
    dict(
        base=BASE,
        python=platform.python_version(),
        numpy=np.__version__,
        sklearn=sklearn.__version__,
        inputs={str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in files},
    ),
)
for scope in ("online", "independent"):
    for variant, v in summary[scope].items():
        print(
            scope,
            variant,
            v["rows"],
            v["metrics"],
            v.get("gate"),
            v.get("intervals", {}).get("log_loss"),
        )
for variant, v in summary["training"]["vs_current_training"].items():
    print("training", variant, v["metrics"], v.get("gate"))
print("read-only offline evaluation complete")
