"""Unit tests for ops/analytics fetch normalization and HTML rendering."""

from datetime import date
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fetch import (
    CACHE_SCHEMA_VERSION,
    SPAM_REFERRER_SOURCES,
    build_base_dimension_filter,
    compute_experiment_windows,
    friendly_source_label,
    load_tracked_experiments,
    merge_page_rows,
    merge_referrer_rows,
    normalize_url_path,
    parse_cloudflare_groups,
    parse_excluded_cities,
    should_use_cache,
    write_cache_snapshot,
)
from render import format_delta, render_dashboard_html


def test_normalize_url_path_strips_query_fragment_and_trailing_slash() -> None:
    assert normalize_url_path("/") == "/"
    assert normalize_url_path("/recipes/chili/?utm_source=hn&fbclid=123#steps") == "/recipes/chili"
    assert normalize_url_path("/blog/my-post///") == "/blog/my-post"
    assert normalize_url_path("about/") == "/about"


def test_merge_page_rows_combines_duplicates() -> None:
    rows = [
        {
            "page_path": "/recipes/chili/",
            "page_title": "Chili | Eddie Welker",
            "views": 10,
            "users": 8,
            "sessions": 9,
            "engaged_sessions": 6,
            "engagement_seconds": 180.0,
            "prior_views": 5,
            "prior_users": 4,
            "prior_sessions": 4,
            "prior_engaged_sessions": 2,
        },
        {
            "page_path": "/recipes/chili?utm_source=reddit",
            "page_title": "Chili | Eddie Welker",
            "views": 4,
            "users": 3,
            "sessions": 3,
            "engaged_sessions": 2,
            "engagement_seconds": 60.0,
            "prior_views": 0,
            "prior_users": 0,
            "prior_sessions": 0,
            "prior_engaged_sessions": 0,
        },
    ]
    merged = merge_page_rows(rows)
    assert len(merged) == 1
    assert merged[0]["path"] == "/recipes/chili"
    assert merged[0]["title"] == "Chili"
    assert merged[0]["views"] == 14
    assert merged[0]["engaged_sessions"] == 8
    assert merged[0]["prior_views"] == 5
    assert merged[0]["prior_engaged_sessions"] == 2
    assert merged[0]["avg_engagement_seconds"] == 20.0


def test_friendly_source_label_and_merge() -> None:
    assert friendly_source_label("(direct) / (none)") == ("Direct / Bookmarks", "Direct")
    assert friendly_source_label("google / organic") == ("Google Search", "Search")
    assert friendly_source_label("chatgpt.com / referral") == ("chatgpt.com", "AI Assistants")
    assert friendly_source_label("github.com / referral") == ("GitHub", "Code & Dev")

    refs = merge_referrer_rows(
        [
            {"source_medium": "google / organic", "sessions": 12, "engaged_sessions": 9, "users": 10, "views": 15, "engagement_seconds": 90.0},
            {"source_medium": "(direct) / (none)", "sessions": 20, "engaged_sessions": 4, "users": 18, "views": 25, "engagement_seconds": 120.0},
        ]
    )
    assert refs[0]["label"] == "Direct / Bookmarks"
    assert refs[0]["engaged_sessions"] == 4
    assert refs[1]["label"] == "Google Search"
    assert refs[1]["engaged_sessions"] == 9


def test_base_dimension_filter_excludes_spam_referrers_and_local_hosts() -> None:
    expr = build_base_dimension_filter(
        excluded_cities=parse_excluded_cities("Springfield, Austin")
    )
    excluded = [
        (e.not_expression.filter.field_name, e.not_expression.filter.string_filter.value)
        for e in expr.and_group.expressions
    ]
    for spam_source in SPAM_REFERRER_SOURCES:
        assert ("sessionSource", spam_source) in excluded
    assert ("sessionSource", "trafficheap.cc") in excluded
    assert ("sessionSource", "serpcraft.online") in excluded
    assert ("hostName", "localhost") in excluded
    assert ("city", "Springfield") in excluded
    assert ("city", "Austin") in excluded


def test_should_use_cache(tmp_path: Path) -> None:
    cache_file = tmp_path / "latest.json"
    today = date(2026, 12, 5)
    cache_file.write_text(
        json.dumps(
            {
                "meta": {
                    "days": 30,
                    "cache_date": "2026-12-05",
                    "schema_version": CACHE_SCHEMA_VERSION,
                }
            }
        ),
        encoding="utf-8",
    )
    assert should_use_cache(cache_file, days=30, refresh=False, today=today) is True
    assert should_use_cache(cache_file, days=30, refresh=True, today=today) is False
    assert should_use_cache(cache_file, days=7, refresh=False, today=today) is False
    assert should_use_cache(cache_file, days=30, refresh=False, today=date(2026, 12, 6)) is False

    # Stale cache without schema_version must trigger a refresh
    cache_file.write_text(
        json.dumps({"meta": {"days": 30, "cache_date": "2026-12-05"}}),
        encoding="utf-8",
    )
    assert should_use_cache(cache_file, days=30, refresh=False, today=today) is False


