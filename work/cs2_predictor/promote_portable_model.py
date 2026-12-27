from __future__ import annotations

import argparse
import csv
import gzip
import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

try:
    from sklearn.ensemble import GradientBoostingClassifier
except ImportError:  # The lightweight seed builder does not require scikit-learn.
    GradientBoostingClassifier = None

from .build_model_dataset import safe_float, safe_int
from .result_eligibility import eligible_result, excluded_history_ids, known_best_of
from infra.oracle.worker.event_policy import product_tier
from .validation import accuracy_at_threshold, brier_score, log_loss, make_purged_time_folds, reliability_bins


CORE_FEATURES = [
    "elo_diff",
    "vrs_rank_advantage",
    "vrs_points_diff",
    "recent_win_rate_10_diff",
]
CALIBRATION_FEATURES = ["baseline_logit"]
SEGMENT_CALIBRATION_FEATURES = ["baseline_logit", "is_tier2", "is_bo1", "is_bo5"]
CONTEXT_FEATURES = [
    *CORE_FEATURES,
    "best_of",
    "phase_order",
    "is_lan",
    "is_playoff",
    "is_elimination_match",
]
SEED_FIELDS = [
    "match_id",
    "match_date",
    "match_timestamp",
    "event_name",
    "team1_name",
    "team2_name",
    "target_team1_win",
    "model_tier",
    "integrity_risk",
    "elo_prob_team1",
    *CONTEXT_FEATURES,
]
ELIGIBLE_TIERS = {"T1", "T1_5", "T2"}
ELIGIBLE_RISKS = {"low", "medium"}
DEFAULT_REGISTRY_PATH = Path("docs/data/model-registry.json")
DEFAULT_SEED_PATH = Path("models/portable-training-seed.csv.gz")
DEFAULT_ONLINE_PATH = Path("models/portable-online-training.jsonl")
DEFAULT_PREMATCH_PATH = Path("models/prematch-feature-observations.jsonl")
DEFAULT_PREDICTIONS_PATH = Path("docs/data/predictions.json")
DEFAULT_HISTORY_PATH = Path("docs/data/history.json")
MINIMUM_SLICE_ROWS = 40
PREMATCH_MIN_LEAD_SECONDS = 15 * 60


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def sigmoid(value: float) -> float:
    return 1.0 / (1.0 + math.exp(-max(-35.0, min(35.0, value))))


def fit_stable_logistic(x_train: np.ndarray, y_train: np.ndarray, *, l2: float, epochs: int = 1800) -> np.ndarray:
    x_train = np.nan_to_num(x_train, nan=0.0, posinf=8.0, neginf=-8.0)
    x_aug = np.c_[np.ones(x_train.shape[0]), x_train]
    weights = np.zeros(x_aug.shape[1], dtype=float)
    for _ in range(epochs):
        logits = np.clip(np.sum(x_aug * weights, axis=1), -35.0, 35.0)
        probabilities = 1.0 / (1.0 + np.exp(-logits))
        gradient = np.mean(x_aug * (probabilities - y_train)[:, None], axis=0)
        gradient[1:] += l2 * weights[1:]
        gradient = np.nan_to_num(gradient, nan=0.0, posinf=5.0, neginf=-5.0)
        norm = float(np.linalg.norm(gradient))
        if norm > 5.0:
            gradient *= 5.0 / norm
        weights = np.clip(weights - 0.02 * gradient, -20.0, 20.0)
    return weights


def predict_stable_logistic(weights: np.ndarray, x: np.ndarray) -> np.ndarray:
    x = np.nan_to_num(x, nan=0.0, posinf=8.0, neginf=-8.0)
    logits = np.clip(np.sum(np.c_[np.ones(x.shape[0]), x] * weights, axis=1), -35.0, 35.0)
    return 1.0 / (1.0 + np.exp(-logits))


