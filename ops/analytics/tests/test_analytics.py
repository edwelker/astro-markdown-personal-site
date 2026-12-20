"""Unit tests for ops/analytics fetch normalization and HTML rendering."""

from datetime import date
from html import escape
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fetch import (
    CACHE_SCHEMA_VERSION,
    SPAM_REFERRER_SOURCES,
    aggregate_gsc_page_metrics,
    build_base_dimension_filter,
    compute_experiment_windows,
    compute_tracked_fingerprint,
    discover_tracked_experiments,
    fetch_search_section_rollups,
    fetch_tracked_experiments,
    friendly_source_label,
    load_tracked_experiments,
    merge_custom_event_details,
    merge_page_rows,
    merge_referrer_rows,
    normalize_url_path,
    parse_cloudflare_groups,
    parse_excluded_cities,
    scan_content_refreshes,
    should_use_cache,
    write_cache_snapshot,
)
from render import (
    CLOUDFLARE_CARD_DESCRIPTIONS,
    KPI_DESCRIPTIONS,
    SEARCH_METRIC_TIPS,
    SECTION_DESCRIPTIONS,
    classify_experiment_category,
    format_delta,
    render_dashboard_html,
)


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
    """Guards against: reusing same-day cache after schema bumps or tracked-refreshes.json edits."""
    cache_file = tmp_path / "latest.json"
    tracked_file = tmp_path / "tracked.json"
    content_dir = tmp_path / "content"
    content_dir.mkdir()
    tracked_file.write_text("[]", encoding="utf-8")
    fp_before = compute_tracked_fingerprint(tracked_path=tracked_file, content_dir=content_dir)

    today = date(2026, 12, 5)
    cache_file.write_text(
        json.dumps(
            {
                "meta": {
                    "days": 30,
                    "cache_date": "2026-12-05",
                    "schema_version": CACHE_SCHEMA_VERSION,
                    "tracked_fingerprint": fp_before,
                }
            }
        ),
        encoding="utf-8",
    )
    assert should_use_cache(cache_file, days=30, refresh=False, today=today, tracked_fingerprint=fp_before) is True
    assert should_use_cache(cache_file, days=30, refresh=True, today=today, tracked_fingerprint=fp_before) is False
    assert should_use_cache(cache_file, days=7, refresh=False, today=today, tracked_fingerprint=fp_before) is False
    assert should_use_cache(cache_file, days=30, refresh=False, today=date(2026, 12, 6), tracked_fingerprint=fp_before) is False

    # Editing tracked-refreshes.json must invalidate same-day cache automatically
    tracked_file.write_text(
        json.dumps([{"type": "recipe", "title": "All Recipes", "urlPath": "/recipes/", "match": "prefix", "updatedDate": "2026-12-16"}]),
        encoding="utf-8",
    )
    fp_after = compute_tracked_fingerprint(tracked_path=tracked_file, content_dir=content_dir)
    assert fp_after != fp_before
    assert should_use_cache(cache_file, days=30, refresh=False, today=today, tracked_fingerprint=fp_after) is False

    # Stale cache without schema_version must trigger a refresh
    cache_file.write_text(
        json.dumps({"meta": {"days": 30, "cache_date": "2026-12-05"}}),
        encoding="utf-8",
    )
    assert should_use_cache(cache_file, days=30, refresh=False, today=today, tracked_fingerprint=fp_before) is False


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
    assert "published post dates, updatedDate frontmatter, and ops/ideas/tracked-refreshes.json" in html
    assert "Waiting (0/28d)" in html
    assert "301" in html
    assert "6d / 28d" in html
    assert "+50%" in html
    assert "#8.5 &rarr; #4.2" in html


