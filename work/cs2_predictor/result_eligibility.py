"""Result gates shared by online Elo and pre-match training intake."""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any


def excluded_history_ids(path: Path = Path("docs/data/history.json")) -> set[str]:
    """Secondary evidence and disputed series never become separate observations."""
    if not path.exists():
        return set()
    history = json.loads(path.read_text(encoding="utf-8"))
    held = history.get("quarantined_matches") or []
    excluded = {str(row["match_id"]) for row in held}
    for match in [*history.get("matches", []), *held]:
        excluded.update(str(row["match_id"]) for row in match.get("alternate_sources", []))
    return excluded


def known_best_of(item: dict[str, Any]) -> int | None:
    raw = item.get("best_of") or item.get("series_format") or item.get("matchFormat") or item.get("format")
    match = re.fullmatch(r"(?:bo)?([1357])", str(raw), re.I)
    return int(match[1]) if match else None


def eligible_result(item: dict[str, Any], match_id: str, score1: int | None, score2: int | None,
                    name1: str, name2: str, excluded: set[str], saved_best_of: int | None = None) -> bool:
    if (match_id in excluded or match_id.lower().startswith("liquipedia:")
            or str(item.get("source") or "").lower().startswith("liquipedia")
            or item.get("forfeit") or item.get("score_conflicts") or item.get("quarantined")):
        return False
    if not name1 or not name2 or name1.casefold() == name2.casefold():
        return False
    if any(type(s) is not int or s < 0 for s in (score1, score2)) or score1 == score2:
        return False
    # Some external feeds use digit strings. Reject bools/fractions before a
    # permissive integer conversion can turn a malformed score into a win.
    for field in ("score1", "score2", "team1_score", "team2_score", "team1Score", "team2Score"):
        if item.get(field) is not None and not re.fullmatch(r"[0-9]+", str(item[field])):
            return False
    winner = item.get("winner_name")
    if winner and str(winner).casefold() != (name1 if score1 > score2 else name2).casefold():
        return False
    length = known_best_of(item)
    if not length and any(item.get(k) is not None and item[k] != "" for k in ("best_of", "series_format", "matchFormat")):
        return False
    if item.get("best_of") is not None and item.get("series_format") and length != known_best_of({"series_format": item["series_format"]}):
        return False
    if length and saved_best_of and length != saved_best_of:
        return False
    length = length or saved_best_of
    # A reported 1:0 could be a map, walkover, or incomplete series.
    return max(score1, score2) == (length + 1) // 2 if length else max(score1, score2) in (2, 3)
