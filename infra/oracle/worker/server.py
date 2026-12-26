from __future__ import annotations

import asyncio
import argparse
import hmac
import json
import os
import re
import sqlite3
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from urllib.parse import urlparse

from aiohttp import ClientSession, ClientTimeout, web
from bs4 import BeautifulSoup
from event_policy import product_tier
import pandascore


FIXTURE_PROVIDER = os.environ.get("FIXTURE_PROVIDER", "hltv").lower()
if FIXTURE_PROVIDER not in {"hltv", "pandascore"}:
    raise ValueError("FIXTURE_PROVIDER must be hltv or pandascore")
FETCH_BACKEND = os.environ.get("FETCH_BACKEND", "scrapling-http").lower()
if FETCH_BACKEND not in {"flaresolverr", "scrapling", "scrapling-http"}:
    raise ValueError("FETCH_BACKEND must be flaresolverr, scrapling or scrapling-http")
HLTV_MATCHES_URL = os.environ.get("HLTV_MATCHES_URL", "https://www.hltv.org/matches")
HLTV_RESULTS_URL = os.environ.get("HLTV_RESULTS_URL", "https://www.hltv.org/results")
POLL_SECONDS = max(180, int(os.environ.get("POLL_SECONDS", "300")))
BLOCKED_RETRY_SECONDS = max(POLL_SECONDS, 1800)
REQUEST_TIMEOUT_SECONDS = int(os.environ.get("REQUEST_TIMEOUT_SECONDS", "90"))
MAX_DETAIL_MATCHES = max(0, min(8, int(os.environ.get("MAX_DETAIL_MATCHES", "6"))))
SNAPSHOT_PATH = Path(os.environ.get("SNAPSHOT_PATH", "/data/last-good-snapshot.json"))
ARCHIVE_PATH = Path(os.environ.get("ARCHIVE_PATH", "/data/observed-results.sqlite3"))
BACKFILL_FLOOR = os.environ.get("BACKFILL_FLOOR", "2024-12-28")
ARCHIVE_BACKFILL_ENABLED = os.environ.get("ARCHIVE_BACKFILL_ENABLED", "true").lower() in {"1", "true", "yes"}
BACKFILL_BATCH_PAGES = max(1, min(4, int(os.environ.get("BACKFILL_BATCH_PAGES", "2"))))
BACKFILL_INTERVAL_SECONDS = max(30, int(os.environ.get("BACKFILL_INTERVAL_SECONDS", "60")))
BACKFILL_PAGE_DELAY_SECONDS = max(15, int(os.environ.get("BACKFILL_PAGE_DELAY_SECONDS", "30")))
LIQUIPEDIA_ARCHIVE_PATH = Path(os.environ.get("LIQUIPEDIA_ARCHIVE_PATH", "/var/lib/strikesignal/liquipedia-observed-results.jsonl"))
LIQUIPEDIA_STATE_PATH = Path(os.environ.get("LIQUIPEDIA_STATE_PATH", "/var/lib/strikesignal/liquipedia-gap-state.json"))
LIQUIPEDIA_ASSETS_PATH = Path(os.environ.get("LIQUIPEDIA_ASSETS_PATH", "/var/lib/strikesignal/liquipedia-logo-candidates.json"))
SOURCE_LABEL = os.environ.get("SOURCE_LABEL", f"HLTV via {FETCH_BACKEND}")
PLAYER_CATALOG_URL = os.environ.get("PLAYER_CATALOG_URL", "https://cs2-predictor-ebon.vercel.app/data/players.json")
PLAYER_PROFILE_DELAY_SECONDS = max(8, int(os.environ.get("PLAYER_PROFILE_DELAY_SECONDS", "15")))
PLAYER_PROFILE_RETRY_SECONDS = max(3600, int(os.environ.get("PLAYER_PROFILE_RETRY_SECONDS", "21600")))
PLAYER_PROFILE_UNAVAILABLE_RETRY_SECONDS = max(86400, int(os.environ.get("PLAYER_PROFILE_UNAVAILABLE_RETRY_SECONDS", "604800")))
PLAYER_PROFILE_REFRESH_SECONDS = max(3600, int(os.environ.get("PLAYER_PROFILE_REFRESH_SECONDS", "86400")))
PLAYER_SEED_REFRESH_SECONDS = max(3600, int(os.environ.get("PLAYER_SEED_REFRESH_SECONDS", "86400")))

state: dict[str, Any] = {
    "snapshot": None,
    "last_error": None,
    "last_attempt_utc": None,
}
# ponytail: serialize browser sessions on the 1 GB VM; raise concurrency only on a larger free VM.
source_lock = asyncio.Lock()


class SourceAccessBlocked(RuntimeError):
    """Stop the collection attempt when the provider refuses access."""


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def slugify(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.casefold()).strip("-") or "unknown"



def text(node, selectors: tuple[str, ...]) -> str:
    for selector in selectors:
        found = node.select_one(selector)
        if found:
            value = found.get_text(" ", strip=True)
            if value:
                return value
    return ""


def starts_at(node) -> str | None:
    timed = node if node.get("data-unix") or node.get("data-zonedgrouping-entry-unix") else node.select_one("[data-unix], [data-zonedgrouping-entry-unix]")
    if not timed:
        return None
    try:
        raw = int(timed.get("data-unix") or timed.get("data-zonedgrouping-entry-unix") or "0")
        if raw > 10_000_000_000:
            raw //= 1000
        return datetime.fromtimestamp(raw, tz=timezone.utc).isoformat().replace("+00:00", "Z")
    except (TypeError, ValueError, OSError):
        return None


def clean_series_format(value: str) -> str:
    compact = re.sub(r"\s+", "", value.casefold())
    match = re.search(r"bo[1-9]", compact)
    return match.group(0) if match else "bo3"


def score_pair(value: str) -> tuple[int | None, int | None]:
    found = re.search(r"(\d+)\s*[-:]\s*(\d+)", value or "")
    return (int(found.group(1)), int(found.group(2))) if found else (None, None)


def stat_float(value: str) -> float | None:
    found = re.search(r"-?\d+(?:\.\d+)?", value or "")
    return float(found.group(0)) if found else None


def event_reference(node, fallback_name: str) -> tuple[str, str | None]:
    link = node.select_one('a[href*="/events/"]')
    href = link.get("href", "") if link else ""
    event_match = re.search(r"/events/(\d+)/", href)
    event_node = node if node.get("data-event-id") else node.select_one("[data-event-id]")
    data_event_id = str(event_node.get("data-event-id", "")).strip() if event_node else ""
    event_id = (
        f"hltv:{event_match.group(1)}"
        if event_match
        else f"hltv:{data_event_id}"
        if data_event_id.isdigit()
        else f"hltv:{slugify(fallback_name)}"
    )
    return event_id, f"https://www.hltv.org{href}" if href.startswith("/") else href or None


def player_portrait_url(value: Any) -> str | None:
    """Keep only a profile-image URL emitted by the HLTV image CDN."""
    url = str(value or "").strip()
    parsed = urlparse(url)
    if parsed.scheme != "https" or parsed.netloc != "img-cdn.hltv.org":
        return None
    if not parsed.path.startswith(("/playerbodyshot/", "/gallerypicture/")):
        return None
    return url


def player_profile_url(player_id: str, source_url: str = "") -> str:
    parsed = urlparse(source_url)
    if parsed.scheme == "https" and parsed.netloc == "www.hltv.org" and re.match(rf"^/player/{re.escape(player_id)}(?:/|$)", parsed.path):
        return source_url
    return f"https://www.hltv.org/player/{player_id}"