def test_scan_content_refreshes_reads_published_frontmatter_and_skips_drafts(tmp_path: Path) -> None:
    """Guards against: dropping custom blog slugs, unescaped titles, or including drafts without updatedDate."""
    blog_dir = tmp_path / "blog"
    nested_blog = blog_dir / "python-book"
    recipes_dir = tmp_path / "recipes"
    nested_blog.mkdir(parents=True)
    recipes_dir.mkdir(parents=True)

    (nested_blog / "python-book.md").write_text(
        '---\n'
        'title: "Review of \\"Expert Python Programming\\""\n'
        'slug: "2009/01/25/review-of-expert-python-programming"\n'
        'updatedDate: \'2026-12-05T10:25:00-05:00\'\n'
        'draft: false\n'
        '---\nBody\n',
        encoding="utf-8",
    )
    (blog_dir / "draft-post.md").write_text(
        '---\ntitle: "Draft"\nupdatedDate: 2026-12-10\ndraft: true\n---\n',
        encoding="utf-8",
    )
    (blog_dir / "no-update.md").write_text(
        '---\ntitle: "Original"\ndate: 2026-01-01\ndraft: false\n---\n',
        encoding="utf-8",
    )
    (recipes_dir / "irish-boxty.md").write_text(
        '---\ntitle: \'Traditional Irish Boxty\'\nupdatedDate: 2026-12-05T10:25:00-05:00\n---\n',
        encoding="utf-8",
    )

    entries = scan_content_refreshes(tmp_path)
    assert entries == [
        {
            "type": "recipe",
            "title": "Traditional Irish Boxty",
            "url_path": "/recipes/irish-boxty/",
            "updated_date": "2026-12-05",
            "note": "",
            "baseline": None,
        },
        {
            "type": "blog",
            "title": 'Review of "Expert Python Programming"',
            "url_path": "/blog/2009/01/25/review-of-expert-python-programming/",
            "updated_date": "2026-12-05",
            "note": "",
            "baseline": None,
        },
    ]


def test_scan_content_refreshes_tracks_new_publishes_and_ignores_early_edit_dates(tmp_path: Path) -> None:
    """Guards against: dropping recently published posts (like Bassi Rachel) or tracking early tweaks instead of launch date."""
    blog_dir = tmp_path / "content" / "blog"
    recipes_dir = tmp_path / "content" / "recipes"
    blog_dir.mkdir(parents=True)
    recipes_dir.mkdir(parents=True)

    (blog_dir / "bassi_rachel.md").write_text(
        '---\n'
        'title: "Bikes: Bassi Rachel"\n'
        'date: 2026-11-28T10:00:00-05:00\n'
        'updatedDate: 2026-12-14T23:14:00-05:00\n'
        'slug: "2026/11/28/bassi_rachel"\n'
        '---\nBody\n',
        encoding="utf-8",
    )
    (recipes_dir / "brand_new_recipe.md").write_text(
        '---\n'
        'title: "Brand New Recipe"\n'
        'date: 2026-12-15T10:00:00-05:00\n'
        '---\nBody\n',
        encoding="utf-8",
    )
    (blog_dir / "mature_post.md").write_text(
        '---\n'
        'title: "Mature Post"\n'
        'date: 2026-11-16T10:00:00-05:00\n'
        'updatedDate: 2026-12-14T10:00:00-05:00\n'
        'slug: "2026/11/16/mature_post"\n'
        '---\nBody\n',
        encoding="utf-8",
    )
    (blog_dir / "old_early_edit.md").write_text(
        '---\n'
        'title: "Old Post With Early Edit"\n'
        'date: 2025-05-01T10:00:00-05:00\n'
        'updatedDate: 2025-05-10T10:00:00-05:00\n'
        'slug: "2025/05/01/old_early_edit"\n'
        '---\nBody\n',
        encoding="utf-8",
    )
    (blog_dir / "explicit_young.md").write_text(
        '---\n'
        'title: "Explicit Young"\n'
        'date: 2026-11-25T10:00:00-05:00\n'
        'updatedDate: 2026-12-06T10:00:00-05:00\n'
        'slug: "2026/11/25/explicit_young"\n'
        '---\nBody\n',
        encoding="utf-8",
    )

    today = date(2026, 12, 16)
    scanned = scan_content_refreshes(tmp_path / "content", today=today)
    by_path = {e["url_path"]: e for e in scanned}

    assert set(by_path.keys()) == {
        "/recipes/brand_new_recipe/",
        "/blog/2026/11/16/mature_post/",
        "/blog/2026/11/28/bassi_rachel/",
        "/blog/2026/11/25/explicit_young/",
    }
    assert by_path["/blog/2026/11/28/bassi_rachel/"]["updated_date"] == "2026-11-28"
    assert by_path["/blog/2026/11/28/bassi_rachel/"]["note"] == "New post published"
    assert by_path["/recipes/brand_new_recipe/"]["updated_date"] == "2026-12-15"
    assert by_path["/recipes/brand_new_recipe/"]["note"] == "New recipe published"
    assert by_path["/blog/2026/11/16/mature_post/"]["updated_date"] == "2026-12-14"
    assert by_path["/blog/2026/11/16/mature_post/"]["note"] == ""

    tracked_file = tmp_path / "tracked.json"
    tracked_file.write_text(
        json.dumps(
            [
                {
                    "type": "blog",
                    "title": "Explicit Young",
                    "urlPath": "/blog/2026/11/25/explicit_young/",
                    "updatedDate": "2026-12-06",
                    "note": "Explicitly tracked",
                }
            ]
        ),
        encoding="utf-8",
    )
    merged = discover_tracked_experiments(
        tracked_path=tracked_file,
        content_dir=tmp_path / "content",
        today=today,
    )
    merged_by_path = {e["url_path"]: e for e in merged}
    assert merged_by_path["/blog/2026/11/25/explicit_young/"]["updated_date"] == "2026-12-06"
    assert merged_by_path["/blog/2026/11/25/explicit_young/"]["note"] == "Explicitly tracked"
    assert merged_by_path["/blog/2026/11/28/bassi_rachel/"]["updated_date"] == "2026-11-28"