def bounded(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def baseline_probability(row: dict[str, Any]) -> float:
    elo_probability = bounded(safe_float(row.get("elo_prob_team1"), 0.5), 1e-6, 1.0 - 1e-6)
    elo_logit = math.log(elo_probability / (1.0 - elo_probability))
    return bounded(
        sigmoid(
            elo_logit
            + 0.009 * bounded(safe_float(row.get("vrs_rank_advantage")), -40, 40)
            + 0.00035 * bounded(safe_float(row.get("vrs_points_diff")), -650, 650)
            + 0.3 * bounded(safe_float(row.get("recent_win_rate_10_diff")), -0.5, 0.5)
        ),
        0.08,
        0.92,
    )


def row_is_eligible(row: dict[str, Any]) -> bool:
    return row.get("model_tier") in ELIGIBLE_TIERS and row.get("integrity_risk") in ELIGIBLE_RISKS


def prepare_seed(source_path: Path, seed_path: Path) -> int:
    with source_path.open("r", encoding="utf-8", newline="") as handle:
        rows = [row for row in csv.DictReader(handle) if row_is_eligible(row)]
    rows.sort(key=lambda row: (safe_int(row.get("match_timestamp"), 0) or 0, str(row.get("match_id") or "")))
    seed_path.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(seed_path, "wt", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=SEED_FIELDS, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)
    return len(rows)


def load_seed(path: Path) -> list[dict[str, Any]]:
    with gzip.open(path, "rt", encoding="utf-8", newline="") as handle:
        return [dict(row) for row in csv.DictReader(handle)]


def load_online_rows(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            rows.append(json.loads(line))
    return rows


def write_online_rows(path: Path, rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    body = "".join(json.dumps(row, sort_keys=True) + "\n" for row in rows)
    path.write_text(body, encoding="utf-8")


def repair_online_timestamps(rows: list[dict[str, Any]], history_path: Path) -> int:
    """Only derive a missing display date from an existing timestamp.

    A history date is not a source time. Never synthesize noon timestamps
    from dates, even when an older history artifact offers a matching ID.
    """
    repaired = 0
    for row in rows:
        timestamp = safe_int(row.get("match_timestamp"), 0) or 0
        if timestamp <= 0 or row.get("match_date"):
            continue
        try:
            row["match_date"] = datetime.fromtimestamp(timestamp, tz=timezone.utc).date().isoformat()
        except (ValueError, OverflowError, OSError):
            continue
        repaired += 1
    return repaired


def chronological_training_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Exclude unresolved legacy rows from chronological validation folds."""
    return [row for row in rows if (safe_int(row.get("match_timestamp"), 0) or 0) > 0 and row.get("match_date")]


def verified_online_row(row: dict[str, Any]) -> bool:
    """Online features must have been observed before this match began."""
    if str(row.get("match_id", "")).lower().startswith("liquipedia:") or row.get("feature_source") != "prematch_snapshot_v1":
        return False
    try:
        observed = datetime.fromisoformat(str(row["feature_observed_at_utc"]).replace("Z", "+00:00"))
        started = datetime.fromtimestamp(int(row["match_timestamp"]), tz=timezone.utc)
    except (KeyError, TypeError, ValueError, OverflowError, OSError):
        return False
    return observed.tzinfo is not None and (started - observed).total_seconds() >= PREMATCH_MIN_LEAD_SECONDS


def repair_online_integrity_risk(rows: list[dict[str, Any]]) -> int:
    repaired = 0
    for row in rows:
        expected = "medium" if row.get("model_tier") == "T2" else "low"
        if row.get("model_tier") in ELIGIBLE_TIERS and row.get("integrity_risk") != expected:
            row["integrity_risk"] = expected
            repaired += 1
    return repaired


def phase_features(item: dict[str, Any]) -> tuple[int, int, int]:
    stage = str(item.get("stage_name") or item.get("round_name") or "").casefold()
    is_playoff = int(any(token in stage for token in ("playoff", "round of", "quarter", "semi", "final")))
    is_elimination = int(any(token in stage for token in ("lower", "elimination", "decider", "final")))
    phase_order = (
        100 if "grand final" in stage
        else 95 if "final" in stage
        else 85 if "semi" in stage
        else 75 if "quarter" in stage
        else 65 if "round of 16" in stage
        else 55 if "round of 32" in stage
        else 50 if "playoff" in stage
        else 25 if "swiss" in stage
        else 20 if "group" in stage
        else 1
    )
    return phase_order, is_playoff, is_elimination


def live_product_tier(item: dict[str, Any]) -> str | None:
    tier = product_tier(str(item.get("event_name") or item.get("name") or ""), str(item.get("product_tier") or item.get("tier") or ""))
    return {"tier_1": "T1", "tier_2": "T2"}.get(tier)


def append_live_training_rows(
    live_path: Path | None,
    predictions_path: Path,
    existing_rows: list[dict[str, Any]],
    history_path: Path = DEFAULT_HISTORY_PATH,
    prematch_path: Path = DEFAULT_PREMATCH_PATH,
    result_archive_path: Path | None = None,
) -> int:
    if not live_path or not live_path.exists() or not predictions_path.exists():
        return 0
    live = json.loads(live_path.read_text(encoding="utf-8"))
    product = json.loads(predictions_path.read_text(encoding="utf-8"))
    state_rows = product.get("model_state", {}).get("teams", [])
    state = {str(row.get("team_name") or row.get("team_key") or "").casefold(): dict(row) for row in state_rows}
    excluded = excluded_history_ids(history_path)
    already_applied = set(product.get("model_state", {}).get("applied_result_ids") or [])
    existing_ids = {str(row.get("match_id")) for row in existing_rows}
    prematch = {str(row.get("match_id")): row for row in load_online_rows(prematch_path) if row.get("match_id")}

    try:
        observed = datetime.fromisoformat(str(live["fetched_at_utc"]).replace("Z", "+00:00"))
        state_generated = datetime.fromisoformat(str(product["generated_at_utc"]).replace("Z", "+00:00"))
        if observed.tzinfo is None or state_generated.tzinfo is None:
            raise ValueError("snapshot or model state has no timezone")
        feature_observed = max(observed, state_generated)
    except (KeyError, ValueError, TypeError):
        return 0

    def team_state(name: str) -> dict[str, Any]:
        key = name.casefold()
        if key not in state:
            state[key] = {"team_name": name, "elo": 1500.0, "vrs_rank": None, "vrs_points": 0, "recent_win_rate_10": 0.5}
        return state[key]

    def feature_row(item: dict[str, Any], match_id: str, started: datetime) -> dict[str, Any]:
        team1_name = str(item.get("team1_name") or "")
        team2_name = str(item.get("team2_name") or "")
        tier = live_product_tier(item)
        team1 = team_state(team1_name)
        team2 = team_state(team2_name)
        elo1 = safe_float(team1.get("elo"), 1500.0)
        elo2 = safe_float(team2.get("elo"), 1500.0)
        elo_diff = elo1 - elo2
        elo_probability = 1.0 / (1.0 + 10.0 ** (-elo_diff / 400.0))
        rank1 = safe_int(team1.get("vrs_rank"), None)
        rank2 = safe_int(team2.get("vrs_rank"), None)
        phase_order, is_playoff, is_elimination = phase_features(item)
        return {
            "match_id": match_id,
            "match_date": started.date().isoformat(),
            "match_timestamp": int(started.timestamp()),
            "event_name": item.get("event_name") or "HLTV live result",
            "team1_name": team1_name,
            "team2_name": team2_name,
            "model_tier": tier,
            "integrity_risk": "medium" if tier == "T2" else "low",
            "elo_diff": elo_diff,
            "elo_prob_team1": elo_probability,
            "vrs_rank_advantage": bounded(rank2 - rank1, -40, 40) if rank1 and rank2 else 0,
            "vrs_points_diff": bounded(safe_float(team1.get("vrs_points")) - safe_float(team2.get("vrs_points")), -650, 650),
            "recent_win_rate_10_diff": bounded(safe_float(team1.get("recent_win_rate_10"), 0.5) - safe_float(team2.get("recent_win_rate_10"), 0.5), -0.5, 0.5),
            "best_of": known_best_of(item),
            "phase_order": phase_order,
            "is_lan": int(str(item.get("event_type") or "").casefold() == "lan"),
            "is_playoff": is_playoff,
            "is_elimination_match": is_elimination,
            "feature_source": "prematch_snapshot_v1",
            "feature_observed_at_utc": feature_observed.astimezone(timezone.utc).isoformat().replace("+00:00", "Z"),
        }

    matches = sorted(live.get("matches") or [], key=lambda item: str(item.get("starts_at") or ""))
    captured = 0
    for item in matches:
        match_id = str(item.get("match_id") or item.get("id") or "")
        provider = live.get("source") == "pandascore"
        if provider:
            if (item.get("source") != "pandascore" or type(item.get("pandascore_match_id")) is not int
                    or item.get("source_match_id") != f"pandascore:{item['pandascore_match_id']}"
                    or match_id != item["source_match_id"] and not match_id.startswith("hltv:")):
                continue
        if ((not provider and not match_id.startswith("hltv:")) or match_id in excluded or match_id in prematch or match_id in already_applied
                or str(item.get("status") or "").casefold() != "upcoming"
                or not item.get("team1_name") or not item.get("team2_name") or live_product_tier(item) is None):
            continue
        try:
            started = datetime.fromisoformat(str(item["starts_at"]).replace("Z", "+00:00"))
            if provider:
                activation = datetime.fromisoformat(live["model_eligible_since_utc"].replace("Z", "+00:00"))
                if activation.tzinfo is None or activation > observed or started < activation:
                    continue
        except (KeyError, ValueError, TypeError):
            continue
        if started.tzinfo is None or (started - feature_observed).total_seconds() < PREMATCH_MIN_LEAD_SECONDS:
            continue
        prematch[match_id] = feature_row(item, match_id, started)
        if provider:
            prematch[match_id]["source_match_id"] = item["source_match_id"]
        captured += 1
    if captured:
        write_online_rows(prematch_path, sorted(prematch.values(), key=lambda row: (row["match_timestamp"], row["match_id"])))

    finished = {str(item.get("match_id") or item.get("id") or ""): item for item in matches if str(item.get("status") or "").casefold() in {"finished", "completed", "final", "ended"}}
    if result_archive_path:
        active_ids = {item.get("match_id") for item in matches}
        for item in load_online_rows(result_archive_path):
            if item.get("status") == "finished" and item.get("match_id") not in active_ids:
                finished.setdefault(str(item.get("match_id") or ""), item)
    appended = 0
    for item in sorted(finished.values(), key=lambda row: str(row.get("starts_at") or "")):
        match_id = str(item.get("match_id") or item.get("id") or "")
        saved = prematch.get(match_id)
        score1 = safe_int(item.get("score1"), None)
        score2 = safe_int(item.get("score2"), None)
        if not saved or not eligible_result(item, match_id, score1, score2, str(item.get("team1_name") or ""),
                                             str(item.get("team2_name") or ""), excluded, known_best_of(saved)):
            continue
        if saved.get("source_match_id") and (saved["source_match_id"] != item.get("source_match_id")
                or item.get("forfeit") or item.get("winner_name") != item.get("team1_name" if (score1 or 0) > (score2 or 0) else "team2_name")):
            continue
        if (match_id in existing_ids or str(item.get("status") or "").casefold() not in {"finished", "completed", "final", "ended"}
                or score1 is None or score2 is None or score1 == score2
                or saved["team1_name"].casefold() != str(item.get("team1_name") or "").casefold()
                or saved["team2_name"].casefold() != str(item.get("team2_name") or "").casefold()):
            continue
        try:
            started = datetime.fromisoformat(str(item["starts_at"]).replace("Z", "+00:00"))
        except (KeyError, ValueError, TypeError):
            continue
        row = {**saved, "match_date": started.date().isoformat(), "match_timestamp": int(started.timestamp()), "target_team1_win": int(score1 > score2)}
        if not verified_online_row(row):
            continue
        existing_rows.append(row)
        existing_ids.add(match_id)
        appended += 1
    return appended


def matrix(rows: list[dict[str, Any]], features: list[str]) -> tuple[np.ndarray, np.ndarray]:
    def value(row: dict[str, Any], feature: str) -> float:
        if feature == "baseline_logit":
            probability = bounded(baseline_probability(row), 1e-6, 1.0 - 1e-6)
            return math.log(probability / (1.0 - probability))
        if feature == "is_tier2":
            return float(str(row.get("model_tier") or "").upper() == "T2")
        if feature == "is_bo1":
            return float(safe_int(row.get("best_of"), 3) == 1)
        if feature == "is_bo5":
            return float(safe_int(row.get("best_of"), 3) == 5)
        return safe_float(row.get(feature))

    x = np.array([[value(row, feature) for feature in features] for row in rows], dtype=float)
    y = np.array([safe_int(row.get("target_team1_win"), 0) or 0 for row in rows], dtype=float)
    return x, y


def calibration_error(y_true: list[int], probabilities: list[float]) -> float:
    rows = reliability_bins(y_true, probabilities, bins=10)
    total = sum(count for _, _, count in rows) or 1
    return sum(abs(predicted - empirical) * count for predicted, empirical, count in rows) / total


def summarize(y_true: list[int], probabilities: list[float]) -> dict[str, float]:
    return {
        "accuracy": round(accuracy_at_threshold(y_true, probabilities), 6),
        "log_loss": round(log_loss(y_true, probabilities), 6),
        "brier": round(brier_score(y_true, probabilities), 6),
        "ece": round(calibration_error(y_true, probabilities), 6),
    }


def evaluation_slices(rows: list[dict[str, Any]], y_true: list[int], probabilities: list[float]) -> list[dict[str, Any]]:
    definitions = [
        ("tier", "tier_1", "Tier 1", lambda row: str(row.get("model_tier")) in {"T1", "T1_5"}),
        ("tier", "tier_2", "Tier 2", lambda row: str(row.get("model_tier")) == "T2"),
        ("series_format", "bo1", "BO1", lambda row: safe_int(row.get("best_of"), 3) == 1),
        ("series_format", "bo3", "BO3", lambda row: safe_int(row.get("best_of"), 3) == 3),
        ("series_format", "bo5", "BO5", lambda row: safe_int(row.get("best_of"), 3) == 5),
    ]
    result = []
    for dimension, key, label, predicate in definitions:
        indices = [index for index, row in enumerate(rows) if predicate(row)]
        slice_y = [y_true[index] for index in indices]
        slice_probabilities = [probabilities[index] for index in indices]
        result.append({
            "dimension": dimension,
            "key": key,
            "label": label,
            "rows": len(indices),
            "eligible": len(indices) >= MINIMUM_SLICE_ROWS,
            "metrics": summarize(slice_y, slice_probabilities) if indices else None,
        })
    return result


def slice_gate(candidate: dict[str, Any], comparison: dict[str, Any]) -> dict[str, Any]:
    comparison_rows = {row["key"]: row for row in comparison.get("slices") or []}
    checks = []
    for candidate_slice in candidate.get("slices") or []:
        benchmark = comparison_rows.get(candidate_slice["key"])
        if not candidate_slice.get("eligible") or not benchmark or not benchmark.get("eligible"):
            checks.append({"key": candidate_slice["key"], "rows": candidate_slice["rows"], "eligible": False, "passed": None})
            continue
        metrics = candidate_slice["metrics"]
        previous = benchmark["metrics"]
        passed = (
            metrics["log_loss"] <= previous["log_loss"] + 0.025
            and metrics["brier"] <= previous["brier"] + 0.015
            and metrics["accuracy"] >= previous["accuracy"] - 0.03
            and metrics["ece"] <= previous["ece"] + 0.03
        )
        checks.append({"key": candidate_slice["key"], "rows": candidate_slice["rows"], "eligible": True, "passed": passed})
    eligible = [check for check in checks if check["eligible"]]
    return {"passed": bool(eligible) and all(check["passed"] for check in eligible), "checks": checks}


def candidate_configs() -> list[dict[str, Any]]:
    configs = []
    for features in (CALIBRATION_FEATURES, SEGMENT_CALIBRATION_FEATURES, CORE_FEATURES, CONTEXT_FEATURES):
        for l2 in (0.005, 0.015, 0.04):
            for blend_weight in (0.5, 0.75, 1.0):
                configs.append({"family": "logistic", "features": features, "l2": l2, "blend_weight": blend_weight})
    if GradientBoostingClassifier is not None:
        for features in (SEGMENT_CALIBRATION_FEATURES, CORE_FEATURES, CONTEXT_FEATURES):
            for n_estimators, max_depth, learning_rate in ((40, 1, 0.04), (60, 2, 0.035), (90, 2, 0.025)):
                for blend_weight in (0.5, 0.75, 1.0):
                    configs.append({
                        "family": "gradient_boosting",
                        "features": features,
                        "n_estimators": n_estimators,
                        "max_depth": max_depth,
                        "learning_rate": learning_rate,
                        "min_samples_leaf": 24,
                        "blend_weight": blend_weight,
                    })
    return configs


def evaluate_config(rows: list[dict[str, Any]], folds, config: dict[str, Any]) -> dict[str, Any]:
    y_all: list[int] = []
    probabilities: list[float] = []
    evaluated_rows: list[dict[str, Any]] = []
    for fold in folds:
        train_rows = [rows[index] for index in fold.train_indices]
        test_rows = [rows[index] for index in fold.test_indices]
        x_train, y_train = matrix(train_rows, config["features"])
        x_test, y_test = matrix(test_rows, config["features"])
        if config["family"] == "gradient_boosting":
            model = GradientBoostingClassifier(
                n_estimators=int(config["n_estimators"]),
                learning_rate=float(config["learning_rate"]),
                max_depth=int(config["max_depth"]),
                min_samples_leaf=int(config["min_samples_leaf"]),
                subsample=0.9,
                random_state=42,
            )
            model.fit(x_train, y_train)
            model_probabilities = model.predict_proba(x_test)[:, 1]
        else:
            mean = x_train.mean(axis=0)
            std = x_train.std(axis=0)
            std[std < 1e-8] = 1.0
            x_train_scaled = np.clip((x_train - mean) / std, -8.0, 8.0)
            x_test_scaled = np.clip((x_test - mean) / std, -8.0, 8.0)
            weights = fit_stable_logistic(x_train_scaled, y_train, l2=float(config["l2"]), epochs=1600)
            model_probabilities = predict_stable_logistic(weights, x_test_scaled)
        baseline = np.array([baseline_probability(row) for row in test_rows])
        blended = float(config["blend_weight"]) * model_probabilities + (1.0 - float(config["blend_weight"])) * baseline
        y_all.extend(int(value) for value in y_test.tolist())
        probabilities.extend(float(bounded(value, 0.08, 0.92)) for value in blended.tolist())
        evaluated_rows.extend(test_rows)
    return {**config, "rows": len(y_all), "folds": len(folds), "metrics": summarize(y_all, probabilities), "slices": evaluation_slices(evaluated_rows, y_all, probabilities), "_evaluated_rows": evaluated_rows, "_y_true": y_all, "_probabilities": probabilities}


def evaluate_baseline(rows: list[dict[str, Any]], folds) -> dict[str, Any]:
    test_rows = [rows[index] for fold in folds for index in fold.test_indices]
    y_true = [safe_int(row.get("target_team1_win"), 0) or 0 for row in test_rows]
    probabilities = [baseline_probability(row) for row in test_rows]
    return {"kind": "heuristic", "rows": len(rows), "test_rows": len(test_rows), "folds": len(folds), "metrics": summarize(y_true, probabilities), "slices": evaluation_slices(test_rows, y_true, probabilities), "_evaluated_rows": test_rows, "_y_true": y_true, "_probabilities": probabilities}


def public_evaluation(evaluation: dict[str, Any]) -> dict[str, Any]:
    return {key: value for key, value in evaluation.items() if not key.startswith("_")}


def apply_tier2_shrink(evaluation: dict[str, Any], shrink: float | None) -> dict[str, Any]:
    if shrink is None:
        return evaluation
    rows = evaluation.get("_evaluated_rows") or []
    y_true = evaluation.get("_y_true") or []
    raw = evaluation.get("_probabilities") or []
    probabilities = [
        0.5 + shrink * (probability - 0.5) if str(row.get("model_tier")) == "T2" else probability
        for row, probability in zip(rows, raw)
    ]
    return {
        **evaluation,
        "metrics": summarize(y_true, probabilities),
        "slices": evaluation_slices(rows, y_true, probabilities),
        "_probabilities": probabilities,
    }


def segment_calibration_decision(raw_evaluation: dict[str, Any], current: dict[str, Any] | None) -> dict[str, Any]:
    current_shrink = safe_float((current or {}).get("tier_2_shrink"), 1.0)
    benchmark = apply_tier2_shrink(raw_evaluation, current_shrink)
    candidates = [apply_tier2_shrink(raw_evaluation, shrink) | {"_shrink": shrink} for shrink in (0.3, 0.35, 0.4, 0.45, 0.5, 0.6, 0.75)]

    def tier2_metrics(evaluation: dict[str, Any]) -> dict[str, float]:
        return next(row["metrics"] for row in evaluation["slices"] if row["key"] == "tier_2")

    candidate = min(candidates, key=lambda item: (
        tier2_metrics(item)["log_loss"] + tier2_metrics(item)["brier"] + 0.25 * tier2_metrics(item)["ece"],
        item["_shrink"],
    ))
    before = tier2_metrics(benchmark)
    after = tier2_metrics(candidate)
    overall_before = benchmark["metrics"]
    overall_after = candidate["metrics"]
    tier2_rows = next(row["rows"] for row in candidate["slices"] if row["key"] == "tier_2")
    passed = (
        tier2_rows >= MINIMUM_SLICE_ROWS
        and after["log_loss"] <= before["log_loss"] - 0.005
        and after["brier"] <= before["brier"] - 0.002
        and after["accuracy"] >= before["accuracy"] - 0.005
        and after["ece"] <= before["ece"] + 0.005
        and overall_after["log_loss"] <= overall_before["log_loss"]
        and overall_after["brier"] <= overall_before["brier"] + 0.001
        and overall_after["accuracy"] >= overall_before["accuracy"] - 0.005
        and overall_after["ece"] <= overall_before["ece"] + 0.005
    )
    selected = candidate if passed else benchmark
    selected_shrink = candidate["_shrink"] if passed else current_shrink if current else None
    return {
        "evaluation": selected,
        "calibration": {"version": "tier2-shrink-v1", "tier_2_shrink": selected_shrink} if selected_shrink is not None else None,
        "audit": {
            "passed": passed,
            "active": selected_shrink is not None,
            "rows": tier2_rows,
            "candidate_shrink": candidate["_shrink"],
            "selected_shrink": selected_shrink,
            "before": before,
            "after": after,
            "overall_before": overall_before,
            "overall_after": overall_after,
        },
    }


def fit_artifact(rows: list[dict[str, Any]], config: dict[str, Any], metrics: dict[str, Any]) -> dict[str, Any]:
    x, y = matrix(rows, config["features"])
    common = {
        "version": f"portable-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}",
        "features": list(config["features"]),
        "blend_weight": float(config["blend_weight"]),
        "metrics": metrics,
        "training_rows": len(rows),
        "trained_through": max(str(row.get("match_date") or "") for row in rows),
        "tier_policy": "T1 + T1.5 + verified T2; low/medium integrity risk",
    }
    if config["family"] == "gradient_boosting":
        model = GradientBoostingClassifier(
            n_estimators=int(config["n_estimators"]),
            learning_rate=float(config["learning_rate"]),
            max_depth=int(config["max_depth"]),
            min_samples_leaf=int(config["min_samples_leaf"]),
            subsample=0.9,
            random_state=42,
        )
        model.fit(x, y)
        prior = np.asarray(model.init_.class_prior_, dtype=float)
        initial_log_odds = math.log(max(prior[1], 1e-8) / max(prior[0], 1e-8))
        trees = []
        for estimator in model.estimators_[:, 0]:
            tree = estimator.tree_
            trees.append({
                "children_left": [int(value) for value in tree.children_left],
                "children_right": [int(value) for value in tree.children_right],
                "feature": [int(value) for value in tree.feature],
                "threshold": [round(float(value), 8) for value in tree.threshold],
                "value": [round(float(value), 8) for value in tree.value[:, 0, 0]],
            })
        return {
            **common,
            "kind": "portable_gbdt_blend",
            "learning_rate": float(config["learning_rate"]),
            "initial_log_odds": round(initial_log_odds, 8),
            "trees": trees,
            "n_estimators": int(config["n_estimators"]),
            "max_depth": int(config["max_depth"]),
            "min_samples_leaf": int(config["min_samples_leaf"]),
        }
    mean = x.mean(axis=0)
    std = x.std(axis=0)
    std[std < 1e-8] = 1.0
    weights = fit_stable_logistic(np.clip((x - mean) / std, -8.0, 8.0), y, l2=float(config["l2"]), epochs=1800)
    return {
        **common,
        "kind": "portable_logistic_blend",
        "mean": [round(float(value), 8) for value in mean],
        "std": [round(float(value), 8) for value in std],
        "weights": [round(float(value), 8) for value in weights],
        "l2": float(config["l2"]),
    }


def promotion_passes(candidate: dict[str, Any], comparison: dict[str, Any]) -> bool:
    challenger = candidate["metrics"]
    champion = comparison["metrics"]
    return (
        candidate["rows"] >= 350
        and candidate["folds"] >= 3
        and challenger["log_loss"] <= champion["log_loss"] - 0.002
        and challenger["brier"] <= champion["brier"] + 0.001
        and challenger["accuracy"] >= champion["accuracy"] - 0.005
        and challenger["ece"] <= champion["ece"] + 0.015
        and slice_gate(candidate, comparison)["passed"]
    )


def run(args) -> dict[str, Any]:
    if args.prepare_seed:
        rows = prepare_seed(Path(args.source_csv), Path(args.training_seed))
        return {"prepared_seed": str(args.training_seed), "rows": rows}

    seed_rows = load_seed(Path(args.training_seed))
    online_rows = load_online_rows(Path(args.online_rows))
    repaired = repair_online_timestamps(online_rows, Path(args.history))
    repaired_risk = repair_online_integrity_risk(online_rows)
    appended = append_live_training_rows(Path(args.live_feed) if args.live_feed else None, Path(args.predictions), online_rows, Path(args.history), Path(args.prematch_rows), Path(args.result_archive))
    if appended or repaired or repaired_risk:
        write_online_rows(Path(args.online_rows), online_rows)
    excluded = excluded_history_ids(Path(args.history))
    verified_rows = [row for row in online_rows if row.get("match_id") not in excluded and verified_online_row(row)]
    chronological_rows = chronological_training_rows([*seed_rows, *verified_rows])
    skipped_unanchored_rows = len(seed_rows) + len(verified_rows) - len(chronological_rows)
    skipped_unverified_online_rows = len(online_rows) - len(verified_rows)
    rows = sorted(chronological_rows, key=lambda row: (safe_int(row.get("match_timestamp"), 0) or 0, str(row.get("match_id") or "")))
    timestamps = [datetime.fromtimestamp(safe_int(row.get("match_timestamp"), 0) or 0, tz=timezone.utc) for row in rows]
    folds = make_purged_time_folds(timestamps, n_splits=5, purge_days=7, min_train_size=220)
    baseline = evaluate_baseline(rows, folds)
    candidates = [evaluate_config(rows, folds, config) for config in candidate_configs()]
    challenger = min(candidates, key=lambda row: (row["metrics"]["log_loss"], row["metrics"]["brier"], -row["metrics"]["accuracy"]))

    registry_path = Path(args.registry)
    registry = json.loads(registry_path.read_text(encoding="utf-8")) if registry_path.exists() else {"history": []}
    previous = registry.get("champion")
    raw_comparison = baseline
    if previous and previous.get("kind") in {"portable_logistic_blend", "portable_gbdt_blend"}:
        previous_config = {
            "family": "gradient_boosting" if previous["kind"] == "portable_gbdt_blend" else "logistic",
            "features": previous["features"],
            "blend_weight": previous["blend_weight"],
        }
        if previous_config["family"] == "gradient_boosting":
            previous_config.update({key: previous[key] for key in ("n_estimators", "max_depth", "learning_rate", "min_samples_leaf")})
        else:
            previous_config["l2"] = previous["l2"]
        raw_comparison = evaluate_config(rows, folds, previous_config)
    segment = segment_calibration_decision(raw_comparison, (previous or {}).get("segment_calibration"))
    comparison = segment["evaluation"]
    selected_shrink = (segment.get("calibration") or {}).get("tier_2_shrink")
    calibrated_challenger = apply_tier2_shrink(challenger, selected_shrink)
    promoted = promotion_passes(calibrated_challenger, comparison)
    challenger_slice_gate = slice_gate(calibrated_challenger, comparison)
    if previous is None and not promotion_passes(calibrated_challenger, comparison):
        promoted = False
    champion = fit_artifact(rows, challenger, calibrated_challenger["metrics"]) if promoted else previous
    if champion is None:
        champion = {**public_evaluation(baseline), "version": "bounded-elo-vrs-v1", "trained_through": max(str(row.get("match_date") or "") for row in rows)}
    if segment.get("calibration"):
        champion = {**champion, "segment_calibration": segment["calibration"]}

    registry.update({
        "contract_version": "1.0",
        "generated_at_utc": utc_now(),
        "champion": champion,
        "challenger": {**public_evaluation(calibrated_challenger), "promotion_passed": promoted},
        "baseline": public_evaluation(baseline),
        "promotion_gates": {
            "minimum_test_rows": 350,
            "minimum_folds": 3,
            "minimum_log_loss_improvement": 0.002,
            "maximum_brier_regression": 0.001,
            "maximum_accuracy_regression": 0.005,
            "maximum_ece_regression": 0.015,
            "minimum_slice_rows": MINIMUM_SLICE_ROWS,
            "maximum_slice_log_loss_regression": 0.025,
            "maximum_slice_brier_regression": 0.015,
            "maximum_slice_accuracy_regression": 0.03,
            "maximum_slice_ece_regression": 0.03,
        },
        "monitoring": {
            "window": "purged_chronological_cv",
            "minimum_slice_rows": MINIMUM_SLICE_ROWS,
            "champion_metrics": comparison.get("metrics") or {},
            "champion_test_rows": comparison.get("test_rows", comparison.get("rows", 0)),
            "champion_slices": comparison.get("slices") or [],
            "challenger_slices": challenger.get("slices") or [],
            "baseline_slices": baseline.get("slices") or [],
            "challenger_slice_gate": challenger_slice_gate,
            "segment_calibration": segment["audit"],
        },
        "training": {"seed_rows": len(seed_rows), "online_rows": len(verified_rows), "new_rows": appended, "repaired_timestamps": repaired, "repaired_integrity_risk": repaired_risk, "skipped_unanchored_rows": skipped_unanchored_rows, "skipped_unverified_online_rows": skipped_unverified_online_rows},
    })
    if promoted:
        registry.setdefault("history", []).append({"promoted_at_utc": registry["generated_at_utc"], "champion": champion})
        registry["history"] = registry["history"][-12:]
    registry_path.parent.mkdir(parents=True, exist_ok=True)
    registry_path.write_text(json.dumps(registry, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return {
        "registry": str(registry_path),
        "promoted": promoted,
        "champion": champion.get("version"),
        "challenger_metrics": calibrated_challenger["metrics"],
        "baseline_metrics": baseline["metrics"],
        "rows": len(rows),
        "folds": len(folds),
        "new_online_rows": appended,
        "skipped_unanchored_rows": skipped_unanchored_rows,
        "skipped_unverified_online_rows": skipped_unverified_online_rows,
        "repaired_online_timestamps": repaired,
        "repaired_online_integrity_risk": repaired_risk,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Train and safely promote the portable production probability model.")
    parser.add_argument("--prepare-seed", action="store_true")
    parser.add_argument("--source-csv", default="work/data/model/training_matches.csv")
    parser.add_argument("--training-seed", default=str(DEFAULT_SEED_PATH))
    parser.add_argument("--online-rows", default=str(DEFAULT_ONLINE_PATH))
    parser.add_argument("--prematch-rows", default=str(DEFAULT_PREMATCH_PATH))
    parser.add_argument("--result-archive", default="models/observed-hltv-results.jsonl")
    parser.add_argument("--registry", default=str(DEFAULT_REGISTRY_PATH))
    parser.add_argument("--predictions", default=str(DEFAULT_PREDICTIONS_PATH))
    parser.add_argument("--history", default=str(DEFAULT_HISTORY_PATH))
    parser.add_argument("--live-feed", default=None)
    args = parser.parse_args()
    print(json.dumps(run(args), indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