def test_format_delta_and_render_html_escapes_content() -> None:
    assert format_delta(150, 100, 30) == ("+50% vs prior 30d", "delta-up")
    assert format_delta(80, 100, 30) == ("-20% vs prior 30d", "delta-down")
    assert format_delta(10, 0, 30) == ("new vs prior 30d", "delta-up")

    html = render_dashboard_html(
        {
            "meta": {"site": "eddiewelker.com", "days": 30, "generated_at": "2026-12-05T12:00:00Z"},
            "summary": {
                "current": {"users": 100, "views": 200, "sessions": 120, "engaged_sessions": 48, "engagement_seconds": 6000},
                "prior": {"users": 80, "views": 160, "sessions": 100, "engaged_sessions": 32, "engagement_seconds": 4000},
            },
            "daily": [{"date": "2026-12-04", "views": 12, "users": 8, "sessions": 9, "engaged_sessions": 5}],
            "top_pages": [
                {
                    "path": "/blog/test",
                    "title": "<script>alert(1)</script>",
                    "views": 12,
                    "prior_views": 6,
                    "users": 8,
                    "avg_engagement_seconds": 45.0,
                }
            ],
            "referrers": [
                {"label": "Google Search", "category": "Search", "sessions": 20, "engaged_sessions": 14, "prior_sessions": 10, "users": 18}
            ],
            "geography": {"countries": [{"country": "United States", "users": 90, "views": 180, "engaged_sessions": 42}], "cities": []},
            "custom_events": {"totals": {"profile_click": 3}, "details": []},
            "search_queries": [{"query": "eddie welker", "clicks": 4, "impressions": 40, "position": 2.1}],
        }
    )
    assert "<svg " in html
    assert "&lt;script&gt;alert(1)&lt;/script&gt;" in html
    assert "<script>alert(1)</script>" not in html
    assert "+25% vs prior 30d" in html
    assert "Engaged Visits" in html
    assert "+50% vs prior 30d" in html
    assert "(5 engaged)" in html
    assert "Edge Traffic &amp; Invisible Readers (Cloudflare)" in html


def test_parse_cloudflare_groups_aggregates_xml_and_renders_card() -> None:
    parsed = parse_cloudflare_groups(
        [
            {
                "dimensions": {"date": "2026-12-04"},
                "sum": {
                    "requests": 500,
                    "pageViews": 120,
                    "contentTypeMap": [
                        {"edgeResponseContentTypeName": "html", "requests": 120},
                        {"edgeResponseContentTypeName": "xml", "requests": 35},
                        {"edgeResponseContentTypeName": "rss", "requests": 10},
                    ],
                },
                "uniq": {"uniques": 40},
            },
            {
                "dimensions": {"date": "2026-12-05"},
                "sum": {
                    "requests": 300,
                    "pageViews": 80,
                    "contentTypeMap": [
                        {"edgeResponseContentTypeName": "html", "requests": 80},
                        {"edgeResponseContentTypeName": "xml", "requests": 15},
                    ],
                },
                "uniq": {"uniques": 25},
            },
        ]
    )
    assert parsed["total_requests"] == 800
    assert parsed["page_views"] == 200
    assert parsed["unique_visitors"] == 65
    assert parsed["xml_feed_requests"] == 60
    assert parsed["html_requests"] == 200
    assert len(parsed["daily"]) == 2

    html = render_dashboard_html(
        {
            "meta": {"site": "eddiewelker.com", "days": 30, "generated_at": "2026-12-05T12:00:00Z"},
            "summary": {
                "current": {"users": 50, "views": 90, "sessions": 60, "engagement_seconds": 1200},
                "prior": {"users": 40, "views": 80, "sessions": 50, "engagement_seconds": 1000},
            },
            "cloudflare": parsed,
        }
    )
    assert "GA4 saw 90 of 200 edge page views" in html
    assert "XML / RSS Requests" in html
    assert ">60<" in html


def test_load_dotenv_fallback_handles_export_prefix(tmp_path):
    from fetch import load_dotenv_fallback

    env_file = tmp_path / ".env"
    env_file.write_text(
        '# comment\nexport CLOUDFLARE_ZONE_ID="zone123"\nCLOUDFLARE_API_TOKEN=tok456\n',
        encoding="utf-8",
    )
    parsed = load_dotenv_fallback(env_file)
    assert parsed == {"CLOUDFLARE_ZONE_ID": "zone123", "CLOUDFLARE_API_TOKEN": "tok456"}