def test_discover_tracked_experiments_merges_markdown_and_json_metadata(tmp_path: Path) -> None:
    """Guards against: losing tracked-refreshes notes/baselines on ties or minor in-window Markdown edits."""
    recipes_dir = tmp_path / "content" / "recipes"
    recipes_dir.mkdir(parents=True)
    (recipes_dir / "chili.md").write_text(
        '---\ntitle: "Chili"\nupdatedDate: 2026-12-12\n---\n',
        encoding="utf-8",
    )
    (recipes_dir / "boxty.md").write_text(
        '---\ntitle: "Boxty Crosslink Edit"\nupdatedDate: 2026-12-14\n---\n',
        encoding="utf-8",
    )
    (recipes_dir / "bread.md").write_text(
        '---\ntitle: "Bread Post-Window Refresh"\nupdatedDate: 2027-01-03\n---\n',
        encoding="utf-8",
    )
    (recipes_dir / "corned_beef.md").write_text(
        '---\ntitle: "Corned Beef"\nupdatedDate: 2026-12-20\n---\n',
        encoding="utf-8",
    )
    (recipes_dir / "soup.md").write_text(
        '---\ntitle: "Black Bean Soup"\nupdatedDate: 2026-12-05\n---\n',
        encoding="utf-8",
    )

    tracked_file = tmp_path / "tracked.json"
    tracked_file.write_text(
        json.dumps(
            [
                {
                    "type": "recipe",
                    "title": "Instant Pot Chili",
                    "urlPath": "/recipes/chili/",
                    "updatedDate": "2026-12-12",
                    "note": "Retitled for dried beans",
                    "baseline": {"clicks": 1, "impressions": 59, "ctr": 1.69, "position": 8.5},
                },
                {
                    "type": "recipe",
                    "title": "Irish Boxty",
                    "urlPath": "/recipes/boxty/",
                    "updatedDate": "2026-12-05",
                    "note": "Dec 5 title rewrite",
                    "baseline": {"clicks": 2, "impressions": 110, "ctr": 1.82, "position": 10.1},
                },
                {
                    "type": "recipe",
                    "title": "Bread Older",
                    "urlPath": "/recipes/bread/",
                    "updatedDate": "2026-12-05",
                    "note": "Old note",
                },
                {
                    "type": "recipe",
                    "title": "Corned Beef Dec 5",
                    "urlPath": "/recipes/corned_beef/",
                    "updatedDate": "2026-12-05",
                    "note": "Initial refresh",
                },
                {
                    "type": "recipe",
                    "title": "Corned Beef Dec 20",
                    "urlPath": "/recipes/corned_beef/",
                    "updatedDate": "2026-12-20",
                    "note": "Explicit replacement experiment",
                },
                {
                    "type": "page",
                    "title": "Local Gas Prices",
                    "urlPath": "/gas/",
                    "updatedDate": "2026-11-27",
                    "note": "Shortened title",
                },
            ]
        ),
        encoding="utf-8",
    )

    merged = discover_tracked_experiments(
        tracked_path=tracked_file, content_dir=tmp_path / "content"
    )
    by_path = {entry["url_path"]: entry for entry in merged}
    assert set(by_path) == {
        "/recipes/chili/",
        "/recipes/boxty/",
        "/recipes/bread/",
        "/recipes/corned_beef/",
        "/recipes/soup/",
        "/gas/",
    }
    assert by_path["/recipes/chili/"]["note"] == "Retitled for dried beans"
    assert by_path["/recipes/chili/"]["baseline"]["impressions"] == 59
    # Minor Markdown edit 9 days later stays anchored to the Dec 5 tracked experiment + baseline
    assert by_path["/recipes/boxty/"]["updated_date"] == "2026-12-05"
    assert by_path["/recipes/boxty/"]["note"] == "Dec 5 title rewrite"
    assert by_path["/recipes/boxty/"]["baseline"]["impressions"] == 110
    # Markdown edit 29 days later (> 28-day window) starts a fresh cycle
    assert by_path["/recipes/bread/"]["updated_date"] == "2027-01-03"
    assert by_path["/recipes/bread/"]["note"] == ""
    # Newer explicit entry in tracked-refreshes.json supersedes the older tracked entry
    assert by_path["/recipes/corned_beef/"]["updated_date"] == "2026-12-20"
    assert by_path["/recipes/corned_beef/"]["note"] == "Explicit replacement experiment"
    assert by_path["/recipes/soup/"]["updated_date"] == "2026-12-05"
    assert by_path["/gas/"]["note"] == "Shortened title"


