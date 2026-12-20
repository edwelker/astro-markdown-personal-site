"""Fetch GA4 and Google Search Console data into a normalized local JSON cache."""

from __future__ import annotations

import argparse
from datetime import date, datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import re
from typing import Any
from urllib.error import URLError
from urllib.parse import quote, urlsplit
from urllib.request import Request, urlopen

from google.analytics.data_v1beta import BetaAnalyticsDataClient
from google.analytics.data_v1beta.types import (
    BatchRunReportsRequest,
    DateRange,
    Dimension,
    Filter,
    FilterExpression,
    FilterExpressionList,
    Metric,
    OrderBy,
    RunReportRequest,
)
from google.auth.transport.requests import AuthorizedSession
from google.oauth2 import service_account

DEFAULT_PROPERTY_ID = "392365637"
DEFAULT_CREDENTIALS_PATH = "~/.config/google/site-analytics-sa.json"
GSC_SITE_URL = "sc-domain:eddiewelker.com"
SCOPES = [
    "https://www.googleapis.com/auth/analytics.readonly",
    "https://www.googleapis.com/auth/webmasters.readonly",
]
CUSTOM_EVENTS = [
    "link_click",
    "profile_click",
    "recipe_tool_used",
    "gas_tool_used",
    "search_open",
    "search",
    "code_copy",
    "sports_tab_click",
    "page_not_found",
]

CACHE_DIR = Path(__file__).resolve().parent / "cache"
LATEST_CACHE_PATH = CACHE_DIR / "latest.json"
CACHE_SCHEMA_VERSION = 7
REPO_ENV_PATH = Path(__file__).resolve().parents[2] / ".env"
CONTENT_DIR = Path(__file__).resolve().parents[2] / "src" / "content"
CONTENT_COLLECTIONS = (
    ("blog", "blog", "/blog"),
    ("recipes", "recipe", "/recipes"),
)
SEARCH_SECTION_ROLLUPS = (
    {"title": "All Recipes", "url_path": "/recipes/", "category": "recipes"},
    {"title": "All Blog Posts", "url_path": "/blog/", "category": "blog"},
)
TRACKED_REFRESHES_PATH = Path(__file__).resolve().parents[1] / "ideas" / "tracked-refreshes.json"
MIN_BASELINE_AGE_DAYS = 28
NEW_PUBLISH_TRACK_WINDOW_DAYS = 60
SITE_ORIGIN = "https://eddiewelker.com"
CLOUDFLARE_GRAPHQL_URL = "https://api.cloudflare.com/client/v4/graphql"
XML_CONTENT_TYPES = {"xml", "rss", "atom"}


def load_dotenv_fallback(env_path: Path = REPO_ENV_PATH) -> dict[str, str]:
    """Read simple KEY=VALUE lines from repo .env without overriding existing process env."""
    if not env_path.exists():
        return {}
    values: dict[str, str] = {}
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        if line.startswith("export "):
            line = line[len("export ") :].strip()
        key, val = line.split("=", 1)
        values[key.strip()] = val.strip().strip('"').strip("'")
    return values


def parse_cloudflare_groups(groups: list[dict[str, Any]]) -> dict[str, Any]:
    """Aggregate Cloudflare httpRequests1dGroups rows into summary totals and daily series."""
    total_requests = 0
    page_views = 0
    unique_visitors = 0
    xml_feed_requests = 0
    html_requests = 0
    daily: list[dict[str, Any]] = []

    for row in groups:
        row_sum = row.get("sum") or {}
        row_uniq = row.get("uniq") or {}
        row_dim = row.get("dimensions") or {}
        reqs = int(row_sum.get("requests") or 0)
        pvs = int(row_sum.get("pageViews") or 0)
        uniques = int(row_uniq.get("uniques") or 0)

        total_requests += reqs
        page_views += pvs
        unique_visitors += uniques

        for ct in row_sum.get("contentTypeMap") or []:
            ct_name = str(ct.get("edgeResponseContentTypeName") or "").lower()
            ct_reqs = int(ct.get("requests") or 0)
            if ct_name in XML_CONTENT_TYPES:
                xml_feed_requests += ct_reqs
            elif ct_name == "html":
                html_requests += ct_reqs

        if row_dim.get("date"):
            daily.append(
                {
                    "date": str(row_dim["date"]),
                    "page_views": pvs,
                    "uniques": uniques,
                    "requests": reqs,
                }
            )

    return {
        "total_requests": total_requests,
        "page_views": page_views,
        "unique_visitors": unique_visitors,
        "xml_feed_requests": xml_feed_requests,
        "html_requests": html_requests,
        "daily": daily,
    }