def test_write_cache_snapshot_saves_latest_and_dated_archive(tmp_path: Path) -> None:
    """Guards against: dropping dated archive snapshots or clobbering 30d archives with short windows."""
    payload_30d = {
        "meta": {"days": 30, "cache_date": "2026-12-12", "schema_version": CACHE_SCHEMA_VERSION},
        "summary": {"current": {"views": 42}},
    }
    latest_path, dated_path = write_cache_snapshot(payload_30d, cache_dir=tmp_path)
    assert latest_path == tmp_path / "latest.json"
    assert dated_path == tmp_path / "2026-12-12.json"
    assert json.loads(latest_path.read_text(encoding="utf-8")) == payload_30d
    assert json.loads(dated_path.read_text(encoding="utf-8")) == payload_30d

    payload_7d = {
        "meta": {"days": 7, "cache_date": "2026-12-12", "schema_version": CACHE_SCHEMA_VERSION},
        "summary": {"current": {"views": 10}},
    }
    _, dated_7d = write_cache_snapshot(payload_7d, cache_dir=tmp_path)
    assert dated_7d == tmp_path / "2026-12-12-7d.json"
    assert json.loads(dated_7d.read_text(encoding="utf-8")) == payload_7d
    # 30-day archive snapshot remains intact after a 7-day fetch on the same day.
    assert json.loads(dated_path.read_text(encoding="utf-8")) == payload_30d


def test_load_tracked_experiments_normalizes_paths_and_skips_invalid(tmp_path: Path) -> None:
    tracked_file = tmp_path / "tracked.json"
    tracked_file.write_text(
        json.dumps(
            [
                {
                    "type": "page",
                    "title": "Columbia Gas",
                    "urlPath": "gas/columbia_md",
                    "updatedDate": "2026-12-12",
                    "note": "Added cheapest summary",
                    "baseline": {"clicks": 1, "impressions": 301, "ctr": 0.33, "position": 8.1},
                },
                {"urlPath": "/gas/bad/", "updatedDate": "not-a-date"},
                {"urlPath": "", "updatedDate": "2026-12-12"},
            ]
        ),
        encoding="utf-8",
    )

    entries = load_tracked_experiments(tracked_file)
    assert len(entries) == 1
    assert entries[0]["url_path"] == "/gas/columbia_md/"
    assert entries[0]["updated_date"] == "2026-12-12"
    assert entries[0]["baseline"]["impressions"] == 301
    assert load_tracked_experiments(tmp_path / "missing.json") == []


def test_compute_experiment_windows_handles_pending_early_and_complete() -> None:
    pending = compute_experiment_windows("2026-12-12", today=date(2026, 12, 12))
    assert pending["status"] == "pending"
    assert pending["window_days"] == 0
    assert pending["pre_start"] == "2026-11-14"
    assert pending["pre_end"] == "2026-12-11"
    assert pending["post_start"] is None

    early = compute_experiment_windows("2026-12-05", today=date(2026, 12, 12))
    assert early == {
        "status": "early",
        "window_days": 6,
        "target_days": 28,
        "pre_start": "2026-11-29",
        "pre_end": "2026-12-04",
        "post_start": "2026-12-06",
        "post_end": "2026-12-11",
    }

    complete = compute_experiment_windows("2026-12-05", today=date(2027, 1, 10))
    assert complete == {
        "status": "complete",
        "window_days": 28,
        "target_days": 28,
        "pre_start": "2026-11-07",
        "pre_end": "2026-12-04",
        "post_start": "2026-12-06",
        "post_end": "2027-01-02",
    }


def test_render_tracked_experiments_card_shows_pending_and_early_deltas() -> None:
    html = render_dashboard_html(
        {
            "meta": {"site": "eddiewelker.com", "days": 30, "generated_at": "2026-12-12T12:00:00Z"},
            "summary": {"current": {}, "prior": {}},
            "tracked_experiments": [
                {
                    "title": "Columbia Gas",
                    "url_path": "/gas/columbia_md/",
                    "updated_date": "2026-12-12",
                    "note": "Added cheapest summary",
                    "status": "pending",
                    "window_days": 0,
                    "target_days": 28,
                    "baseline": {"clicks": 1, "impressions": 301, "ctr": 0.33, "position": 8.1},
                    "pre": None,
                    "post": None,
                },
                {
                    "title": "Frozen Pelmeni",
                    "url_path": "/recipes/frozen_pelmeni/",
                    "updated_date": "2026-12-05",
                    "note": "Refreshed copy",
                    "status": "early",
                    "window_days": 6,
                    "target_days": 28,
                    "pre": {"clicks": 1, "impressions": 50, "ctr_pct": 2.0, "position": 8.5},
                    "post": {"clicks": 2, "impressions": 75, "ctr_pct": 2.67, "position": 4.2},
                },
            ],
        }
    )
    assert "Tracked Search Changes (Before vs. After)" in html
    assert "Waiting (0/28d)" in html
    assert "301" in html
    assert "6d / 28d" in html
    assert "+50%" in html
    assert "#8.5 &rarr; #4.2" in html