def test_fetch_tracked_experiments_batches_gsc_queries_by_window(monkeypatch) -> None:
    """Guards against: issuing duplicate GSC HTTP requests for experiments sharing the same update date."""
    calls: list[tuple[str, str]] = []

    class FakeResponse:
        def __init__(self, rows: list[dict]) -> None:
            self._rows = rows

        def raise_for_status(self) -> None:
            return None

        def json(self) -> dict:
            return {"rows": self._rows}

    class FakeSession:
        def __init__(self, _creds) -> None:
            pass

        def post(self, _url: str, json: dict, timeout: int) -> FakeResponse:
            calls.append((json["startDate"], json["endDate"]))
            if json["startDate"] == "2026-11-29":
                return FakeResponse(
                    [
                        {
                            "keys": ["https://eddiewelker.com/recipes/a/"],
                            "clicks": 1,
                            "impressions": 20,
                            "ctr": 0.05,
                            "position": 9.4,
                        }
                    ]
                )
            return FakeResponse(
                [
                    {
                        "keys": ["https://eddiewelker.com/recipes/a/"],
                        "clicks": 3,
                        "impressions": 40,
                        "ctr": 0.075,
                        "position": 5.2,
                    }
                ]
            )

    import fetch as fetch_mod

    monkeypatch.setattr(fetch_mod, "AuthorizedSession", FakeSession)
    experiments = [
        {"title": "A", "url_path": "/recipes/a/", "updated_date": "2026-12-05", "note": "", "baseline": None},
        {"title": "B", "url_path": "/recipes/b/", "updated_date": "2026-12-05", "note": "", "baseline": None},
    ]
    results, err = fetch_tracked_experiments(credentials=None, experiments=experiments, today=date(2026, 12, 12))
    assert err is None
    assert calls == [("2026-11-29", "2026-12-04"), ("2026-12-06", "2026-12-11")]
    assert results[0]["pre"]["impressions"] == 20
    assert results[0]["post"]["impressions"] == 40
    assert results[1]["pre"]["impressions"] == 0
    assert results[1]["post"]["position"] is None