def fetch_cloudflare_metrics(days: int) -> tuple[dict[str, Any] | None, str | None]:
    """Fetch server-side Cloudflare Zone Analytics (captures RSS & ad-blocker traffic)."""
    dotenv = load_dotenv_fallback()
    token = (os.environ.get("CLOUDFLARE_API_TOKEN") or dotenv.get("CLOUDFLARE_API_TOKEN") or "").strip()
    zone_id = (os.environ.get("CLOUDFLARE_ZONE_ID") or dotenv.get("CLOUDFLARE_ZONE_ID") or "").strip()
    if not token or not zone_id:
        return (
            None,
            "Set CLOUDFLARE_API_TOKEN (Zone -> Analytics: Read) and CLOUDFLARE_ZONE_ID in .env to pull edge traffic.",
        )

    end_day = date.today() - timedelta(days=1)
    start_day = end_day - timedelta(days=max(days - 1, 0))
    query = """
    query ($zoneTag: string!, $since: Date!, $until: Date!) {
      viewer {
        zones(filter: { zoneTag: $zoneTag }) {
          httpRequests1dGroups(
            limit: 100
            filter: { date_geq: $since, date_leq: $until }
            orderBy: [date_ASC]
          ) {
            dimensions { date }
            sum {
              requests
              pageViews
              contentTypeMap {
                edgeResponseContentTypeName
                requests
              }
            }
            uniq { uniques }
          }
        }
      }
    }
    """
    body = json.dumps(
        {
            "query": query,
            "variables": {
                "zoneTag": zone_id,
                "since": start_day.isoformat(),
                "until": end_day.isoformat(),
            },
        }
    ).encode("utf-8")
    req = Request(
        CLOUDFLARE_GRAPHQL_URL,
        data=body,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urlopen(req, timeout=15) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except (URLError, TimeoutError, json.JSONDecodeError) as exc:
        return None, f"Cloudflare Analytics fetch failed: {exc}"

    errors = payload.get("errors")
    if errors:
        msg = errors[0].get("message") if isinstance(errors[0], dict) else str(errors[0])
        return None, f"Cloudflare Analytics API error: {msg}"

    zones = ((payload.get("data") or {}).get("viewer") or {}).get("zones") or []
    if not zones:
        return None, "No Cloudflare zone data returned for CLOUDFLARE_ZONE_ID."

    groups = zones[0].get("httpRequests1dGroups") or []
    return parse_cloudflare_groups(groups), None

AI_SOURCE_HINTS = (
    "chatgpt",
    "openai",
    "perplexity",
    "claude",
    "gemini",
    "copilot",
    "you.com",
    "phind",
)
SOCIAL_SOURCE_HINTS = (
    "reddit",
    "linkedin",
    "mastodon",
    "bsky",
    "bluesky",
    "twitter",
    "t.co",
    "x.com",
    "facebook",
    "instagram",
    "threads",
    "news.ycombinator.com",
    "lobste.rs",
)


def normalize_url_path(raw_path: str) -> str:
    """Strip query strings, fragments, and trailing slashes (except root '/')."""
    text = (raw_path or "").strip()
    if not text:
        return "/"
    parsed = urlsplit(text)
    path = parsed.path or "/"
    if not path.startswith("/"):
        path = "/" + path
    path = re.sub(r"/+", "/", path)
    if len(path) > 1 and path.endswith("/"):
        path = path[:-1]
    return path


def clean_page_title(title: str) -> str:
    """Remove repetitive site-title suffixes for compact display."""
    cleaned = (title or "").strip()
    for suffix in (" | Eddie Welker", " - Eddie Welker", " | eddiewelker.com"):
        if cleaned.endswith(suffix) and len(cleaned) > len(suffix):
            cleaned = cleaned[: -len(suffix)].strip()
    return cleaned or "(untitled)"


def friendly_source_label(source_medium: str) -> tuple[str, str]:
    """Map GA4 sessionSourceMedium to (plain-English label, category)."""
    raw = (source_medium or "").strip()
    lower = raw.lower()
    if not raw or raw in ("(direct) / (none)", "(not set)"):
        return ("Direct / Bookmarks", "Direct")

    source = raw.split("/")[0].strip()
    source_lower = source.lower()

    if "organic" in lower:
        if "google" in source_lower:
            return ("Google Search", "Search")
        if "bing" in source_lower:
            return ("Bing Search", "Search")
        if "duckduckgo" in source_lower:
            return ("DuckDuckGo Search", "Search")
        if "yahoo" in source_lower:
            return ("Yahoo Search", "Search")
        if "ecosia" in source_lower:
            return ("Ecosia Search", "Search")
        return (f"{source} Search", "Search")

    if any(hint in source_lower for hint in AI_SOURCE_HINTS):
        return (source, "AI Assistants")

    if "github" in source_lower:
        return ("GitHub", "Code & Dev")

    if any(hint in source_lower for hint in SOCIAL_SOURCE_HINTS):
        label = "Hacker News" if "ycombinator" in source_lower else source
        return (label, "Social & Communities")

    if "(none)" in lower:
        return (source, "Other")

    return (source, "Referrals")


SPAM_REFERRER_SOURCES = (
    "trafficheap.cc",
    "serpcraft.online",
)


def parse_excluded_cities(raw: str) -> list[str]:
    """Parse comma-separated city names from ANALYTICS_EXCLUDE_CITIES."""
    return [city.strip() for city in (raw or "").split(",") if city.strip()]


def load_excluded_cities() -> list[str]:
    """Read optional owner/test cities to exclude from env or repo .env."""
    raw = os.environ.get("ANALYTICS_EXCLUDE_CITIES")
    if raw is None:
        raw = load_dotenv_fallback().get("ANALYTICS_EXCLUDE_CITIES", "")
    return parse_excluded_cities(raw)


def build_base_dimension_filter(
    excluded_cities: list[str] | None = None,
) -> FilterExpression:
    """Exclude known referral spam domains, local/preview hostnames, and configured cities."""
    excluded_hosts = [
        FilterExpression(
            not_expression=FilterExpression(
                filter=Filter(
                    field_name="hostName",
                    string_filter=Filter.StringFilter(
                        match_type=Filter.StringFilter.MatchType.CONTAINS,
                        value=host_fragment,
                    ),
                )
            )
        )
        for host_fragment in ("localhost", "127.0.0.1", ".pages.dev", ".workers.dev")
    ]
    excluded_spam = [
        FilterExpression(
            not_expression=FilterExpression(
                filter=Filter(
                    field_name="sessionSource",
                    string_filter=Filter.StringFilter(
                        match_type=Filter.StringFilter.MatchType.CONTAINS,
                        value=spam_source,
                    ),
                )
            )
        )
        for spam_source in SPAM_REFERRER_SOURCES
    ]
    city_filters = [
        FilterExpression(
            not_expression=FilterExpression(
                filter=Filter(
                    field_name="city",
                    string_filter=Filter.StringFilter(
                        match_type=Filter.StringFilter.MatchType.EXACT,
                        value=city,
                        case_sensitive=False,
                    ),
                )
            )
        )
        for city in (excluded_cities or [])
    ]
    return FilterExpression(
        and_group=FilterExpressionList(
            expressions=[*excluded_spam, *excluded_hosts, *city_filters]
        )
    )


def _metric_int(row: Any, index: int) -> int:
    return int(float(row.metric_values[index].value or 0))


def _metric_float(row: Any, index: int) -> float:
    return float(row.metric_values[index].value or 0.0)


def _date_range_label(row: Any) -> str:
    # GA4 labels multiple DateRanges as "date_range_0", "date_range_1" in the last dimension
    # when multiple DateRanges are requested.
    if not row.dimension_values:
        return "date_range_0"
    last_val = row.dimension_values[-1].value
    if last_val in ("date_range_0", "date_range_1"):
        return last_val
    return "date_range_0"


def merge_page_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Normalize page paths and merge duplicate rows across query strings/slashes."""
    merged: dict[str, dict[str, Any]] = {}
    for row in rows:
        norm_path = normalize_url_path(row["page_path"])
        entry = merged.setdefault(
            norm_path,
            {
                "path": norm_path,
                "title": clean_page_title(row.get("page_title", "")),
                "_best_views": -1,
                "views": 0,
                "users": 0,
                "sessions": 0,
                "engaged_sessions": 0,
                "engagement_seconds": 0.0,
                "prior_views": 0,
                "prior_users": 0,
                "prior_sessions": 0,
                "prior_engaged_sessions": 0,
            },
        )
        if row.get("views", 0) > entry["_best_views"] and row.get("page_title"):
            candidate = clean_page_title(row["page_title"])
            if candidate != "(untitled)":
                entry["title"] = candidate
                entry["_best_views"] = row["views"]

        entry["views"] += row.get("views", 0)
        entry["users"] += row.get("users", 0)
        entry["sessions"] += row.get("sessions", 0)
        entry["engaged_sessions"] += row.get("engaged_sessions", 0)
        entry["engagement_seconds"] += row.get("engagement_seconds", 0.0)
        entry["prior_views"] += row.get("prior_views", 0)
        entry["prior_users"] += row.get("prior_users", 0)
        entry["prior_sessions"] += row.get("prior_sessions", 0)
        entry["prior_engaged_sessions"] += row.get("prior_engaged_sessions", 0)

    result = []
    for item in merged.values():
        item.pop("_best_views", None)
        sessions = item["sessions"]
        item["avg_engagement_seconds"] = (
            round(item["engagement_seconds"] / sessions, 1) if sessions > 0 else 0.0
        )
        item["engagement_seconds"] = round(item["engagement_seconds"], 1)
        result.append(item)

    result.sort(key=lambda r: (r["views"], r["engagement_seconds"]), reverse=True)
    return result


def merge_referrer_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Group sessionSourceMedium rows into plain-English referrer entries."""
    merged: dict[str, dict[str, Any]] = {}
    for row in rows:
        label, category = friendly_source_label(row["source_medium"])
        entry = merged.setdefault(
            label,
            {
                "label": label,
                "category": category,
                "raw_sources": [],
                "sessions": 0,
                "engaged_sessions": 0,
                "users": 0,
                "views": 0,
                "engagement_seconds": 0.0,
                "prior_sessions": 0,
                "prior_engaged_sessions": 0,
                "prior_users": 0,
            },
        )
        raw = row["source_medium"]
        if raw and raw not in entry["raw_sources"]:
            entry["raw_sources"].append(raw)
        entry["sessions"] += row.get("sessions", 0)
        entry["engaged_sessions"] += row.get("engaged_sessions", 0)
        entry["users"] += row.get("users", 0)
        entry["views"] += row.get("views", 0)
        entry["engagement_seconds"] += row.get("engagement_seconds", 0.0)
        entry["prior_sessions"] += row.get("prior_sessions", 0)
        entry["prior_engaged_sessions"] += row.get("prior_engaged_sessions", 0)
        entry["prior_users"] += row.get("prior_users", 0)

    result = list(merged.values())
    for item in result:
        item["engagement_seconds"] = round(item["engagement_seconds"], 1)
    result.sort(key=lambda r: (r["sessions"], r["users"]), reverse=True)
    return result


def _clean_dim(value: str | None) -> str:
    cleaned = (value or "").strip()
    return "" if cleaned in ("", "(not set)") else cleaned


def _normalize_link_target(raw_url: str | None) -> str:
    """Keep external/mailto/tel URLs intact; normalize site-relative paths."""
    cleaned = _clean_dim(raw_url)
    if not cleaned:
        return ""
    if cleaned.lower().startswith(("http://", "https://", "mailto:", "tel:")):
        return cleaned
    parsed = urlsplit(cleaned)
    path = normalize_url_path(parsed.path or "/")
    return f"{path}#{parsed.fragment}" if parsed.fragment else path


def _build_event_detail(row: dict[str, Any]) -> dict[str, Any]:
    event = str(row.get("event") or "")
    raw_page = _clean_dim(row.get("page_path"))
    from_url = normalize_url_path(raw_page) if raw_page else ""
    to_url = _normalize_link_target(row.get("link_url"))
    location = _clean_dim(row.get("click_location"))
    count = int(row.get("count") or 0)

    if event == "link_click":
        if from_url and to_url:
            base = f"{from_url} -> {to_url}"
        else:
            base = to_url or from_url or "(no detail)"
        detail = f"{base} ({location})" if location and base != "(no detail)" else base
        return {
            "event": event,
            "detail": detail,
            "from_url": from_url,
            "to_url": to_url,
            "location": location,
            "count": count,
        }

    parts = [
        cleaned
        for key in ("profile_platform", "recipe_slug", "gas_region", "tool_action", "missing_path")
        if (cleaned := _clean_dim(row.get(key)))
    ]
    if event == "profile_click" and location and location not in parts:
        parts.append(location)
    detail = " / ".join(parts) if parts else (from_url or "(no detail)")
    record: dict[str, Any] = {"event": event, "detail": detail, "count": count}
    if to_url:
        record["from_url"] = from_url
        record["to_url"] = to_url
        record["location"] = location
    return record


def merge_custom_event_details(raw_rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Normalize custom event detail rows and merge duplicates caused by '' vs '(not set)'."""
    merged: dict[tuple[str, str, str, str, str], dict[str, Any]] = {}
    for raw in raw_rows:
        item = _build_event_detail(raw)
        key = (
            item["event"],
            item["detail"],
            item.get("from_url", ""),
            item.get("to_url", ""),
            item.get("location", ""),
        )
        if key in merged:
            merged[key]["count"] += item["count"]
        else:
            merged[key] = item

    result = list(merged.values())
    result.sort(key=lambda r: (-r["count"], r["event"], r["detail"]))
    return result


def compute_tracked_fingerprint(
    tracked_path: Path = TRACKED_REFRESHES_PATH,
    content_dir: Path = CONTENT_DIR,
    today: date | None = None,
) -> str:
    """Hash discovered tracked experiments so edits auto-invalidate same-day cache."""
    entries = discover_tracked_experiments(
        tracked_path=tracked_path,
        content_dir=content_dir,
        today=today,
    )
    canonical = json.dumps(entries, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:16]


def should_use_cache(
    cache_path: Path,
    days: int,
    refresh: bool,
    today: date | None = None,
    tracked_fingerprint: str | None = None,
) -> bool:
    """Return True if today's cached JSON for the requested window can be reused."""
    if refresh or not cache_path.exists():
        return False
    try:
        payload = json.loads(cache_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return False

    current_day = (today or date.today()).isoformat()
    meta = payload.get("meta", {})
    fingerprint_ok = (
        tracked_fingerprint is None
        or meta.get("tracked_fingerprint") == tracked_fingerprint
    )
    return (
        meta.get("days") == days
        and meta.get("cache_date") == current_day
        and meta.get("schema_version") == CACHE_SCHEMA_VERSION
        and fingerprint_ok
    )


def fetch_gsc_queries(credentials: service_account.Credentials, days: int) -> tuple[list[dict[str, Any]], str | None]:
    """Fetch top Google Search Console queries for the requested window."""
    try:
        session = AuthorizedSession(credentials)
        end_dt = date.today() - timedelta(days=1)
        start_dt = end_dt - timedelta(days=max(days - 1, 1))
        encoded_site = quote(GSC_SITE_URL, safe="")
        url = f"https://www.googleapis.com/webmasters/v3/sites/{encoded_site}/searchAnalytics/query"
        resp = session.post(
            url,
            json={
                "startDate": start_dt.isoformat(),
                "endDate": end_dt.isoformat(),
                "dimensions": ["query"],
                "rowLimit": 20,
            },
            timeout=20,
        )
        resp.raise_for_status()
        data = resp.json()
        queries = [
            {
                "query": row["keys"][0],
                "clicks": int(row.get("clicks", 0)),
                "impressions": int(row.get("impressions", 0)),
                "ctr_pct": round(float(row.get("ctr", 0.0)) * 100, 1),
                "position": round(float(row.get("position", 0.0)), 1),
            }
            for row in data.get("rows", [])
            if row.get("keys")
        ]
        return queries, None
    except Exception as exc:  # noqa: BLE001
        return [], str(exc)


def _normalize_experiment_path(raw_path: Any) -> str:
    trimmed = str(raw_path or "").strip()
    if not trimmed:
        return ""
    if not trimmed.startswith("/"):
        trimmed = f"/{trimmed}"
    if not trimmed.endswith("/"):
        trimmed = f"{trimmed}/"
    return trimmed


def _extract_iso_date(raw_value: Any) -> str | None:
    candidate = str(raw_value or "").strip()[:10]
    if not candidate:
        return None
    try:
        date.fromisoformat(candidate)
    except ValueError:
        return None
    return candidate


def _unquote_yaml_scalar(value: str) -> str:
    stripped = value.strip()
    if len(stripped) >= 2 and stripped[0] == '"' and stripped[-1] == '"':
        try:
            decoded = json.loads(stripped)
            if isinstance(decoded, str):
                return decoded
        except json.JSONDecodeError:
            pass
        return stripped[1:-1].replace('\\"', '"').replace("\\\\", "\\")
    if len(stripped) >= 2 and stripped[0] == "'" and stripped[-1] == "'":
        return stripped[1:-1].replace("''", "'")
    return stripped


def _parse_frontmatter(text: str) -> dict[str, str]:
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        return {}
    fields: dict[str, str] = {}
    for line in lines[1:]:
        if line.strip() == "---":
            return fields
        match = re.match(r"^([A-Za-z][A-Za-z0-9_]*)\s*:\s*(.*)$", line)
        if match:
            fields[match.group(1)] = _unquote_yaml_scalar(match.group(2))
    return {}


def _is_within_initial_window(
    published_date: str | None,
    updated_date: str,
    min_days: int = MIN_BASELINE_AGE_DAYS,
) -> bool:
    if not published_date:
        return False
    try:
        return (date.fromisoformat(updated_date) - date.fromisoformat(published_date)).days < min_days
    except ValueError:
        return False


def _resolve_content_tracking(
    published_date: str | None,
    updated_date: str | None,
    item_type: str,
    today: date,
) -> tuple[str, str] | None:
    """Return (tracked_date, note) for mature edits or recently published posts."""
    if updated_date and not _is_within_initial_window(published_date, updated_date):
        return updated_date, ""
    if not published_date:
        return None
    try:
        age_days = (today - date.fromisoformat(published_date)).days
    except ValueError:
        return None
    if 0 <= age_days <= NEW_PUBLISH_TRACK_WINDOW_DAYS:
        label = "New recipe published" if item_type == "recipe" else "New post published"
        return published_date, label
    return None


def _parse_content_file(
    md_path: Path,
    root: Path,
    item_type: str,
    url_prefix: str,
    today: date | None = None,
) -> dict[str, Any] | None:
    fields = _parse_frontmatter(md_path.read_text(encoding="utf-8"))
    if fields.get("draft", "").lower() == "true":
        return None
    published_date = _extract_iso_date(fields.get("date"))
    updated_date = _extract_iso_date(fields.get("updatedDate"))
    resolved = _resolve_content_tracking(
        published_date, updated_date, item_type, today or date.today()
    )
    if not resolved:
        return None
    tracked_date, note = resolved
    rel_slug = re.sub(r"\.(md|mdx)$", "", md_path.relative_to(root).as_posix(), flags=re.I)
    slug = fields.get("slug", "").strip() or rel_slug
    url_path = _normalize_experiment_path(f"{url_prefix}/{slug}")
    if not url_path:
        return None
    return {
        "type": item_type,
        "title": fields.get("title") or slug,
        "url_path": url_path,
        "updated_date": tracked_date,
        "note": note,
        "baseline": None,
    }


def scan_content_refreshes(
    content_dir: Path = CONTENT_DIR,
    today: date | None = None,
) -> list[dict[str, Any]]:
    """Scan published blog and recipe Markdown files for mature updates or recent publishes."""
    effective_today = today or date.today()
    entries: list[dict[str, Any]] = []
    for subdir, item_type, url_prefix in CONTENT_COLLECTIONS:
        root = content_dir / subdir
        if not root.exists():
            continue
        for md_path in sorted(root.rglob("*")):
            if md_path.is_file() and md_path.suffix.lower() in {".md", ".mdx"}:
                entry = _parse_content_file(
                    md_path, root, item_type, url_prefix, today=effective_today
                )
                if entry:
                    entries.append(entry)
    entries.sort(key=lambda e: (e["updated_date"], e["url_path"]), reverse=True)
    return entries


def _upsert_experiment(
    by_path: dict[str, dict[str, Any]],
    entry: dict[str, Any],
    *,
    replace_on_tie: bool,
) -> None:
    url_path = _normalize_experiment_path(entry.get("url_path"))
    updated_date = _extract_iso_date(entry.get("updated_date"))
    if not url_path or not updated_date:
        return
    existing = by_path.get(url_path)
    is_newer = not existing or (
        updated_date >= existing["updated_date"]
        if replace_on_tie
        else updated_date > existing["updated_date"]
    )
    if is_newer:
        by_path[url_path] = {**entry, "url_path": url_path, "updated_date": updated_date}


def _is_within_tracked_window(
    tracked_date: str,
    scanned_date: str,
    window_days: int = MIN_BASELINE_AGE_DAYS,
) -> bool:
    """Return True if a scanned edit falls inside an explicit experiment's post window."""
    try:
        delta = (date.fromisoformat(scanned_date) - date.fromisoformat(tracked_date)).days
    except ValueError:
        return False
    return 0 <= delta <= window_days


def merge_tracked_experiments(
    scanned: list[dict[str, Any]], tracked: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """Merge Markdown updatedDate entries with tracked-refreshes.json.

    Preserves explicit tracked experiments (and their saved baselines) against minor
    Markdown follow-up edits within their 28-day post window.
    """
    by_path: dict[str, dict[str, Any]] = {}
    for entry in tracked:
        _upsert_experiment(by_path, entry, replace_on_tie=True)
    tracked_paths = set(by_path)
    for entry in scanned:
        url_path = _normalize_experiment_path(entry.get("url_path"))
        updated_date = _extract_iso_date(entry.get("updated_date"))
        if (
            url_path in tracked_paths
            and updated_date
            and _is_within_tracked_window(by_path[url_path]["updated_date"], updated_date)
        ):
            continue
        _upsert_experiment(by_path, entry, replace_on_tie=False)

    merged = list(by_path.values())
    merged.sort(key=lambda e: (e["updated_date"], e["url_path"]), reverse=True)
    return merged


def load_tracked_experiments(path: Path = TRACKED_REFRESHES_PATH) -> list[dict[str, Any]]:
    """Load tracked search/content experiments from ops/ideas/tracked-refreshes.json."""
    if not path.exists():
        return []
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    if not isinstance(raw, list):
        return []

    entries: list[dict[str, Any]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        url_path = _normalize_experiment_path(item.get("urlPath"))
        raw_date = _extract_iso_date(item.get("updatedDate"))
        if not url_path or not raw_date:
            continue
        entries.append(
            {
                "type": str(item.get("type") or "page"),
                "title": str(item.get("title") or url_path),
                "url_path": url_path,
                "match": "prefix" if item.get("match") == "prefix" else "exact",
                "updated_date": raw_date,
                "note": str(item.get("note") or ""),
                "baseline": item.get("baseline") if isinstance(item.get("baseline"), dict) else None,
            }
        )
    entries.sort(key=lambda e: (e["updated_date"], e["url_path"]), reverse=True)
    return entries


def discover_tracked_experiments(
    tracked_path: Path = TRACKED_REFRESHES_PATH,
    content_dir: Path = CONTENT_DIR,
    today: date | None = None,
) -> list[dict[str, Any]]:
    """Combine published Markdown dates/updates with tracked-refreshes.json."""
    return merge_tracked_experiments(
        scan_content_refreshes(content_dir, today=today),
        load_tracked_experiments(tracked_path),
    )


def compute_experiment_windows(
    updated_date_str: str, today: date | None = None, max_days: int = 28
) -> dict[str, Any]:
    """Compute symmetric pre/post GSC comparison windows around an update date."""
    updated = date.fromisoformat(updated_date_str[:10])
    latest_complete_day = (today or date.today()) - timedelta(days=1)
    elapsed_days = (latest_complete_day - updated).days

    if elapsed_days < 1:
        return {
            "status": "pending",
            "window_days": 0,
            "target_days": max_days,
            "pre_start": (updated - timedelta(days=max_days)).isoformat(),
            "pre_end": (updated - timedelta(days=1)).isoformat(),
            "post_start": None,
            "post_end": None,
        }

    window_days = min(elapsed_days, max_days)
    return {
        "status": "complete" if window_days >= max_days else "early",
        "window_days": window_days,
        "target_days": max_days,
        "pre_start": (updated - timedelta(days=window_days)).isoformat(),
        "pre_end": (updated - timedelta(days=1)).isoformat(),
        "post_start": (updated + timedelta(days=1)).isoformat(),
        "post_end": (updated + timedelta(days=window_days)).isoformat(),
    }


def _summarize_gsc_page_row(row: dict[str, Any] | None) -> dict[str, Any]:
    if not row:
        return {"clicks": 0, "impressions": 0, "ctr_pct": 0.0, "position": None}
    pos = row.get("position")
    return {
        "clicks": int(row.get("clicks", 0)),
        "impressions": int(row.get("impressions", 0)),
        "ctr_pct": round(float(row.get("ctr", 0.0)) * 100, 2),
        "position": round(float(pos), 1) if pos else None,
    }


def _query_gsc_pages_in_window(
    session: AuthorizedSession,
    gsc_url: str,
    start_date: str,
    end_date: str,
    row_limit: int = 1000,
) -> dict[str, dict[str, Any]]:
    resp = session.post(
        gsc_url,
        json={
            "startDate": start_date,
            "endDate": end_date,
            "dataState": "all",
            "dimensions": ["page"],
            "rowLimit": row_limit,
        },
        timeout=20,
    )
    resp.raise_for_status()
    rows = resp.json().get("rows") or []
    return {
        row["keys"][0]: _summarize_gsc_page_row(row)
        for row in rows
        if row.get("keys")
    }


def aggregate_gsc_page_metrics(
    pages_by_url: dict[str, dict[str, Any]],
    url_prefix: str,
) -> dict[str, Any]:
    """Sum clicks/impressions and compute weighted CTR/position across all URLs matching a prefix."""
    clicks = 0
    impressions = 0
    weighted_pos = 0.0
    weighted_imp = 0

    for url, metrics in pages_by_url.items():
        if not url.startswith(url_prefix):
            continue
        row_imp = int(metrics.get("impressions", 0))
        clicks += int(metrics.get("clicks", 0))
        impressions += row_imp
        pos = metrics.get("position")
        if pos is not None and row_imp > 0:
            weighted_pos += float(pos) * row_imp
            weighted_imp += row_imp

    return {
        "clicks": clicks,
        "impressions": impressions,
        "ctr_pct": round((clicks / impressions) * 100, 2) if impressions > 0 else 0.0,
        "position": round(weighted_pos / weighted_imp, 1) if weighted_imp > 0 else None,
    }


def fetch_search_section_rollups(
    credentials: service_account.Credentials,
    today: date | None = None,
    window_days: int = 28,
    sections: tuple[dict[str, str], ...] = SEARCH_SECTION_ROLLUPS,
) -> tuple[list[dict[str, Any]], str | None]:
    """Fetch rolling 28d vs. prior 28d GSC totals for major site sections (/recipes/*, /blog/*)."""
    try:
        session = AuthorizedSession(credentials)
        encoded_site = quote(GSC_SITE_URL, safe="")
        gsc_url = f"https://www.googleapis.com/webmasters/v3/sites/{encoded_site}/searchAnalytics/query"

        post_end = (today or date.today()) - timedelta(days=1)
        post_start = post_end - timedelta(days=window_days - 1)
        pre_end = post_start - timedelta(days=1)
        pre_start = pre_end - timedelta(days=window_days - 1)

        pre_pages = _query_gsc_pages_in_window(
            session, gsc_url, pre_start.isoformat(), pre_end.isoformat()
        )
        post_pages = _query_gsc_pages_in_window(
            session, gsc_url, post_start.isoformat(), post_end.isoformat()
        )

        rollups = [
            {
                "title": section["title"],
                "url_path": section["url_path"],
                "category": section["category"],
                "match": "prefix",
                "window_days": window_days,
                "pre_start": pre_start.isoformat(),
                "pre_end": pre_end.isoformat(),
                "post_start": post_start.isoformat(),
                "post_end": post_end.isoformat(),
                "pre": aggregate_gsc_page_metrics(
                    pre_pages, f"{SITE_ORIGIN}{section['url_path']}"
                ),
                "post": aggregate_gsc_page_metrics(
                    post_pages, f"{SITE_ORIGIN}{section['url_path']}"
                ),
            }
            for section in sections
        ]
        return rollups, None
    except Exception as exc:  # noqa: BLE001
        return [], str(exc)


def fetch_tracked_experiments(
    credentials: service_account.Credentials,
    experiments: list[dict[str, Any]] | None = None,
    today: date | None = None,
) -> tuple[list[dict[str, Any]], str | None]:
    """Fetch symmetric before/after GSC metrics for each tracked search experiment."""
    entries = discover_tracked_experiments() if experiments is None else experiments
    if not entries:
        return [], None

    try:
        session = AuthorizedSession(credentials)
        encoded_site = quote(GSC_SITE_URL, safe="")
        gsc_url = f"https://www.googleapis.com/webmasters/v3/sites/{encoded_site}/searchAnalytics/query"
        window_cache: dict[tuple[str, str], dict[str, dict[str, Any]]] = {}
        empty_metrics = _summarize_gsc_page_row(None)
        results: list[dict[str, Any]] = []

        for entry in entries:
            windows = compute_experiment_windows(entry["updated_date"], today=today)
            if windows["status"] == "pending":
                pre_metrics = None
                post_metrics = None
            else:
                full_url = f"{SITE_ORIGIN}{entry['url_path']}"
                pre_key = (windows["pre_start"], windows["pre_end"])
                post_key = (windows["post_start"], windows["post_end"])
                if pre_key not in window_cache:
                    window_cache[pre_key] = _query_gsc_pages_in_window(
                        session, gsc_url, pre_key[0], pre_key[1]
                    )
                if post_key not in window_cache:
                    window_cache[post_key] = _query_gsc_pages_in_window(
                        session, gsc_url, post_key[0], post_key[1]
                    )
                if entry.get("match") == "prefix":
                    pre_metrics = aggregate_gsc_page_metrics(window_cache[pre_key], full_url)
                    post_metrics = aggregate_gsc_page_metrics(window_cache[post_key], full_url)
                else:
                    pre_metrics = window_cache[pre_key].get(full_url, empty_metrics)
                    post_metrics = window_cache[post_key].get(full_url, empty_metrics)

            results.append(
                {
                    **entry,
                    **windows,
                    "pre": pre_metrics,
                    "post": post_metrics,
                }
            )
        return results, None
    except Exception as exc:  # noqa: BLE001
        return [], str(exc)


def fetch_all_data(property_id: str, credentials_path: Path, days: int) -> dict[str, Any]:
    """Query GA4 Data API v1beta and GSC, returning normalized dashboard JSON."""
    if not credentials_path.exists():
        raise FileNotFoundError(
            f"Google service account JSON not found at {credentials_path}. "
            "Set GOOGLE_APPLICATION_CREDENTIALS or place the key there."
        )

    credentials = service_account.Credentials.from_service_account_file(
        str(credentials_path), scopes=SCOPES
    )
    client = BetaAnalyticsDataClient(credentials=credentials)
    property_name = f"properties/{property_id}"
    base_filter = build_base_dimension_filter(load_excluded_cities())

    current_range = DateRange(start_date=f"{max(days - 1, 0)}daysAgo", end_date="today")
    prior_range = DateRange(start_date=f"{days * 2 - 1}daysAgo", end_date=f"{days}daysAgo")

    # Batch 1: totals, daily series, top pages, top referrers, countries
    batch_1 = client.batch_run_reports(
        BatchRunReportsRequest(
            property=property_name,
            requests=[
                # 0: Period totals (current + prior)
                RunReportRequest(
                    date_ranges=[current_range, prior_range],
                    metrics=[
                        Metric(name="screenPageViews"),
                        Metric(name="activeUsers"),
                        Metric(name="sessions"),
                        Metric(name="userEngagementDuration"),
                        Metric(name="engagedSessions"),
                    ],
                    dimension_filter=base_filter,
                ),
                # 1: Daily traffic (current period)
                RunReportRequest(
                    date_ranges=[current_range],
                    dimensions=[Dimension(name="date")],
                    metrics=[
                        Metric(name="screenPageViews"),
                        Metric(name="activeUsers"),
                        Metric(name="sessions"),
                        Metric(name="engagedSessions"),
                    ],
                    dimension_filter=base_filter,
                    order_bys=[OrderBy(dimension=OrderBy.DimensionOrderBy(dimension_name="date"))],
                ),
                # 2: Top pages (current + prior)
                RunReportRequest(
                    date_ranges=[current_range, prior_range],
                    dimensions=[Dimension(name="pagePath"), Dimension(name="pageTitle")],
                    metrics=[
                        Metric(name="screenPageViews"),
                        Metric(name="activeUsers"),
                        Metric(name="sessions"),
                        Metric(name="userEngagementDuration"),
                        Metric(name="engagedSessions"),
                    ],
                    dimension_filter=base_filter,
                    order_bys=[OrderBy(metric=OrderBy.MetricOrderBy(metric_name="screenPageViews"), desc=True)],
                    limit=200,
                ),
                # 3: Top referrers (current + prior)
                RunReportRequest(
                    date_ranges=[current_range, prior_range],
                    dimensions=[Dimension(name="sessionSourceMedium")],
                    metrics=[
                        Metric(name="sessions"),
                        Metric(name="activeUsers"),
                        Metric(name="screenPageViews"),
                        Metric(name="userEngagementDuration"),
                        Metric(name="engagedSessions"),
                    ],
                    dimension_filter=base_filter,
                    order_bys=[OrderBy(metric=OrderBy.MetricOrderBy(metric_name="sessions"), desc=True)],
                    limit=50,
                ),
                # 4: Countries
                RunReportRequest(
                    date_ranges=[current_range],
                    dimensions=[Dimension(name="country")],
                    metrics=[
                        Metric(name="activeUsers"),
                        Metric(name="sessions"),
                        Metric(name="screenPageViews"),
                        Metric(name="engagedSessions"),
                    ],
                    dimension_filter=base_filter,
                    order_bys=[OrderBy(metric=OrderBy.MetricOrderBy(metric_name="activeUsers"), desc=True)],
                    limit=20,
                ),
            ],
        )
    )

    # Batch 2: cities + custom event counts + custom event details + link_click details
    custom_event_filter = FilterExpression(
        and_group=FilterExpressionList(
            expressions=[
                base_filter,
                FilterExpression(
                    filter=Filter(
                        field_name="eventName",
                        in_list_filter=Filter.InListFilter(values=CUSTOM_EVENTS),
                    )
                ),
            ]
        )
    )
    non_link_event_filter = FilterExpression(
        and_group=FilterExpressionList(
            expressions=[
                base_filter,
                FilterExpression(
                    filter=Filter(
                        field_name="eventName",
                        in_list_filter=Filter.InListFilter(
                            values=[e for e in CUSTOM_EVENTS if e != "link_click"]
                        ),
                    )
                ),
            ]
        )
    )
    link_click_filter = FilterExpression(
        and_group=FilterExpressionList(
            expressions=[
                base_filter,
                FilterExpression(
                    filter=Filter(
                        field_name="eventName",
                        string_filter=Filter.StringFilter(
                            match_type=Filter.StringFilter.MatchType.EXACT,
                            value="link_click",
                        ),
                    )
                ),
            ]
        )
    )
    batch_2 = client.batch_run_reports(
        BatchRunReportsRequest(
            property=property_name,
            requests=[
                # 0: Cities
                RunReportRequest(
                    date_ranges=[current_range],
                    dimensions=[Dimension(name="city"), Dimension(name="country")],
                    metrics=[
                        Metric(name="activeUsers"),
                        Metric(name="sessions"),
                        Metric(name="screenPageViews"),
                        Metric(name="engagedSessions"),
                    ],
                    dimension_filter=base_filter,
                    order_bys=[OrderBy(metric=OrderBy.MetricOrderBy(metric_name="activeUsers"), desc=True)],
                    limit=25,
                ),
                # 1: Custom event totals
                RunReportRequest(
                    date_ranges=[current_range],
                    dimensions=[Dimension(name="eventName")],
                    metrics=[Metric(name="eventCount")],
                    dimension_filter=custom_event_filter,
                    order_bys=[OrderBy(metric=OrderBy.MetricOrderBy(metric_name="eventCount"), desc=True)],
                ),
                # 2: Non-link custom event parameter details (keeps total dimensions <= 9 with base_filter)
                RunReportRequest(
                    date_ranges=[current_range],
                    dimensions=[
                        Dimension(name="eventName"),
                        Dimension(name="customEvent:profile_platform"),
                        Dimension(name="customEvent:recipe_slug"),
                        Dimension(name="customEvent:gas_region"),
                        Dimension(name="customEvent:tool_action"),
                        Dimension(name="customEvent:missing_path"),
                    ],
                    metrics=[Metric(name="eventCount")],
                    dimension_filter=non_link_event_filter,
                    order_bys=[OrderBy(metric=OrderBy.MetricOrderBy(metric_name="eventCount"), desc=True)],
                    limit=40,
                ),
                # 3: Link click start/destination URLs and section
                RunReportRequest(
                    date_ranges=[current_range],
                    dimensions=[
                        Dimension(name="pagePath"),
                        Dimension(name="linkUrl"),
                        Dimension(name="customEvent:click_location"),
                    ],
                    metrics=[Metric(name="eventCount")],
                    dimension_filter=link_click_filter,
                    order_bys=[OrderBy(metric=OrderBy.MetricOrderBy(metric_name="eventCount"), desc=True)],
                    limit=40,
                ),
            ],
        )
    )

    r_totals, r_daily, r_pages, r_refs, r_countries = batch_1.reports
    r_cities, r_events, r_event_details, r_link_clicks = batch_2.reports

    # Parse period totals
    totals_current = {"views": 0, "users": 0, "sessions": 0, "engaged_sessions": 0, "engagement_seconds": 0.0}
    totals_prior = {"views": 0, "users": 0, "sessions": 0, "engaged_sessions": 0, "engagement_seconds": 0.0}
    for row in r_totals.rows:
        target = totals_prior if _date_range_label(row) == "date_range_1" else totals_current
        target["views"] = _metric_int(row, 0)
        target["users"] = _metric_int(row, 1)
        target["sessions"] = _metric_int(row, 2)
        target["engagement_seconds"] = round(_metric_float(row, 3), 1)
        target["engaged_sessions"] = _metric_int(row, 4)

    # Parse daily traffic
    daily = []
    for row in r_daily.rows:
        raw_date = row.dimension_values[0].value
        iso_date = f"{raw_date[:4]}-{raw_date[4:6]}-{raw_date[6:8]}" if len(raw_date) == 8 else raw_date
        daily.append(
            {
                "date": iso_date,
                "views": _metric_int(row, 0),
                "users": _metric_int(row, 1),
                "sessions": _metric_int(row, 2),
                "engaged_sessions": _metric_int(row, 3),
            }
        )

    # Parse pages (current + prior)
    raw_pages = []
    for row in r_pages.rows:
        is_prior = _date_range_label(row) == "date_range_1"
        views = _metric_int(row, 0)
        users = _metric_int(row, 1)
        sessions = _metric_int(row, 2)
        eng = _metric_float(row, 3)
        engaged_sessions = _metric_int(row, 4)
        raw_pages.append(
            {
                "page_path": row.dimension_values[0].value,
                "page_title": row.dimension_values[1].value,
                "views": 0 if is_prior else views,
                "users": 0 if is_prior else users,
                "sessions": 0 if is_prior else sessions,
                "engaged_sessions": 0 if is_prior else engaged_sessions,
                "engagement_seconds": 0.0 if is_prior else eng,
                "prior_views": views if is_prior else 0,
                "prior_users": users if is_prior else 0,
                "prior_sessions": sessions if is_prior else 0,
                "prior_engaged_sessions": engaged_sessions if is_prior else 0,
            }
        )
    pages = merge_page_rows(raw_pages)

    # Parse referrers (current + prior)
    raw_refs = []
    for row in r_refs.rows:
        is_prior = _date_range_label(row) == "date_range_1"
        sessions = _metric_int(row, 0)
        users = _metric_int(row, 1)
        views = _metric_int(row, 2)
        eng = _metric_float(row, 3)
        engaged_sessions = _metric_int(row, 4)
        raw_refs.append(
            {
                "source_medium": row.dimension_values[0].value,
                "sessions": 0 if is_prior else sessions,
                "engaged_sessions": 0 if is_prior else engaged_sessions,
                "users": 0 if is_prior else users,
                "views": 0 if is_prior else views,
                "engagement_seconds": 0.0 if is_prior else eng,
                "prior_sessions": sessions if is_prior else 0,
                "prior_engaged_sessions": engaged_sessions if is_prior else 0,
                "prior_users": users if is_prior else 0,
            }
        )
    referrers = merge_referrer_rows(raw_refs)

    # Parse geography
    countries = [
        {
            "country": row.dimension_values[0].value or "(not set)",
            "users": _metric_int(row, 0),
            "sessions": _metric_int(row, 1),
            "views": _metric_int(row, 2),
            "engaged_sessions": _metric_int(row, 3),
        }
        for row in r_countries.rows
        if row.dimension_values[0].value not in ("", "(not set)")
    ]
    cities = [
        {
            "city": row.dimension_values[0].value,
            "country": row.dimension_values[1].value,
            "users": _metric_int(row, 0),
            "sessions": _metric_int(row, 1),
            "views": _metric_int(row, 2),
            "engaged_sessions": _metric_int(row, 3),
        }
        for row in r_cities.rows
        if row.dimension_values[0].value not in ("", "(not set)")
    ]

    # Parse custom events
    event_totals = {name: 0 for name in CUSTOM_EVENTS}
    for row in r_events.rows:
        event_totals[row.dimension_values[0].value] = _metric_int(row, 0)

    raw_event_details = []
    for row in r_event_details.rows:
        vals = [dv.value for dv in row.dimension_values]
        name, profile_platform, recipe_slug, gas_region, tool_action, missing_path = vals
        raw_event_details.append(
            {
                "event": name,
                "profile_platform": profile_platform,
                "recipe_slug": recipe_slug,
                "gas_region": gas_region,
                "tool_action": tool_action,
                "missing_path": missing_path,
                "count": _metric_int(row, 0),
            }
        )
    for row in r_link_clicks.rows:
        page_path, link_url, click_location = [dv.value for dv in row.dimension_values]
        raw_event_details.append(
            {
                "event": "link_click",
                "page_path": page_path,
                "link_url": link_url,
                "click_location": click_location,
                "count": _metric_int(row, 0),
            }
        )
    event_details = merge_custom_event_details(raw_event_details)

    gsc_queries, gsc_error = fetch_gsc_queries(credentials, days)
    search_section_rollups, search_section_rollups_error = fetch_search_section_rollups(credentials)
    tracked_experiments, tracked_experiments_error = fetch_tracked_experiments(credentials)
    cf_metrics, cf_error = fetch_cloudflare_metrics(days)

    now_utc = datetime.now(timezone.utc)
    return {
        "meta": {
            "property_id": property_id,
            "site": "eddiewelker.com",
            "days": days,
            "cache_date": date.today().isoformat(),
            "schema_version": CACHE_SCHEMA_VERSION,
            "tracked_fingerprint": compute_tracked_fingerprint(),
            "generated_at": now_utc.isoformat(),
        },
        "summary": {
            "current": totals_current,
            "prior": totals_prior,
        },
        "daily": daily,
        "top_pages": pages[:25],
        "referrers": referrers[:20],
        "geography": {
            "countries": countries[:15],
            "cities": cities[:15],
        },
        "custom_events": {
            "totals": event_totals,
            "details": event_details[:80],
        },
        "search_queries": gsc_queries,
        "gsc_error": gsc_error,
        "search_section_rollups": search_section_rollups,
        "search_section_rollups_error": search_section_rollups_error,
        "tracked_experiments": tracked_experiments,
        "tracked_experiments_error": tracked_experiments_error,
        "cloudflare": cf_metrics,
        "cloudflare_error": cf_error,
    }


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Fetch GA4 + GSC analytics into latest.json")
    parser.add_argument("--days", type=int, default=30, help="Number of days to fetch (default: 30)")
    parser.add_argument(
        "--refresh",
        action="store_true",
        help="Hit Google APIs even if today's cached JSON already exists",
    )
    args, _ = parser.parse_known_args(argv)
    if args.days < 1:
        parser.error("--days must be at least 1")
    return args


def snapshot_path_for(payload: dict[str, Any], cache_dir: Path = CACHE_DIR) -> Path:
    """Return the dated archive snapshot path for a fetched payload."""
    meta = payload.get("meta") or {}
    cache_day = str(meta.get("cache_date") or date.today().isoformat())
    days = meta.get("days")
    suffix = "" if days in (None, 30) else f"-{days}d"
    return cache_dir / f"{cache_day}{suffix}.json"


def write_cache_snapshot(
    payload: dict[str, Any], cache_dir: Path = CACHE_DIR
) -> tuple[Path, Path]:
    """Write payload to latest.json and a dated archive snapshot in cache_dir."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    serialized = json.dumps(payload, indent=2)
    latest_path = cache_dir / "latest.json"
    dated_path = snapshot_path_for(payload, cache_dir=cache_dir)
    latest_path.write_text(serialized, encoding="utf-8")
    dated_path.write_text(serialized, encoding="utf-8")
    return latest_path, dated_path


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    tracked_fingerprint = compute_tracked_fingerprint()
    if should_use_cache(
        LATEST_CACHE_PATH,
        args.days,
        args.refresh,
        tracked_fingerprint=tracked_fingerprint,
    ):
        print(f"Using today's cached analytics ({LATEST_CACHE_PATH})")
        return 0

    property_id = os.environ.get("GA4_PROPERTY_ID", "").strip() or DEFAULT_PROPERTY_ID
    creds_env = os.environ.get("GOOGLE_APPLICATION_CREDENTIALS", "").strip()
    credentials_path = Path(os.path.expanduser(creds_env or DEFAULT_CREDENTIALS_PATH))

    payload = fetch_all_data(property_id=property_id, credentials_path=credentials_path, days=args.days)
    latest_path, dated_path = write_cache_snapshot(payload, cache_dir=CACHE_DIR)
    print(f"Wrote fresh analytics cache to {latest_path} and snapshot {dated_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