def player_profile_from_html(html: str, player_id: str, source_url: str) -> dict[str, Any]:
    soup = BeautifulSoup(html, "html.parser")
    identity = soup.select_one('link[rel="canonical"], meta[property="og:url"]')
    identity_url = str(identity.get("href") or identity.get("content") or "") if identity else ""
    if not re.search(rf"^https://www\.hltv\.org/player/{re.escape(player_id)}(?:/|$)", identity_url):
        raise ValueError("Returned page does not verify the requested player identity")
    nickname = text(soup, (".playerNickname", ".player-nickname", "h1 .nickname", "h1"))
    real_name = text(soup, (".playerRealname", ".player-realname"))
    country_image = soup.select_one(".player-country img, .playerCountry img")
    country = str(country_image.get("alt", "")).strip() if country_image else ""
    # A profile page also contains related-player thumbnails. Only its hero
    # image can be attached to the requested canonical profile.
    portrait = next((player_portrait_url(image.get("src") or image.get("data-src")) for image in soup.select(".player-image img, .playerImage img, .player-img img") if player_portrait_url(image.get("src") or image.get("data-src"))), None)
    stats: dict[str, float] = {}
    labels: dict[str, str] = {}
    for row in soup.select(".playerSummaryStatBox, .summaryStat, .stats-row"):
        label = text(row, (".summaryStatBreakdownDataLabel", ".statsDetail", ".label", ".stat-label"))
        value = text(row, (".summaryStatBreakdownDataValue", ".statsVal", ".value", ".stat-value"))
        number = stat_float(value)
        if not label or number is None:
            continue
        key = slugify(label).replace("-", "_")
        stats[key] = number
        labels[key] = label
    profile: dict[str, Any] = {
        "verified": True,
        "player_id": f"hltv:{player_id}",
        "hltv_player_id": player_id,
        "source_url": player_profile_url(player_id, source_url),
    }
    if nickname:
        profile["nickname"] = nickname
    if real_name:
        profile["real_name"] = real_name
    if country:
        profile["country"] = country
    if portrait:
        profile["portrait_url"] = portrait
    if stats:
        profile["stats"] = stats
        profile["stat_labels"] = labels
    if nickname:
        # Match the profile's own named image, not a related-player thumbnail.
        own_images = [image for image in soup.select("img[alt]")
                      if re.search(rf"(?<!\w){re.escape(nickname)}(?!\w)", str(image.get("alt", "")), re.I)
                      and player_portrait_url(image.get("src") or image.get("data-src"))]
        hero_images = [image for image in own_images
                       if str(image.get("alt", "")).casefold() == f"Image of Counter-Strike player {nickname}".casefold()]
        own_images = hero_images or own_images
        own_image_paths = {urlparse(player_portrait_url(image.get("src") or image.get("data-src"))).path for image in own_images}
        if len(own_image_paths) == 1:
            profile["portrait_url"] = player_portrait_url(own_images[0].get("src") or own_images[0].get("data-src"))
        content = soup.get_text(" ", strip=True)
        summary = re.search(rf"{re.escape(nickname)}\s+statistics\s*\(\s*Past\s+3\s+months\s*[•·]\s*(\d+)\s+maps?\s*\)(.{{0,1000}}?)(?:Complete statistics|Upcoming & recent matches|$)", content, re.I)
        if summary:
            rating = re.search(r"Rating\s+3\.0\s+(\d+(?:\.\d+)?)\b", summary[2], re.I)
            if rating and 0 <= float(rating[1]) < 5:
                profile.update(rating_3_0=float(rating[1]), maps_3m=int(summary[1]),
                               stats_window="past_3_months", stats_through_date=utc_now()[:10],
                               stats_fetched_at_utc=utc_now(), stats_source_url=profile["source_url"])
            trait_names = {"Firepower": "firepower", "Entrying": "entrying", "Trading": "trading", "Opening": "opening", "Closing": "closing", "Sniping": "sniping", "Utility": "utility"}
            traits = {}
            for label, key in trait_names.items():
                value = re.search(rf"\b{label}\s+(\d+)\s*/\s*100\b", summary[2], re.I)
                if value and 0 <= int(value[1]) <= 100:
                    traits[key] = int(value[1])
            if len(traits) == 7:
                profile.update(traits=traits, traits_through_date=utc_now()[:10])
    return profile


def parse_matches(html: str) -> list[dict[str, Any]]:
    soup = BeautifulSoup(html, "html.parser")
    cards = soup.select(".upcomingMatch, .liveMatch, a.match.a-reset, .match-wrapper > .match")
    matches: list[dict[str, Any]] = []
    seen: set[str] = set()

    for card in cards:
        anchor = card if card.name == "a" else card.select_one('a[href*="/matches/"]')
        href = (anchor or card).get("href", "")
        id_match = re.search(r"/matches/(\d+)/", href)
        if not id_match or id_match.group(1) in seen:
            continue
        teams = [item.get_text(" ", strip=True) for item in card.select(".matchTeamName, .match-teamname")]
        teams = [team for team in teams if team]
        if len(teams) < 2 or teams[0] == teams[1]:
            continue
        seen.add(id_match.group(1))
        wrapper = card.find_parent(attrs={"data-match-wrapper": True})
        event_node = card.select_one(".match-event")
        if event_node is None and wrapper and str(wrapper.get("data-event-id", "")).isdigit():
            event_node = soup.select_one(f'.match-event[data-event-id="{wrapper["data-event-id"]}"]')
        event_name = (
            str(event_node.get("data-event-headline", "")).strip()
            if event_node
            else ""
        ) or text(card, (".matchEventName", ".match-event-name", ".event-name", ".match-event")) or "HLTV schedule"
        event_id, event_url = event_reference(wrapper or card, event_name)
        classes = " ".join(card.get("class", []))
        # Current HLTV cards use matchLive for their star rating, including future matches.
        live_flag = str(wrapper.get("live", "")).casefold() if wrapper else ""
        live = live_flag == "true" if live_flag in {"true", "false"} else (
            "live" in classes.casefold() or bool(card.select_one(".match-live, .match-meta-live"))
            or any(node.get_text(strip=True).casefold() == "live" for node in card.select(".matchLive"))
        )
        series_format = clean_series_format(text(card, (".matchMeta", ".match-meta")) or "bo3")
        stage_name = text(card, (".match-stage", ".matchStage")) or "Scheduled series"
        matches.append({
            "match_id": f"hltv:{id_match.group(1)}",
            "hltv_match_id": id_match.group(1),
            "source_url": f"https://www.hltv.org{href}",
            "event_id": event_id,
            "event_name": event_name,
            "product_tier": product_tier(event_name),
            "event_url": event_url,
            "team1_name": teams[0],
            "team2_name": teams[1],
            "starts_at": starts_at(card),
            "stage_name": stage_name,
            "series_format": series_format,
            "status": "live" if live else "upcoming",
            "maps": [],
        })

    return matches


def parse_results(html: str) -> list[dict[str, Any]]:
    soup = BeautifulSoup(html, "html.parser")
    matches: list[dict[str, Any]] = []
    seen: set[str] = set()
    for card in soup.select("a.result-con, .result-con"):
        anchor = card if card.name == "a" else card.select_one('a[href*="/matches/"]')
        href = (anchor or card).get("href", "")
        id_match = re.search(r"/matches/(\d+)/", href)
        if not id_match or id_match.group(1) in seen:
            continue
        teams = [item.get_text(" ", strip=True) for item in card.select(".team")]
        teams = [team for team in teams if team]
        if len(teams) < 2 or teams[0] == teams[1]:
            continue
        score1, score2 = score_pair(text(card, (".result-score", ".result-score span")))
        event_name = text(card, (".event-name", ".matchEventName")) or "HLTV results"
        event_id, event_url = event_reference(card, event_name)
        seen.add(id_match.group(1))
        matches.append({
            "match_id": f"hltv:{id_match.group(1)}",
            "hltv_match_id": id_match.group(1),
            "source_url": f"https://www.hltv.org{href}",
            "event_id": event_id,
            "event_name": event_name,
            "product_tier": product_tier(event_name),
            "event_url": event_url,
            "team1_name": teams[0],
            "team2_name": teams[1],
            "starts_at": starts_at(card),
            "stage_name": "Completed series",
            "series_format": clean_series_format(text(card, (".map-text", ".match-format")) or "bo3"),
            "status": "finished",
            "score1": score1,
            "score2": score2,
            "winner_name": teams[0] if score1 is not None and score2 is not None and score1 > score2 else teams[1] if score1 is not None and score2 is not None and score2 > score1 else None,
            "maps": [],
        })
    return matches