def test_fetch_tracked_experiments_aggregates_prefix_entries_and_renders_wildcard(
    monkeypatch, tmp_path: Path
) -> None:
    """Guards against: prefix experiments only matching the index page instead of all child URLs."""
    tracked_file = tmp_path / "tracked.json"
    tracked_file.write_text(
        json.dumps(
            [
                {
                    "type": "recipe",
                    "title": "All Recipes (Structured Data)",
                    "urlPath": "/recipes/",
                    "match": "prefix",
                    "updatedDate": "2026-12-05",
                    "note": "Added nutrition and step links",
                }
            ]
        ),
        encoding="utf-8",
    )
    loaded = load_tracked_experiments(tracked_file)
    assert loaded[0]["match"] == "prefix"

    agg = aggregate_gsc_page_metrics(
        {
            "https://eddiewelker.com/recipes/a/": {"clicks": 2, "impressions": 100, "ctr_pct": 2.0, "position": 4.0},
            "https://eddiewelker.com/recipes/b/": {"clicks": 3, "impressions": 300, "ctr_pct": 1.0, "position": 8.0},
            "https://eddiewelker.com/blog/other/": {"clicks": 99, "impressions": 999, "ctr_pct": 9.9, "position": 1.0},
        },
        "https://eddiewelker.com/recipes/",
    )
    assert agg == {"clicks": 5, "impressions": 400, "ctr_pct": 1.25, "position": 7.0}

    class FakeResponse:
        def __init__(self, rows: list[dict]) -> None:
            self._rows = rows

        def raise_for_status(self) -> None:
            return None

        def json(self) -> dict:
            return {"rows": self._rows}

    class FakeSession:
        def __init__(self, _creds) -> None:
            pass

        def post(self, _url: str, json: dict, timeout: int) -> FakeResponse:
            if json["startDate"] == "2026-11-29":
                return FakeResponse(
                    [
                        {"keys": ["https://eddiewelker.com/recipes/a/"], "clicks": 1, "impressions": 20, "ctr": 0.05, "position": 10.0},
                        {"keys": ["https://eddiewelker.com/recipes/b/"], "clicks": 1, "impressions": 80, "ctr": 0.0125, "position": 5.0},
                        {"keys": ["https://eddiewelker.com/blog/x/"], "clicks": 50, "impressions": 500, "ctr": 0.1, "position": 2.0},
                    ]
                )
            return FakeResponse(
                [
                    {"keys": ["https://eddiewelker.com/recipes/a/"], "clicks": 4, "impressions": 50, "ctr": 0.08, "position": 4.0},
                    {"keys": ["https://eddiewelker.com/recipes/b/"], "clicks": 6, "impressions": 150, "ctr": 0.04, "position": 6.0},
                ]
            )

    import fetch as fetch_mod

    monkeypatch.setattr(fetch_mod, "AuthorizedSession", FakeSession)
    results, err = fetch_tracked_experiments(credentials=None, experiments=loaded, today=date(2026, 12, 12))
    assert err is None
    assert results[0]["pre"] == {"clicks": 2, "impressions": 100, "ctr_pct": 2.0, "position": 6.0}
    assert results[0]["post"] == {"clicks": 10, "impressions": 200, "ctr_pct": 5.0, "position": 5.5}

    html = render_dashboard_html({"tracked_experiments": results})
    assert 'data-exp-cat="recipes"' in html
    assert "/recipes/*" in html
    assert "All Recipes (Structured Data)" in html


def test_merge_custom_event_details_includes_link_urls_and_merges_not_set_duplicates() -> None:
    """Guards against: dropping start/destination URLs on link_click or splitting '' vs '(not set)' rows."""
    details = merge_custom_event_details(
        [
            {
                "event": "link_click",
                "page_path": "/uses/",
                "link_url": "/about/",
                "click_location": "nav",
                "profile_platform": "",
                "recipe_slug": "",
                "gas_region": "",
                "tool_action": "",
                "missing_path": "",
                "count": 2,
            },
            {
                "event": "link_click",
                "page_path": "/uses",
                "link_url": "/about",
                "click_location": "nav",
                "profile_platform": "(not set)",
                "recipe_slug": "(not set)",
                "gas_region": "(not set)",
                "tool_action": "(not set)",
                "missing_path": "(not set)",
                "count": 1,
            },
            {
                "event": "link_click",
                "page_path": "/recipes/bread/",
                "link_url": "https://archive.org/details/book_0",
                "click_location": "main",
                "count": 1,
            },
            {
                "event": "recipe_tool_used",
                "page_path": "/recipes/bread/",
                "link_url": "",
                "click_location": "(not set)",
                "recipe_slug": "bread",
                "tool_action": "print",
                "count": 2,
            },
            {
                "event": "recipe_tool_used",
                "page_path": "/recipes/bread/",
                "link_url": "",
                "click_location": "",
                "recipe_slug": "bread",
                "tool_action": "print",
                "count": 1,
            },
            {
                "event": "code_copy",
                "page_path": "/blog/xslt/",
                "link_url": "",
                "click_location": "(not set)",
                "count": 1,
            },
        ]
    )

    assert details == [
        {
            "event": "link_click",
            "detail": "/uses -> /about (nav)",
            "from_url": "/uses",
            "to_url": "/about",
            "location": "nav",
            "count": 3,
        },
        {
            "event": "recipe_tool_used",
            "detail": "bread / print",
            "count": 3,
        },
        {
            "event": "code_copy",
            "detail": "/blog/xslt",
            "count": 1,
        },
        {
            "event": "link_click",
            "detail": "/recipes/bread -> https://archive.org/details/book_0 (main)",
            "from_url": "/recipes/bread",
            "to_url": "https://archive.org/details/book_0",
            "location": "main",
            "count": 1,
        },
    ]