def parse_match_detail(html: str) -> dict[str, Any]:
    soup = BeautifulSoup(html, "html.parser")
    map_results: list[dict[str, Any]] = []
    for map_node in soup.select(".mapholder"):
        map_name = text(map_node, (".mapname", ".map-name"))
        if not map_name or map_name.casefold() in {"tba", "default"}:
            continue
        left = text(map_node, (".results-left .results-team-score", ".results-left .results-team-score-total"))
        right = text(map_node, (".results-right .results-team-score", ".results-right .results-team-score-total"))
        score1 = int(left) if left.isdigit() else None
        score2 = int(right) if right.isdigit() else None
        status = "finished" if score1 is not None and score2 is not None else "upcoming"
        map_results.append({"map_name": map_name, "score1": score1, "score2": score2, "status": status})

    veto_text = text(soup, (".veto-box", ".standard-box.veto-box", ".veto-box .padding"))
    event_name = text(soup, (".timeAndEvent .event a", ".event a", ".event"))
    event_id, event_url = event_reference(soup, event_name or "HLTV event")
    series_score1 = text(soup, (".team1-gradient .won", ".team1-gradient .lost", ".team1-gradient .team-score"))
    series_score2 = text(soup, (".team2-gradient .won", ".team2-gradient .lost", ".team2-gradient .team-score"))
    lineup_groups: list[list[dict[str, Any]]] = []
    for lineup in soup.select(".lineup")[:2]:
        players: list[dict[str, Any]] = []
        seen_players: set[str] = set()
        for anchor in lineup.select('a[href*="/player/"]'):
            href = anchor.get("href", "")
            player_match = re.search(r"/player/(\d+)/", href)
            nickname = anchor.get_text(" ", strip=True)
            if not player_match or not nickname or player_match.group(1) in seen_players:
                continue
            seen_players.add(player_match.group(1))
            player = {
                "player_id": f"hltv:{player_match.group(1)}",
                "hltv_player_id": player_match.group(1),
                "nickname": nickname,
                "source_url": f"https://www.hltv.org{href}",
            }
            image = anchor.select_one("img")
            portrait = player_portrait_url(image.get("src") or image.get("data-src") if image else None)
            if portrait:
                player["portrait_url"] = portrait
            players.append(player)
        if players:
            lineup_groups.append(players[:5])
    if not lineup_groups:
        comparison = soup.select_one(".lineups-compare-container")
        for side in (1, 2):
            try:
                rows = json.loads(comparison.get(f"data-team{side}-players-data", "{}")) if comparison else {}
            except (ValueError, TypeError):
                rows = {}
            players = []
            for row in rows.values() if isinstance(rows, dict) else []:
                if not isinstance(row, dict):
                    continue
                player_id = str(row.get("playerId", ""))
                nickname = str(row.get("nickname", "")).strip()
                href = str(row.get("profileLinkUrl", ""))
                if player_id.isdigit() and nickname and href.startswith(f"/player/{player_id}/"):
                    player = {"player_id": f"hltv:{player_id}", "hltv_player_id": player_id,
                              "nickname": nickname, "source_url": f"https://www.hltv.org{href}"}
                    portrait = player_portrait_url(row.get("imageUrl") or row.get("image") or row.get("portraitUrl"))
                    if portrait:
                        player["portrait_url"] = portrait
                    players.append(player)
            lineup_groups.append(players if len(players) == 5 else [])
    player_stats: list[dict[str, Any]] = []
    all_stats = soup.select_one("#all-content")
    if all_stats:
        for team_side, table in enumerate(all_stats.select("table.totalstats")[:2], start=1):
            for row in table.select('tr:has(a[href*="/player/"])'):
                anchor = row.select_one('a[href*="/player/"]')
                player_match = re.search(r"/player/(\d+)/", anchor.get("href", "") if anchor else "")
                nickname = text(row, (".player-nick", ".smartphone-only.statsPlayerName", ".statsPlayerName"))
                kills, deaths = score_pair(text(row, ("td.kd.traditional-data", "td.kd")))
                if not player_match or not nickname:
                    continue
                player_stats.append({
                    "player_id": f"hltv:{player_match.group(1)}",
                    "hltv_player_id": player_match.group(1),
                    "nickname": nickname,
                    "source_url": f"https://www.hltv.org/player/{player_match.group(1)}/{slugify(nickname)}",
                    "team_side": team_side,
                    "kills": kills,
                    "deaths": deaths,
                    "adr": stat_float(text(row, ("td.adr.traditional-data", "td.adr"))),
                    "kast": stat_float(text(row, ("td.kast.traditional-data", "td.kast"))),
                    "rating": stat_float(text(row, ("td.rating",))),
                })
    return {
        "event_id": event_id,
        "event_name": event_name,
        "event_url": event_url,
        "stage_name": text(soup, (".timeAndEvent .text", ".event-series", ".match-info-box-con")) or "Scheduled series",
        "series_format": clean_series_format(text(soup, (".preformatted-text", ".match-info-box")) or "bo3"),
        "score1": int(series_score1) if series_score1.isdigit() else None,
        "score2": int(series_score2) if series_score2.isdigit() else None,
        "maps": [item["map_name"] for item in map_results],
        "map_results": map_results,
        "veto_text": veto_text,
        "lineups": {
            "team1": lineup_groups[0] if lineup_groups else [],
            "team2": lineup_groups[1] if len(lineup_groups) > 1 else [],
        },
        "player_stats": player_stats,
    }


def anchored_result_date(value: Any) -> str | None:
    """Return a UTC date only for a parseable timezone-aware source time."""
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        return None
    return parsed.astimezone(timezone.utc).date().isoformat()


def has_terminal_result(match: dict[str, Any]) -> bool:
    status = str(match.get("status") or "").casefold()
    if status not in {"finished", "completed", "final", "ended"}:
        return False
    if str(match.get("winner_name") or "").strip():
        return True
    score1, score2 = match.get("score1"), match.get("score2")
    if not isinstance(score1, int) or isinstance(score1, bool) or not isinstance(score2, int) or isinstance(score2, bool):
        return False
    if score1 < 0 or score2 < 0 or score1 == score2:
        return False
    series_format = str(match.get("series_format") or "bo3").casefold()
    required = 1 if series_format == "bo1" else 3 if series_format == "bo5" else 2
    return max(score1, score2) >= required


def merge_match_detail(match: dict[str, Any], detail: dict[str, Any]) -> dict[str, Any]:
    merged = {**match}
    for key, value in detail.items():
        if value not in (None, "", []):
            merged[key] = value
    if merged.get("lineups"):
        for player in merged["lineups"].get("team1", []):
            player["team_name"] = merged["team1_name"]
        for player in merged["lineups"].get("team2", []):
            player["team_name"] = merged["team2_name"]
    score1, score2 = merged.get("score1"), merged.get("score2")
    if isinstance(score1, int) and isinstance(score2, int) and score1 != score2:
        required = 1 if merged.get("series_format") == "bo1" else 3 if merged.get("series_format") == "bo5" else 2
        if max(score1, score2) >= required:
            merged["status"] = "finished"
            merged["winner_name"] = merged["team1_name"] if score1 > score2 else merged["team2_name"]
    for stat in merged.get("player_stats") or []:
        side = "team1" if stat.get("team_side") == 1 else "team2"
        opponent_side = "team2" if side == "team1" else "team1"
        team_name = merged.get(f"{side}_name") or "Team pending"
        opponent_name = merged.get(f"{opponent_side}_name") or "Opponent"
        lineup = merged.setdefault("lineups", {}).setdefault(side, [])
        player = next((row for row in lineup if row.get("player_id") == stat.get("player_id")), None)
        if player is None:
            player = {field: stat.get(field) for field in ("player_id", "hltv_player_id", "nickname", "source_url")}
            lineup.append(player)
        player["team_name"] = team_name
        kills = int(stat.get("kills") or 0)
        deaths = int(stat.get("deaths") or 0)
        result_date = anchored_result_date(merged.get("starts_at"))
        if result_date and has_terminal_result(merged):
            player["timeline_entry"] = {
                "match_id": merged.get("match_id") or "",
                "date": result_date,
                "event_name": merged.get("event_name") or "HLTV event",
                "opponent_name": opponent_name,
                "team_name": team_name,
                "won": merged.get("winner_name") == team_name if merged.get("winner_name") else None,
                "kills": kills,
                "deaths": deaths,
                "kd_ratio": round(kills / max(1, deaths), 2),
                "adr": stat.get("adr"),
                "kast": stat.get("kast"),
                "rating": stat.get("rating"),
                "maps": max(1, len(merged.get("map_results") or [])),
            }
        else:
            # Keep the player identity and lineup context, but never create a
            # synthetic historical observation for an unanchored or ongoing
            # series.
            player.pop("timeline_entry", None)
    return merged