def test_classify_experiment_category_and_render_filter_buttons() -> None:
    """Guards against: miscategorizing gas/sports/api/about experiments or omitting category filter buttons."""
    assert classify_experiment_category({"type": "blog", "url_path": "/blog/2026/a/"}) == "blog"
    assert classify_experiment_category({"type": "recipe", "url_path": "/recipes/chili/"}) == "recipes"
    assert classify_experiment_category({"type": "page", "url_path": "/about/"}) == "about"
    assert classify_experiment_category({"type": "page", "url_path": "/gas/columbia_md/"}) == "tools"
    assert classify_experiment_category({"type": "page", "url_path": "/sports/"}) == "tools"
    assert classify_experiment_category({"type": "page", "url_path": "/api/"}) == "tools"
    assert classify_experiment_category({"type": "page", "url_path": "/uses/"}) == "other"

    html = render_dashboard_html(
        {
            "meta": {"site": "eddiewelker.com", "days": 30, "generated_at": "2026-12-15T12:00:00Z"},
            "summary": {"current": {}, "prior": {}},
            "custom_events": {
                "totals": {"link_click": 2},
                "details": [
                    {
                        "event": "link_click",
                        "detail": "/uses -> https://example.com/?a=1&b=2 (nav)",
                        "from_url": "/uses",
                        "to_url": "https://example.com/?a=1&b=2",
                        "location": "nav",
                        "count": 2,
                    }
                ],
            },
            "tracked_experiments": [
                {"type": "blog", "title": "Bike Post", "url_path": "/blog/2026/bike/", "updated_date": "2026-12-14", "status": "pending"},
                {"type": "recipe", "title": "Chili", "url_path": "/recipes/chili/", "updated_date": "2026-12-14", "status": "pending"},
                {"type": "page", "title": "About", "url_path": "/about/", "updated_date": "2026-12-14", "status": "pending"},
                {"type": "page", "title": "Gas", "url_path": "/gas/columbia_md/", "updated_date": "2026-12-12", "status": "pending"},
                {"type": "page", "title": "Sports", "url_path": "/sports/", "updated_date": "2026-11-27", "status": "pending"},
                {"type": "page", "title": "API", "url_path": "/api/", "updated_date": "2026-11-27", "status": "pending"},
            ],
        }
    )

    assert 'class="filter-btn is-active" data-exp-filter="recipes" aria-pressed="true"' in html
    assert 'class="filter-btn" data-exp-filter="all" aria-pressed="false"' in html
    assert 'data-exp-filter="blog"' in html
    assert 'data-exp-filter="about"' in html
    assert 'data-exp-filter="tools"' in html
    assert "Gas / Sports / API" in html
    assert 'data-exp-filter="other"' not in html
    assert '<tr data-exp-cat="recipes">' in html
    assert '<tr data-exp-cat="blog" hidden>' in html
    assert '<tr data-exp-cat="about" hidden>' in html
    assert '<tr data-exp-cat="tools" hidden>' in html
    assert '<span class="url-tag">From</span> /uses' in html
    assert '<span class="url-tag">To</span> https://example.com/?a=1&amp;b=2' in html
    assert "section: nav" in html

    blog_only_html = render_dashboard_html(
        {
            "tracked_experiments": [
                {"type": "blog", "title": "Bike Post", "url_path": "/blog/2026/bike/", "updated_date": "2026-12-14", "status": "pending"},
                {"type": "page", "title": "Gas", "url_path": "/gas/columbia_md/", "updated_date": "2026-12-12", "status": "pending"},
            ]
        }
    )
    assert 'class="filter-btn is-active" data-exp-filter="blog" aria-pressed="true"' in blog_only_html
    assert '<tr data-exp-cat="blog">' in blog_only_html
    assert '<tr data-exp-cat="tools" hidden>' in blog_only_html


def test_fetch_search_section_rollups_aggregates_recipes_and_blog_and_renders(monkeypatch) -> None:
    """Guards against: dropping /recipes/* or /blog/* whole-section rollups or miscomputing 28d windows."""
    calls: list[tuple[str, str]] = []

    class FakeResponse:
        def __init__(self, rows: list[dict]) -> None:
            self._rows = rows

        def raise_for_status(self) -> None:
            return None

        def json(self) -> dict:
            return {"rows": self._rows}

    class FakeSession:
        def __init__(self, _creds) -> None:
            pass

        def post(self, _url: str, json: dict, timeout: int) -> FakeResponse:
            calls.append((json["startDate"], json["endDate"]))
            if json["startDate"] == "2026-10-21":
                return FakeResponse(
                    [
                        {"keys": ["https://eddiewelker.com/recipes/a/"], "clicks": 4, "impressions": 100, "ctr": 0.04, "position": 10.0},
                        {"keys": ["https://eddiewelker.com/blog/x/"], "clicks": 2, "impressions": 50, "ctr": 0.04, "position": 20.0},
                    ]
                )
            return FakeResponse(
                [
                    {"keys": ["https://eddiewelker.com/recipes/a/"], "clicks": 8, "impressions": 150, "ctr": 0.0533, "position": 6.0},
                    {"keys": ["https://eddiewelker.com/recipes/b/"], "clicks": 2, "impressions": 50, "ctr": 0.04, "position": 10.0},
                    {"keys": ["https://eddiewelker.com/blog/x/"], "clicks": 5, "impressions": 100, "ctr": 0.05, "position": 12.0},
                ]
            )

    import fetch as fetch_mod

    monkeypatch.setattr(fetch_mod, "AuthorizedSession", FakeSession)
    rollups, err = fetch_search_section_rollups(credentials=None, today=date(2026, 12, 16))
    assert err is None
    assert calls == [("2026-10-21", "2026-11-17"), ("2026-11-18", "2026-12-15")]
    assert [r["url_path"] for r in rollups] == ["/recipes/", "/blog/"]
    assert rollups[0]["pre"] == {"clicks": 4, "impressions": 100, "ctr_pct": 4.0, "position": 10.0}
    assert rollups[0]["post"] == {"clicks": 10, "impressions": 200, "ctr_pct": 5.0, "position": 7.0}
    assert rollups[1]["pre"] == {"clicks": 2, "impressions": 50, "ctr_pct": 4.0, "position": 20.0}
    assert rollups[1]["post"] == {"clicks": 5, "impressions": 100, "ctr_pct": 5.0, "position": 12.0}

    html = render_dashboard_html({"search_section_rollups": rollups})
    assert "Whole-Section Rollups (Last 28d vs. Prior 28d)" in html
    assert "All Recipes" in html
    assert "/recipes/*" in html
    assert "All Blog Posts" in html
    assert "/blog/*" in html


def test_render_clickable_event_filters_plain_definitions_and_tooltips() -> None:
    """Guards against: non-clickable click cards, missing plain-English definitions, or missing search tooltips."""
    details = [
        {"event": "link_click", "detail": f"/p{i} -> /q{i}", "count": 25 - i}
        for i in range(21)
    ] + [{"event": "recipe_tool_used", "detail": "chili / print", "count": 1}]

    html = render_dashboard_html(
        {
            "meta": {"site": "eddiewelker.com", "days": 30, "generated_at": "2026-12-16T12:00:00Z"},
            "summary": {
                "current": {"users": 100, "views": 200, "sessions": 120, "engaged_sessions": 40, "engagement_seconds": 3600},
                "prior": {"users": 80, "views": 160, "sessions": 100, "engaged_sessions": 30, "engagement_seconds": 3000},
            },
            "cloudflare": {"page_views": 300, "unique_visitors": 150, "xml_feed_requests": 20, "total_requests": 1200},
            "custom_events": {
                "totals": {
                    "link_click": 21,
                    "profile_click": 0,
                    "recipe_tool_used": 1,
                    "gas_tool_used": 0,
                    "search_open": 0,
                    "search": 0,
                    "code_copy": 0,
                    "sports_tab_click": 0,
                    "page_not_found": 0,
                },
                "details": details,
            },
            "search_queries": [{"query": "pelmeni", "clicks": 2, "impressions": 20, "position": 4.2}],
            "tracked_experiments": [
                {"type": "recipe", "title": "Chili", "url_path": "/recipes/chili/", "updated_date": "2026-12-12", "status": "pending"},
            ],
        }
    )

    for event_key in (
        "link_click",
        "profile_click",
        "recipe_tool_used",
        "gas_tool_used",
        "search_open",
        "search",
        "code_copy",
        "sports_tab_click",
        "page_not_found",
    ):
        assert f'data-event-filter="{event_key}"' in html
    assert '<tr data-event-type="link_click">' in html
    assert '<tr data-event-type="recipe_tool_used" hidden>' in html
    assert 'id="event-filter-reset"' in html

    for desc in KPI_DESCRIPTIONS.values():
        assert escape(desc) in html
    for desc in CLOUDFLARE_CARD_DESCRIPTIONS.values():
        assert escape(desc) in html
    for desc in SECTION_DESCRIPTIONS.values():
        assert escape(desc) in html
    for tip in SEARCH_METRIC_TIPS.values():
        assert f'data-tip="{escape(tip)}"' in html
    assert "\u2014" not in html