def events_from_matches(matches: list[dict[str, Any]]) -> list[dict[str, Any]]:
    events_by_id: dict[str, dict[str, Any]] = {}
    for match in matches:
        event = events_by_id.setdefault(match["event_id"], {
            "id": match["event_id"],
            "name": match["event_name"],
            "source_url": match.get("event_url"),
            "status": "ongoing",
            "product_tier": product_tier(match["event_name"]),
            "participants": [],
            "matches": [],
            "format": {"type": "mixed", "label": "Event schedule", "stages": []},
        })
        for team in (match["team1_name"], match["team2_name"]):
            if team not in event["participants"]:
                event["participants"].append(team)
        event["matches"].append(match)
    for event in events_by_id.values():
        statuses = {match.get("status") for match in event["matches"]}
        event["status"] = "ongoing" if "live" in statuses else "upcoming" if "upcoming" in statuses else "finished"
        stage_rows: list[dict[str, Any]] = []
        seen_stages: set[str] = set()
        for match in event["matches"]:
            stage_name = str(match.get("stage_name") or "").strip()
            if not stage_name or stage_name in {"Scheduled series", "Completed series"} or stage_name in seen_stages:
                continue
            seen_stages.add(stage_name)
            lowered = stage_name.casefold()
            stage_type = (
                "swiss" if "swiss" in lowered
                else "double_elimination" if "upper" in lowered or "lower" in lowered
                else "gsl" if "group" in lowered
                else "single_elimination" if any(token in lowered for token in ("round of", "quarter", "semi", "final", "playoff"))
                else "mixed"
            )
            stage_rows.append({
                "id": slugify(stage_name),
                "name": stage_name,
                "type": stage_type,
                "status": "finished" if match.get("status") == "finished" else "live" if match.get("status") == "live" else "pending",
                "order": len(stage_rows) + 1,
            })
        stage_text = " ".join(stage["name"].casefold() for stage in stage_rows)
        if "swiss" in stage_text:
            format_type = "swiss"
        elif "upper" in stage_text or "lower" in stage_text:
            format_type = "double_elimination"
        elif "group" in stage_text and any(token in stage_text for token in ("playoff", "quarter", "semi", "final")):
            format_type = "mixed"
        elif "group" in stage_text:
            format_type = "gsl"
        elif any(token in stage_text for token in ("round of", "quarter", "semi", "final")):
            format_type = "single_elimination"
        else:
            format_type = "mixed"
        event["format"] = {
            "type": format_type,
            "label": " + ".join(stage["name"] for stage in stage_rows) or "Event schedule",
            "stages": stage_rows,
            "settings": {},
        }
        bracket_rounds: list[dict[str, Any]] = []
        bracket_by_id: dict[str, dict[str, Any]] = {}
        for match in event["matches"]:
            stage_name = str(match.get("stage_name") or "").strip()
            lowered = stage_name.casefold()
            if not any(token in lowered for token in ("round of", "quarter", "semi", "final", "upper", "lower")):
                continue
            lane = "lower" if "lower" in lowered else "upper" if "upper" in lowered else "main"
            round_id = f"{lane}:{slugify(stage_name)}"
            round_row = bracket_by_id.get(round_id)
            if round_row is None:
                round_row = {
                    "id": round_id,
                    "name": stage_name,
                    "order": len(bracket_rounds) + 1,
                    "bracket": lane,
                    "matches": [],
                }
                bracket_by_id[round_id] = round_row
                bracket_rounds.append(round_row)
            round_row["matches"].append({
                **match,
                "slot_id": f"{round_id}:{len(round_row['matches']) + 1}",
                "round_name": stage_name,
                "feeds_from": [],
            })
        if bracket_rounds:
            event["bracket"] = {
                "type": format_type if format_type in {"single_elimination", "double_elimination"} else "single_elimination",
                "rounds": bracket_rounds,
            }
        active_stage = next((stage["name"] for stage in stage_rows if stage["status"] == "live"), None)
        event["current_stage"] = active_stage or (stage_rows[-1]["name"] if stage_rows else "Schedule")
    return list(events_by_id.values())


def players_from_matches(matches: list[dict[str, Any]]) -> list[dict[str, Any]]:
    players: dict[str, dict[str, Any]] = {}
    for match in matches:
        for side in ("team1", "team2"):
            for player in (match.get("lineups") or {}).get(side, []):
                if player.get("player_id"):
                    existing = players.get(player["player_id"], {})
                    timeline = {
                        str(row.get("match_id") or f"{row.get('date')}:{row.get('opponent_name')}"): row
                        for row in existing.get("form_timeline") or []
                    }
                    for row in [*(player.get("form_timeline") or []), *([player["timeline_entry"]] if player.get("timeline_entry") else [])]:
                        timeline[str(row.get("match_id") or f"{row.get('date')}:{row.get('opponent_name')}")] = row
                    merged = {**existing, **{key: value for key, value in player.items() if key not in {"timeline_entry", "form_timeline"}}}
                    merged["form_timeline"] = sorted(timeline.values(), key=lambda row: (str(row.get("date") or ""), str(row.get("match_id") or "")))[-12:]
                    players[player["player_id"]] = merged
    return list(players.values())


@asynccontextmanager
async def source_session():
    async with source_lock:
        if FETCH_BACKEND == "scrapling-http":
            from scrapling.fetchers import AsyncFetcher
            yield SimpleNamespace(get=AsyncFetcher.get)
        elif FETCH_BACKEND == "scrapling":
            from scrapling.fetchers import AsyncStealthySession
            # Reuse the browser and source cookies; recycle periodically on the Micro VM.
            if state.get("source_session_count", 0) >= 10 and state.get("browser_context"):
                await state.pop("browser_context").__aexit__(None, None, None)
                state.pop("browser", None)
            if not state.get("browser_context"):
                context = AsyncStealthySession(
                    headless=True, max_pages=1, timeout=REQUEST_TIMEOUT_SECONDS * 1000,
                    google_search=False, block_ads=True, solve_cloudflare=False, retries=1,
                )
                browser = await context.__aenter__()
                state.update(browser_context=context, browser=browser, source_session_count=0)
            state["source_session_count"] += 1
            try:
                yield state["browser"]
            except BaseException:
                await state.pop("browser_context").__aexit__(None, None, None)
                state.pop("browser", None)
                raise
        else:
            timeout = ClientTimeout(total=REQUEST_TIMEOUT_SECONDS + 15)
            async with ClientSession(timeout=timeout) as session:
                yield session


async def fetch_url(session, url: str, *, allow_browser: bool = True) -> str:
    if FETCH_BACKEND.startswith("scrapling"):
        async def request_page():
            try:
                request = session.get(url, timeout=REQUEST_TIMEOUT_SECONDS, impersonate="chrome") if FETCH_BACKEND == "scrapling-http" else session.fetch(url, solve_cloudflare=False, disable_resources=True, load_dom=False, network_idle=False)
                return await asyncio.wait_for(request, REQUEST_TIMEOUT_SECONDS + 15)
            finally:
                if FETCH_BACKEND == "scrapling":
                    # Keep cookies, but never carry a busy/error tab into the next request.
                    await session.close_pages()

        response = await request_page()
        # Access restrictions stop this attempt; callers apply the normal backoff.
        if response.status in {403, 429}:
            raise SourceAccessBlocked(f"Scrapling source returned HTTP {response.status}")
        if response.status != 200:
            raise RuntimeError(f"Scrapling source returned HTTP {response.status}")
        return response.body.decode("utf-8", errors="replace")
    raise RuntimeError("Legacy challenge-solving backend is disabled; configure scrapling-http or scrapling")


def wants_detail(match: dict[str, Any], now: datetime) -> bool:
    if match.get("status") == "live":
        return True
    starts = match.get("starts_at")
    if not starts:
        return False
    try:
        start_time = datetime.fromisoformat(str(starts).replace("Z", "+00:00"))
    except ValueError:
        return False
    if start_time.tzinfo is None:
        return False
    return now - timedelta(hours=2) <= start_time <= now + timedelta(hours=6)


def select_detail_candidates(matches: list[dict[str, Any]], results: list[dict[str, Any]], now: datetime, limit: int, cached_ids: set[str] | None = None) -> list[dict[str, Any]]:
    live_matches = [match for match in matches if match.get("status") == "live"]
    recent_results = [match for match in results if match.get("source_url")]
    upcoming_near = [match for match in matches if match.get("status") != "live" and wants_detail(match, now)]
    candidates = list({match["match_id"]: match for match in [*live_matches, *upcoming_near, *recent_results]}.values())
    candidates.sort(key=lambda match: product_tier(str(match.get("event_name") or "")) not in {"tier_1", "tier_2"})
    return [match for match in candidates if match.get("source_url") and match["match_id"] not in (cached_ids or set())][:limit]


async def fetch_snapshot() -> dict[str, Any]:
    if FIXTURE_PROVIDER == "pandascore":
        with archive_connection() as connection:
            connection.execute("INSERT OR IGNORE INTO archive_meta(key,value) VALUES ('pandascore_started_utc',?)", (utc_now(),))
            started = connection.execute("SELECT value FROM archive_meta WHERE key='pandascore_started_utc'").fetchone()[0]
        return await pandascore.fetch_snapshot(os.environ.get("PANDASCORE_TOKEN", ""), state.get("snapshot"), started, POLL_SECONDS)
    detail_errors: list[str] = []
    access_error: str | None = None
    async with source_session() as session:
        schedule_html = await fetch_url(session, HLTV_MATCHES_URL)
        results_html = await fetch_url(session, HLTV_RESULTS_URL)
        scheduled = parse_matches(schedule_html)
        results = parse_results(results_html)[:80]
        by_id = {match["match_id"]: match for match in [*results, *scheduled]}
        now = datetime.now(timezone.utc)
        previous = {match["match_id"]: match for match in (state.get("snapshot") or {}).get("matches", [])}
        cached_ids = set()
        for match_id, match in by_id.items():
            cached = previous.get(match_id, {})
            try:
                age = (now - datetime.fromisoformat(cached["detail_fetched_at_utc"].replace("Z", "+00:00"))).total_seconds()
            except (KeyError, ValueError, TypeError):
                continue
            ttl = 86400 if match.get("status") == "finished" and cached.get("player_stats") else 900 if match.get("status") in {"finished", "upcoming"} else 0
            same_result = match.get("status") != "finished" or (cached.get("score1"), cached.get("score2")) == (match.get("score1"), match.get("score2"))
            if cached.get("status") == match.get("status") and same_result and 0 <= age < ttl:
                detail = {key: cached[key] for key in ("maps", "map_results", "veto_text", "lineups", "player_stats", "event_id", "event_url", "detail_fetched_at_utc") if key in cached}
                by_id[match_id] = merge_match_detail(match, detail)
                cached_ids.add(match_id)
        matches = list(by_id.values())
        detail_candidates = select_detail_candidates(matches, results, now, MAX_DETAIL_MATCHES, cached_ids)
        for match in detail_candidates:
            try:
                detail_html = await fetch_url(session, match["source_url"])
                detail = parse_match_detail(detail_html)
                if not any(detail.get(key) for key in ("maps", "map_results", "veto_text", "lineups", "player_stats")):
                    raise RuntimeError("Match detail page contained no usable detail")
                by_id[match["match_id"]] = merge_match_detail(match, {**detail, "detail_fetched_at_utc": utc_now()})
            except SourceAccessBlocked as exc:
                # The primary pages were freshly read; keep them with explicit
                # detail coverage, but stop requests and retain the blocked pause.
                access_error = f"{type(exc).__name__}: {exc}"
                detail_errors.append(f"{match['match_id']}: {access_error}")
                break
            except Exception as exc:
                detail_errors.append(f"{match['match_id']}: {type(exc).__name__}: {str(exc).splitlines()[0] if str(exc) else 'request deadline exceeded'}")

    matches = sorted(
        by_id.values(),
        key=lambda match: match.get("starts_at") or "9999-12-31T00:00:00Z",
    )
    if not matches:
        raise RuntimeError("HLTV returned no parseable schedule or result cards; preserving the last good snapshot.")

    return {
        "ok": True,
        "contract_version": "1.1",
        "fetched_at_utc": utc_now(),
        "poll_after_ms": POLL_SECONDS * 1000,
        "events": events_from_matches(matches),
        "matches": matches,
        "players": players_from_matches(matches),
        "rankings": None,
        "source": SOURCE_LABEL,
        "source_health": {
            "scheduled_matches": len(scheduled),
            "recent_results": len(results),
            "detail_matches": len(detail_candidates),
            "detail_cache_hits": len(cached_ids),
            "detail_errors": detail_errors,
            "access_error": access_error,
            "browser_fallbacks": getattr(session, "browser_fallbacks", 0),
        },
    }


def save_snapshot(snapshot: dict[str, Any], path: Path = SNAPSHOT_PATH) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(f"{path.suffix}.tmp")
    temporary.write_text(json.dumps(snapshot, indent=2, sort_keys=True), encoding="utf-8")
    temporary.replace(path)


def load_snapshot() -> dict[str, Any] | None:
    if not SNAPSHOT_PATH.exists():
        return None
    try:
        payload = json.loads(SNAPSHOT_PATH.read_text(encoding="utf-8"))
        return payload if isinstance(payload, dict) and payload.get("ok") else None
    except (OSError, json.JSONDecodeError):
        return None


def archive_connection(path: Path | None = None) -> sqlite3.Connection:
    path = path or ARCHIVE_PATH
    path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(path)
    connection.execute("CREATE TABLE IF NOT EXISTS observed_results (match_id TEXT PRIMARY KEY, starts_at TEXT NOT NULL, last_seen_utc TEXT NOT NULL, payload TEXT NOT NULL)")
    connection.execute("CREATE INDEX IF NOT EXISTS observed_results_date ON observed_results(starts_at)")
    connection.execute("CREATE TABLE IF NOT EXISTS archive_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
    connection.execute("CREATE TABLE IF NOT EXISTS backfill_pages (offset INTEGER PRIMARY KEY, oldest_utc TEXT NOT NULL, newest_utc TEXT NOT NULL, result_count INTEGER NOT NULL, collected_at_utc TEXT NOT NULL)")
    connection.execute("""CREATE TABLE IF NOT EXISTS player_profiles (
        player_id TEXT PRIMARY KEY,
        hltv_player_id TEXT NOT NULL,
        nickname TEXT NOT NULL DEFAULT '',
        source_url TEXT NOT NULL,
        payload TEXT NOT NULL DEFAULT '{}',
        profile_fetched_at_utc TEXT,
        stats_fetched_at_utc TEXT,
        portrait_checked_at_utc TEXT,
        portrait_state TEXT NOT NULL DEFAULT 'pending',
        stats_state TEXT NOT NULL DEFAULT 'pending',
        last_attempt_utc TEXT,
        next_retry_utc TEXT,
        last_error TEXT
    )""")
    connection.execute("CREATE INDEX IF NOT EXISTS player_profiles_due ON player_profiles(next_retry_utc, profile_fetched_at_utc)")
    return connection



def save_source_retry(stream: str, delay: int) -> None:
    deadline = (datetime.now(timezone.utc) + timedelta(seconds=delay)).isoformat().replace("+00:00", "Z")
    with archive_connection() as connection:
        connection.execute("INSERT OR REPLACE INTO archive_meta(key,value) VALUES (?,?)", (f"source_retry_{stream}_utc", deadline))


async def wait_for_source_retry(stream: str) -> None:
    # Persisted deadlines keep a worker restart from shortening source backoff.
    while True:
        with archive_connection() as connection:
            row = connection.execute("SELECT value FROM archive_meta WHERE key=?", (f"source_retry_{stream}_utc",)).fetchone()
        if row is None:
            return
        deadline = datetime.fromisoformat(row[0].replace("Z", "+00:00"))
        if deadline.tzinfo is None:
            raise ValueError("Source retry deadline must include a timezone")
        remaining = (deadline - datetime.now(timezone.utc)).total_seconds()
        if remaining <= 0:
            return
        await asyncio.sleep(remaining)


def merge_profile_payload(existing: dict[str, Any], incoming: dict[str, Any]) -> dict[str, Any]:
    """Keep known values when a partial profile response omits them; zero is data."""
    merged = {**existing}
    for key, value in incoming.items():
        if value is not None and value != "":
            merged[key] = value
    if isinstance(existing.get("stats"), dict) or isinstance(incoming.get("stats"), dict):
        merged["stats"] = {**(existing.get("stats") or {}), **(incoming.get("stats") or {})}
    if isinstance(existing.get("stat_labels"), dict) or isinstance(incoming.get("stat_labels"), dict):
        merged["stat_labels"] = {**(existing.get("stat_labels") or {}), **(incoming.get("stat_labels") or {})}
    return merged


async def fetch_canonical_player_seed() -> list[dict[str, str]]:
    timeout = ClientTimeout(total=30)
    async with ClientSession(timeout=timeout) as session:
        async with session.get(PLAYER_CATALOG_URL, headers={"Accept": "application/json"}) as response:
            if response.status != 200:
                raise RuntimeError(f"Player catalog returned HTTP {response.status}")
            catalog = await response.json()
    seeded: dict[str, dict[str, str]] = {}
    for row in catalog.get("players", []) if isinstance(catalog, dict) else []:
        raw_id = str(row.get("hltv_player_id") or str(row.get("player_id", "")).removeprefix("hltv:")).strip()
        if not raw_id.isdigit():
            continue
        source_url = player_profile_url(raw_id, str(row.get("source_url") or ""))
        seeded[f"hltv:{raw_id}"] = {"player_id": f"hltv:{raw_id}", "hltv_player_id": raw_id,
                                      "nickname": str(row.get("nickname") or "").strip(), "source_url": source_url}
    if not seeded:
        raise RuntimeError("Player catalog contained no canonical HLTV player IDs")
    return list(seeded.values())


def seed_player_profiles(rows: list[dict[str, str]], path: Path | None = None) -> int:
    inserted = 0
    with archive_connection(path) as connection:
        for row in rows:
            previous = connection.execute("SELECT player_id FROM player_profiles WHERE player_id=?", (row["player_id"],)).fetchone()
            if previous is None:
                inserted += 1
            connection.execute("""INSERT INTO player_profiles(player_id,hltv_player_id,nickname,source_url)
                VALUES(?,?,?,?) ON CONFLICT(player_id) DO UPDATE SET
                nickname=CASE WHEN excluded.nickname<>'' THEN excluded.nickname ELSE player_profiles.nickname END,
                source_url=excluded.source_url""", (row["player_id"], row["hltv_player_id"], row["nickname"], row["source_url"]))
    return inserted


def due_player_profile(path: Path | None = None) -> dict[str, str] | None:
    now = utc_now()
    with archive_connection(path) as connection:
        row = connection.execute("""SELECT player_id,hltv_player_id,nickname,source_url FROM player_profiles
            WHERE next_retry_utc IS NULL OR next_retry_utc<=?
            ORDER BY CASE WHEN profile_fetched_at_utc IS NULL THEN 0 ELSE 1 END, last_attempt_utc, player_id LIMIT 1""", (now,)).fetchone()
    return dict(zip(("player_id", "hltv_player_id", "nickname", "source_url"), row)) if row else None


def save_player_profile(candidate: dict[str, str], incoming: dict[str, Any] | None, *, error: str | None = None, unavailable: bool = False, path: Path | None = None) -> None:
    now = utc_now()
    with archive_connection(path) as connection:
        row = connection.execute("SELECT payload,portrait_state,stats_state FROM player_profiles WHERE player_id=?", (candidate["player_id"],)).fetchone()
        existing = json.loads(row[0]) if row and row[0] else {}
        payload = merge_profile_payload(existing, incoming or {})
        has_profile = bool(incoming and any(incoming.get(key) for key in ("nickname", "real_name", "country", "portrait_url", "stats")))
        has_stats = bool((incoming or {}).get("stats_through_date") and (incoming or {}).get("rating_3_0") is not None)
        has_portrait = bool((incoming or {}).get("portrait_url"))
        retry_seconds = PLAYER_PROFILE_RETRY_SECONDS if error and not incoming else PLAYER_PROFILE_UNAVAILABLE_RETRY_SECONDS if unavailable or (has_profile and (not has_portrait or not has_stats)) else PLAYER_PROFILE_REFRESH_SECONDS
        next_retry = (datetime.now(timezone.utc) + timedelta(seconds=retry_seconds)).isoformat(timespec="seconds").replace("+00:00", "Z")
        portrait_state = "verified" if has_portrait else "unavailable" if unavailable or has_profile else row[1] if row else "retry"
        stats_state = "verified" if has_stats else "unavailable" if unavailable or has_profile else row[2] if row else "retry"
        connection.execute("""UPDATE player_profiles SET payload=?, nickname=?, source_url=?, last_attempt_utc=?, next_retry_utc=?, last_error=?,
            profile_fetched_at_utc=CASE WHEN ? THEN ? ELSE profile_fetched_at_utc END,
            stats_fetched_at_utc=CASE WHEN ? THEN ? ELSE stats_fetched_at_utc END,
            portrait_checked_at_utc=CASE WHEN ? THEN ? ELSE portrait_checked_at_utc END, portrait_state=?, stats_state=? WHERE player_id=?""", (
            json.dumps(payload, ensure_ascii=False, sort_keys=True), str(payload.get("nickname") or candidate["nickname"]),
            str(payload.get("source_url") or candidate["source_url"]), now, next_retry, error,
            has_profile, now, has_stats, now, incoming is not None, now, portrait_state, stats_state, candidate["player_id"],
        ))


async def player_profile_once() -> bool:
    candidate = due_player_profile()
    if candidate is None:
        return False
    try:
        async with source_session() as session:
            html = await asyncio.wait_for(fetch_url(session, candidate["source_url"]), REQUEST_TIMEOUT_SECONDS + 15)
        # Keep one response on the collector for diagnosing source markup changes.
        raw_path = ARCHIVE_PATH.parent / "player-profile-last-response.html"
        raw_tmp = raw_path.with_suffix(".tmp")
        raw_tmp.write_text(html, encoding="utf-8")
        raw_tmp.replace(raw_path)
        profile = player_profile_from_html(html, candidate["hltv_player_id"], candidate["source_url"])
        if not profile.get("portrait_url") or not profile.get("stats_window"):
            incomplete_dir = ARCHIVE_PATH.parent / "player-profile-incomplete"
            incomplete_dir.mkdir(parents=True, exist_ok=True)
            raw_tmp.write_text(html, encoding="utf-8")
            raw_tmp.replace(incomplete_dir / f"{candidate['hltv_player_id']}.html")
        unavailable = not any(profile.get(key) for key in ("nickname", "real_name", "country", "portrait_url", "stats"))
        save_player_profile(candidate, profile, error="Profile page contained no recognized profile data." if unavailable else None, unavailable=unavailable)
    except Exception as exc:
        save_player_profile(candidate, None, error=f"{type(exc).__name__}: {str(exc).splitlines()[0] if str(exc) else 'request deadline exceeded'}")
        if isinstance(exc, SourceAccessBlocked) or re.search(r"403|429|captcha|cloudflare", str(exc), re.I):
            state["player_profile_error"] = "HLTV profile access blocked; preserving verified data and backing off"
            return False
    return True


async def player_profile_refresh_loop() -> None:
    await asyncio.sleep(45)
    seeded_at: datetime | None = None
    while True:
        await wait_for_source_retry("profiles")
        try:
            if seeded_at is None or (datetime.now(timezone.utc) - seeded_at).total_seconds() >= PLAYER_SEED_REFRESH_SECONDS:
                try:
                    seeded = await fetch_canonical_player_seed()
                    state["player_profiles_seeded"] = len(seeded)
                    state["player_profiles_inserted"] = seed_player_profiles(seeded)
                    seeded_at = datetime.now(timezone.utc)
                except Exception as exc:
                    print(json.dumps({"player_profile_seed_error": repr(exc)}), flush=True)
            processed = await player_profile_once()
            if processed:
                state["player_profile_error"] = None
        except Exception as exc:
            processed = False
            state["player_profile_error"] = repr(exc)
            print(json.dumps({"player_profile_error": state["player_profile_error"]}), flush=True)
        save_source_retry("profiles", PLAYER_PROFILE_DELAY_SECONDS if processed else PLAYER_PROFILE_RETRY_SECONDS)


def player_profile_payload(path: Path | None = None) -> dict[str, Any]:
    with archive_connection(path) as connection:
        rows = connection.execute("SELECT player_id,hltv_player_id,nickname,source_url,payload,profile_fetched_at_utc,stats_fetched_at_utc,portrait_checked_at_utc,portrait_state,stats_state,last_attempt_utc,last_error FROM player_profiles ORDER BY player_id").fetchall()
    players = []
    for row in rows:
        payload = json.loads(row[4]) if row[4] else {}
        players.append({**payload, "verified": payload.get("verified") is True, "player_id": row[0], "hltv_player_id": row[1], "nickname": payload.get("nickname") or row[2], "source_url": payload.get("source_url") or row[3],
                        "profile_fetched_at_utc": row[5], "stats_fetched_at_utc": row[6], "portrait_checked_at_utc": row[7], "portrait_state": row[8], "stats_state": row[9], "last_attempt_utc": row[10], "last_error": row[11]})
    coverage = {"requested": len(players), "cached": sum(bool(row.get("profile_fetched_at_utc")) for row in players),
                "attempted": sum(bool(row.get("last_attempt_utc")) for row in players),
                "succeeded": sum(row.get("profile_fetched_at_utc") is not None for row in players),
                "failed": sum(bool(row.get("last_error")) for row in players),
                "portraits": sum(row.get("portrait_state") == "verified" for row in players),
                "stats": sum(row.get("stats_state") == "verified" for row in players)}
    return {"ok": True, "source": SOURCE_LABEL, "checked_at_utc": utc_now(), "coverage": coverage, "players": players}


def archived_result(match: dict[str, Any]) -> dict[str, Any] | None:
    panda = match.get("source") == "pandascore"
    if panda and (type(match.get("pandascore_match_id")) is not int
                  or match.get("source_match_id") != f"pandascore:{match['pandascore_match_id']}"
                  or match.get("product_tier") not in {"tier_1", "tier_2"}
                  or match.get("match_id") != match["source_match_id"] and not str(match.get("match_id")).startswith("hltv:")
                  or any(type(match.get(k)) is not int for k in ("score1", "score2"))):
        return None
    if match.get("status") != "finished" or not (panda or str(match.get("match_id", "")).startswith("hltv:")):
        return None
    try:
        stamp = datetime.fromisoformat(str(match.get("starts_at", "")).replace("Z", "+00:00"))
        score1, score2 = int(match["score1"]), int(match["score2"])
    except (ValueError, KeyError, TypeError):
        return None
    if stamp.tzinfo is None or stamp.year < 2024 or stamp > datetime.now(timezone.utc) + timedelta(minutes=5) or min(score1, score2) < 0 or not match.get("team1_name") or not match.get("team2_name") or (score1 == score2 and match.get("winner_name")):
        return None
    item = {key: match.get(key) for key in ("match_id", "hltv_match_id", "source_url", "event_id", "event_name", "product_tier", "team1_name", "team2_name", "starts_at", "series_format", "status", "score1", "score2", "winner_name")}
    if panda:
        if score1 == score2 or match.get("winner_name") != match["team1_name" if score1 > score2 else "team2_name"]:
            return None
        item.update({key: match[key] for key in ("source", "source_match_id", "pandascore_match_id", "stage_name", "round_name", "source_modified_at_utc", "game_results", "forfeit") if match.get(key)})
    item.update({key: match[key] for key in ("maps", "map_results", "lineups", "player_stats", "veto_text", "event_url", "detail_fetched_at_utc") if match.get(key)})
    return item


def record_results(matches: list[dict[str, Any]], path: Path | None = None) -> int:
    inserted = 0
    with archive_connection(path) as connection:
        for match in matches:
            item = archived_result(match)
            if item is None:
                continue
            storage_id = item.get("source_match_id", item["match_id"])
            previous = connection.execute("SELECT payload FROM observed_results WHERE match_id=?", (storage_id,)).fetchone()
            if previous:
                old = json.loads(previous[0])
                if item.get("source") == "pandascore":
                    if (old.get("source_modified_at_utc") or "") > (item.get("source_modified_at_utc") or ""):
                        continue
                    item["match_id"] = old["match_id"]
                    if any(old.get(k) != item.get(k) for k in ("team1_name","team2_name","score1","score2")):
                        old.pop("game_results", None)
                # Keep richer detail and never replace a verified timestamp with
                # a later envelope timestamp or a partial source card.
                item = {**old, **{key: value for key, value in item.items() if value is not None and value != ""}}
            else:
                inserted += 1
            connection.execute(
                "INSERT OR REPLACE INTO observed_results(match_id,starts_at,last_seen_utc,payload) VALUES (?,?,?,?)",
                (storage_id, item["starts_at"], utc_now(), json.dumps(item, ensure_ascii=False, sort_keys=True)),
            )
    return inserted


def archive_payload(path: Path | None = None) -> dict[str, Any]:
    with archive_connection(path) as connection:
        rows = [json.loads(row[0]) for row in connection.execute("SELECT payload FROM observed_results ORDER BY starts_at, match_id")]
        meta = dict(connection.execute("SELECT key,value FROM archive_meta"))
        pages = [dict(offset=row[0], oldest_utc=row[1], newest_utc=row[2], result_count=row[3]) for row in connection.execute("SELECT offset,oldest_utc,newest_utc,result_count FROM backfill_pages ORDER BY offset")]
    return {"ok": True, "source": "HLTV via Oracle Scrapling", "backfill_complete": meta.get("backfill_complete") == "true", "backfill_offset": int(meta.get("backfill_offset", "75")), "backfill_pages": pages,
            "matches": [r for r in rows if r.get("source") != "pandascore"],
            "pandascore": {"source": "pandascore", "model_eligible_since_utc": meta.get("pandascore_started_utc"),
                           "matches": [r for r in rows if r.get("source") == "pandascore"]}}


def validate_backfill_page(rows: list[dict[str, Any]], offset: int) -> list[str]:
    dated = [row["starts_at"] for row in rows if row.get("starts_at")]
    if not rows or not dated:
        raise RuntimeError(f"No dated HLTV results at offset {offset}; keeping archive cursor")
    # HLTV serves 100 result cards per offset page. A partial parse must not
    # advance the cursor and silently leave a permanent hole in the archive.
    if len(rows) != 100 or any(archived_result(row) is None for row in rows):
        raise RuntimeError(f"Incomplete HLTV result page at offset {offset}; keeping archive cursor")
    return dated


async def backfill_once(session) -> bool:
    with archive_connection() as connection:
        meta = dict(connection.execute("SELECT key,value FROM archive_meta"))
    if meta.get("backfill_complete") == "true":
        return True
    offset = int(meta.get("backfill_offset", "75"))
    if offset > 100000:
        raise RuntimeError("HLTV backfill exceeded its bounded page budget")
    html = await fetch_url(session, f"{HLTV_RESULTS_URL}?offset={offset}", allow_browser=False)
    rows = parse_results(html)
    dated = validate_backfill_page(rows, offset)
    with archive_connection() as connection:
        earlier_pages = connection.execute("SELECT COUNT(*) FROM backfill_pages WHERE offset < ?", (offset,)).fetchone()[0]
        overlap = connection.execute(
            f"SELECT COUNT(*) FROM observed_results WHERE match_id IN ({','.join('?' for _ in rows)})",
            [row["match_id"] for row in rows],
        ).fetchone()[0]
    if earlier_pages and overlap == 0:
        raise RuntimeError(f"No overlap with earlier HLTV results at offset {offset}; keeping archive cursor")
    added = record_results(rows)
    complete = min(dated)[:10] <= BACKFILL_FLOOR
    with archive_connection() as connection:
        connection.execute("INSERT OR REPLACE INTO backfill_pages(offset,oldest_utc,newest_utc,result_count,collected_at_utc) VALUES (?,?,?,?,?)", (offset, min(dated), max(dated), len(rows), utc_now()))
        connection.execute("INSERT OR REPLACE INTO archive_meta(key,value) VALUES ('backfill_offset',?)", (str(offset + 50),))
        updates = {"backfill_last_success_utc": utc_now(), "backfill_last_added": str(added)}
        if added:
            updates["backfill_last_progress_utc"] = utc_now()
        connection.executemany("INSERT OR REPLACE INTO archive_meta(key,value) VALUES (?,?)", updates.items())
        if complete:
            connection.execute("INSERT OR REPLACE INTO archive_meta(key,value) VALUES ('backfill_complete','true')")
    print(json.dumps({"backfill_offset": offset + 50, "added": added, "oldest_utc": min(dated), "complete": complete}), flush=True)
    return complete


def retry_delay(error: object) -> int:
    detail = str(error or "")
    return BLOCKED_RETRY_SECONDS if "HTTP 403" in detail or "HTTP 429" in detail or "TimeoutError" in detail else POLL_SECONDS


async def backfill_batch() -> bool:
    async with source_session() as session:
        for index in range(BACKFILL_BATCH_PAGES):
            state["backfill_last_attempt_utc"] = utc_now()
            if await backfill_once(session):
                return True
            if index + 1 < BACKFILL_BATCH_PAGES:
                await asyncio.sleep(BACKFILL_PAGE_DELAY_SECONDS)
    return False


async def backfill_loop() -> None:
    await asyncio.sleep(30)
    while True:
        await wait_for_source_retry("archive")
        try:
            complete = await backfill_batch()
            state["archive_error"] = None
            if complete:
                return
        except Exception as exc:
            state["archive_error"] = repr(exc)
            print(json.dumps({"backfill_error": state["archive_error"]}), flush=True)
        delay = retry_delay(state["archive_error"]) if state["archive_error"] else BACKFILL_INTERVAL_SECONDS
        save_source_retry("archive", delay)


async def refresh() -> None:
    state["last_attempt_utc"] = utc_now()
    try:
        snapshot = await fetch_snapshot()
        previous = state.get("snapshot") or {}
        if FIXTURE_PROVIDER == "pandascore" and (snapshot.get("source") != "pandascore" or not snapshot.get("matches")
                or not pandascore.stamp(snapshot.get("model_eligible_since_utc"))
                or not pandascore.stamp(snapshot.get("fetched_at_utc"))
                or snapshot["fetched_at_utc"] < (previous.get("fetched_at_utc") or "")):
            raise ValueError("PandaScore snapshot missing or regressing")
        save_snapshot(snapshot)
        state["snapshot"] = snapshot
        state["last_error"] = (snapshot.get("source_health") or {}).get("access_error")
        state.pop("provider_retry_seconds", None)
        try:
            # A new provider must not replay already-applied legacy results.
            minimum = snapshot.get("model_eligible_since_utc") if snapshot.get("source") == "pandascore" else None
            record_results([row for row in snapshot.get("matches") or [] if not minimum or str(row.get("starts_at") or "") >= minimum])
            state["result_archive_error"] = None
        except Exception as exc:
            state["result_archive_error"] = repr(exc)
    except Exception as exc:
        state["last_error"] = repr(exc)
        if isinstance(exc, pandascore.PandaScoreAccessError):
            state["provider_retry_seconds"] = exc.retry_seconds


async def refresh_loop(app: web.Application) -> None:
    while True:
        stream = "pandascore" if FIXTURE_PROVIDER == "pandascore" else "match"
        await wait_for_source_retry(stream)
        await refresh()
        save_source_retry(stream, max(300, retry_delay(state.get("last_error")), state.get("provider_retry_seconds", 0)) if FIXTURE_PROVIDER == "pandascore" else retry_delay(state.get("last_error")))


async def on_startup(app: web.Application) -> None:
    state["snapshot"] = load_snapshot()
    archive_connection().close()
    # Start serving the last good snapshot immediately. The loop performs the
    # initial collection once, then waits between refreshes.
    app["refresh_task"] = asyncio.create_task(refresh_loop(app))
    if FIXTURE_PROVIDER == "hltv":
        if ARCHIVE_BACKFILL_ENABLED:
            app["archive_task"] = asyncio.create_task(backfill_loop())
        app["player_profile_task"] = asyncio.create_task(player_profile_refresh_loop())


async def on_cleanup(app: web.Application) -> None:
    tasks = [app.get(name) for name in ("refresh_task", "archive_task", "player_profile_task") if app.get(name)]
    for task in tasks:
        task.cancel()
    if tasks:
        await asyncio.gather(*tasks, return_exceptions=True)
    if state.get("browser_context"):
        await state.pop("browser_context").__aexit__(None, None, None)
        state.pop("browser", None)


async def health(_: web.Request) -> web.Response:
    last_good = (state["snapshot"] or {}).get("fetched_at_utc")
    try:
        stamp = datetime.fromisoformat(str(last_good).replace("Z", "+00:00"))
        age = (datetime.now(timezone.utc) - stamp).total_seconds()
        fresh = -300 <= age <= max(900, POLL_SECONDS * 3)
    except (ValueError, TypeError):
        fresh = False
    healthy = fresh and state["last_error"] is None and not state.get("result_archive_error")
    return web.json_response({
        "ok": healthy,
        "backend": "pandascore-rest" if FIXTURE_PROVIDER == "pandascore" else FETCH_BACKEND,
        "fixture_provider": FIXTURE_PROVIDER,
        "last_attempt_utc": state["last_attempt_utc"],
        "last_good_utc": last_good,
        "last_error": state["last_error"],
        "archive_error": state.get("archive_error"),
        "result_archive_error": state.get("result_archive_error"),
        "player_profile_error": state.get("player_profile_error"),
        "player_profiles_seeded": state.get("player_profiles_seeded"),
        "player_profiles_inserted": state.get("player_profiles_inserted"),
        "backfill": backfill_status(),
    }, status=200 if healthy else 503)


def backfill_status(path: Path | None = None) -> dict[str, Any]:
    meta = {}
    pages = 0
    if (path or ARCHIVE_PATH).exists():
        with archive_connection(path) as connection:
            meta = dict(connection.execute("SELECT key,value FROM archive_meta"))
            pages = connection.execute("SELECT COUNT(*) FROM backfill_pages").fetchone()[0]
    complete = meta.get("backfill_complete") == "true"
    progress = meta.get("backfill_last_progress_utc") or meta.get("backfill_last_success_utc") or state.get("backfill_last_attempt_utc")
    age = (datetime.now(timezone.utc) - datetime.fromisoformat(progress.replace("Z", "+00:00"))).total_seconds() if progress else None
    stalled = not complete and (not ARCHIVE_BACKFILL_ENABLED or (age is not None and age > 1800))
    return {"enabled": ARCHIVE_BACKFILL_ENABLED, "complete": complete, "stalled": stalled,
            "offset": int(meta.get("backfill_offset", "75")), "pages": pages, "floor": BACKFILL_FLOOR,
            "last_success_utc": meta.get("backfill_last_success_utc"), "last_progress_utc": meta.get("backfill_last_progress_utc"),
            "last_added": int(meta.get("backfill_last_added", "0")), "last_attempt_utc": state.get("backfill_last_attempt_utc"),
            "error": state.get("archive_error")}


async def snapshot(_: web.Request) -> web.Response:
    if not state["snapshot"]:
        return web.json_response({"ok": False, "error": "No good snapshot is available yet."}, status=503)
    payload = {**state["snapshot"], "source_health": {**(state["snapshot"].get("source_health") or {}), "access_error": state.get("last_error"), "last_attempt_utc": state.get("last_attempt_utc")}}
    return web.json_response(payload, headers={"Cache-Control": "no-store"})


def require_archive_token(request: web.Request) -> None:
    token = os.environ.get("ARCHIVE_BEARER_TOKEN", "")
    supplied = request.headers.get("Authorization", "")
    if not token or not hmac.compare_digest(supplied, f"Bearer {token}"):
        raise web.HTTPUnauthorized(headers={"Cache-Control": "no-store"})


async def archive(request: web.Request) -> web.Response:
    require_archive_token(request)
    return web.json_response(archive_payload(), headers={"Cache-Control": "no-store"})


def liquipedia_payload() -> dict[str, Any]:
    rows = [json.loads(line) for line in LIQUIPEDIA_ARCHIVE_PATH.read_text(encoding="utf-8").splitlines() if line.strip()] if LIQUIPEDIA_ARCHIVE_PATH.exists() else []
    state = json.loads(LIQUIPEDIA_STATE_PATH.read_text(encoding="utf-8")) if LIQUIPEDIA_STATE_PATH.exists() else {"next_index": 0}
    assets = json.loads(LIQUIPEDIA_ASSETS_PATH.read_text(encoding="utf-8")) if LIQUIPEDIA_ASSETS_PATH.exists() else {}
    return {"ok": True, "source": "Liquipedia MediaWiki API", "state": state, "matches": rows, "assets": assets}


async def liquipedia_evidence(request: web.Request) -> web.Response:
    require_archive_token(request)
    return web.json_response(liquipedia_payload(), headers={"Cache-Control": "no-store"})


async def player_profiles(request: web.Request) -> web.Response:
    require_archive_token(request)
    return web.json_response(player_profile_payload(), headers={"Cache-Control": "no-store"})


def serve() -> None:
    app = web.Application()
    app.router.add_get("/healthz", health)
    app.router.add_get("/snapshot", snapshot)
    app.router.add_get("/archive", archive)
    app.router.add_get("/liquipedia-evidence", liquipedia_evidence)
    app.router.add_get("/player-profiles", player_profiles)
    app.on_startup.append(on_startup)
    app.on_cleanup.append(on_cleanup)
    web.run_app(app, host=os.environ.get("BIND_HOST", "0.0.0.0"), port=8080)


def main() -> None:
    parser = argparse.ArgumentParser(description="Build or serve the provider-neutral StrikeSignal live snapshot.")
    parser.add_argument("--once", action="store_true", help="Fetch one snapshot, write it, and exit.")
    parser.add_argument("--output", default=str(SNAPSHOT_PATH), help="Snapshot path used by --once.")
    args = parser.parse_args()
    if args.once:
        snapshot = asyncio.run(fetch_snapshot())
        output = Path(args.output)
        save_snapshot(snapshot, output)
        print(json.dumps({
            "ok": True,
            "output": str(output),
            "matches": len(snapshot.get("matches") or []),
            "events": len(snapshot.get("events") or []),
            "source": snapshot.get("source"),
            "source_health": snapshot.get("source_health"),
        }, indent=2, sort_keys=True))
        return
    serve()


if __name__ == "__main__":
    main()
