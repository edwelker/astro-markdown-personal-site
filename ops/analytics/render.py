"""Render ops/analytics/cache/latest.json into a self-contained static HTML dashboard."""

from __future__ import annotations

import argparse
from html import escape
import json
from pathlib import Path
import shutil
import subprocess
from typing import Any
import webbrowser

ANALYTICS_DIR = Path(__file__).resolve().parent
DEFAULT_INPUT_PATH = ANALYTICS_DIR / "cache" / "latest.json"
DEFAULT_OUTPUT_PATH = ANALYTICS_DIR / "dashboard.html"

EVENT_LABELS = {
    "link_click": "All Link Clicks",
    "profile_click": "Profile & Contact Links",
    "recipe_tool_used": "Recipe Tools",
    "gas_tool_used": "Gas Tracker Tools",
    "search_open": "Search Opened",
    "search": "Site Searches",
    "code_copy": "Code Block Copies",
    "sports_tab_click": "Sports Tabs",
    "page_not_found": "404 Missing Pages",
}

EXPERIMENT_FILTERS = (
    ("recipes", "Recipes"),
    ("blog", "Blog"),
    ("about", "About"),
    ("tools", "Gas / Sports / API"),
    ("all", "All"),
)
DEFAULT_ALL_EVENT_ROWS = 20
TOOL_PATH_PREFIXES = ("/gas", "/sports", "/api")

KPI_DESCRIPTIONS = {
    "Engaged Visits": "Stayed 10+ seconds, clicked a link, or read 2+ pages. Your best signal for real humans.",
    "People": "Unique browsers that loaded your site (a rough headcount, minus ad-blockers).",
    "Page Views": "Total pages opened. One person reading 3 pages counts as 3 views.",
    "All Visits": "Every browser session that fired Google Analytics, including quick bounces and some bots.",
    "Avg Time per Visit": "Average time visitors kept your page open and active on screen.",
}

CLOUDFLARE_CARD_DESCRIPTIONS = {
    "Edge Page Views": "HTML pages Cloudflare served, including ad-blocker visitors and bots.",
    "Edge Uniques (sum of daily)": "Unique IPs counted each day and added up. One person over 3 days counts 3 times.",
    "XML / RSS Requests": "Feed readers and crawlers checking your RSS feeds and sitemap.",
    "Total HTTP Requests": "Every file delivered: HTML pages, images, CSS, scripts, and feeds.",
}

SECTION_DESCRIPTIONS = {
    "traffic": "Day-by-day Google Analytics views (light blue bars) and unique people (dark blue line). Hover any day to see engaged visits too.",
    "top_pages": "Your most-opened pages in Google Analytics, how views changed from the prior window, and how long readers stayed.",
    "referrers": "Where visitors came from. Direct means typed URLs, bookmarks, or apps that hide where the click started.",
    "countries": "Rough visitor countries guessed from IP addresses. Check Engaged to separate real readers from bots.",
    "cities": "Rough visitor cities from IP addresses. Big spikes with 0 Engaged (like data-center hubs) are usually automated bots.",
    "cloudflare": "What Cloudflare's servers actually delivered before any browser script runs. Catches ad-blockers, RSS readers, and bots that Google Analytics misses.",
    "events": "Buttons, links, and tools visitors actually used on your site. Click any of the 9 boxes below to filter the table, or click it again to show all.",
    "search_queries": "Exact phrases people typed into Google where your site showed up in the results, pulled from Google Search Console.",
}

SEARCH_METRIC_TIPS = {
    "impressions": "How many times a link to your site showed up on someone's Google results page, even if they scrolled past without clicking.",
    "clicks": "How many times someone actually clicked your link on Google to visit your site.",
    "ctr": "Click-through rate: the percent of Google views that turned into clicks (Clicks divided by Impressions). Higher means your title and blurb looked worth clicking.",
    "avg_spot": "Your average spot in Google results. #1 is the very top of page 1, #1 to #10 is page 1, and #11+ is page 2 or deeper. Lower numbers are better.",
}


def _matches_prefix(path: str, prefix: str) -> bool:
    return path == prefix or path.startswith(f"{prefix}/")


def classify_experiment_category(exp: dict[str, Any]) -> str:
    """Map a tracked experiment to a filter bucket: blog, recipes, about, tools, or other."""
    exp_type = str(exp.get("type") or "").strip().lower()
    stripped = str(exp.get("url_path") or "").strip().lower().strip("/")
    path = f"/{stripped}" if stripped else "/"

    rules = (
        ("about", exp_type == "about" or _matches_prefix(path, "/about")),
        ("blog", exp_type == "blog" or _matches_prefix(path, "/blog")),
        ("recipes", exp_type == "recipe" or _matches_prefix(path, "/recipes")),
        ("tools", any(_matches_prefix(path, prefix) for prefix in TOOL_PATH_PREFIXES)),
    )
    return next((category for category, matched in rules if matched), "other")


def format_duration(seconds: float) -> str:
    """Format seconds into a human-readable duration like 1m 24s."""
    total = max(0, int(round(seconds)))
    mins, secs = divmod(total, 60)
    hours, mins = divmod(mins, 60)
    if hours > 0:
        return f"{hours}h {mins}m"
    if mins > 0:
        return f"{mins}m {secs}s"
    return f"{secs}s"


def format_delta(current: int | float, prior: int | float, days: int) -> tuple[str, str]:
    """Return (badge_text, css_class) comparing current period to prior period."""
    if prior <= 0:
        if current <= 0:
            return (f"flat vs prior {days}d", "delta-flat")
        return (f"new vs prior {days}d", "delta-up")
    pct = ((current - prior) / prior) * 100
    rounded = round(pct)
    if rounded > 0:
        return (f"+{rounded}% vs prior {days}d", "delta-up")
    if rounded < 0:
        return (f"{rounded}% vs prior {days}d", "delta-down")
    return (f"0% vs prior {days}d", "delta-flat")


def render_traffic_svg(daily: list[dict[str, Any]]) -> str:
    """Build a lightweight inline SVG line + bar chart for daily views and people."""
    if not daily:
        return '<p class="empty">No daily traffic data yet for this range.</p>'

    width = 860
    height = 220
    pad_left = 44
    pad_right = 18
    pad_top = 18
    pad_bottom = 32
    plot_w = width - pad_left - pad_right
    plot_h = height - pad_top - pad_bottom

    max_views = max((d.get("views", 0) for d in daily), default=1) or 1
    n = len(daily)
    step_x = plot_w / max(n - 1, 1)

    grid_lines = []
    for frac in (0.0, 0.5, 1.0):
        y = pad_top + plot_h * (1 - frac)
        val = int(round(max_views * frac))
        grid_lines.append(
            f'<line x1="{pad_left}" y1="{y:.1f}" x2="{width - pad_right}" y2="{y:.1f}" '
            f'stroke="#e5e7eb" stroke-dasharray="3,3" />'
            f'<text x="{pad_left - 8}" y="{y + 4:.1f}" text-anchor="end" '
            f'font-size="11" fill="#6b7280">{val}</text>'
        )

    bar_w = max(4.0, min(18.0, (plot_w / max(n, 1)) * 0.55))
    bars = []
    user_points = []
    dots = []

    for idx, day in enumerate(daily):
        cx = pad_left + (plot_w / 2 if n == 1 else idx * step_x)
        views = day.get("views", 0)
        users = day.get("users", 0)
        bar_h = (views / max_views) * plot_h
        bar_y = pad_top + plot_h - bar_h
        user_y = pad_top + plot_h - (users / max_views) * plot_h
        engaged = day.get("engaged_sessions", 0)
        tip = escape(
            f"{day['date']}: {views} views, {users} people, {day.get('sessions', 0)} visits ({engaged} engaged)"
        )
        bars.append(
            f'<rect x="{cx - bar_w / 2:.1f}" y="{bar_y:.1f}" width="{bar_w:.1f}" '
            f'height="{max(bar_h, 1.0):.1f}" rx="2" fill="#93c5fd">'
            f"<title>{tip}</title></rect>"
        )
        user_points.append(f"{cx:.1f},{user_y:.1f}")
        dots.append(
            f'<circle cx="{cx:.1f}" cy="{user_y:.1f}" r="3.2" fill="#1d4ed8">'
            f"<title>{tip}</title></circle>"
        )

    polyline = (
        f'<polyline fill="none" stroke="#1d4ed8" stroke-width="2.2" points="{" ".join(user_points)}" />'
        if len(user_points) > 1
        else ""
    )

    label_indices = sorted({0, n // 2, n - 1})
    x_labels = []
    for idx in label_indices:
        cx = pad_left + (plot_w / 2 if n == 1 else idx * step_x)
        anchor = "start" if idx == 0 else ("end" if idx == n - 1 else "middle")
        x_labels.append(
            f'<text x="{cx:.1f}" y="{height - 8}" text-anchor="{anchor}" '
            f'font-size="11" fill="#6b7280">{escape(daily[idx]["date"])}</text>'
        )

    return (
        f'<svg viewBox="0 0 {width} {height}" class="chart-svg" role="img" '
        f'aria-label="Daily page views and people">'
        f'{"".join(grid_lines)}{"".join(bars)}{polyline}{"".join(dots)}{"".join(x_labels)}'
        f"</svg>"
    )


def _render_tip_th(label: str, metric_key: str) -> str:
    tip = SEARCH_METRIC_TIPS[metric_key]
    return (
        "<th class='num'>"
        f'<span class="tip" tabindex="0" role="note" '
        f'aria-label="{escape(label)}: {escape(tip)}" '
        f'data-tip="{escape(tip)}">{escape(label)}'
        '<span class="tip-icon" aria-hidden="true">?</span></span>'
        "</th>"
    )


def _format_before_after_cells(
    pre: dict[str, Any], post: dict[str, Any], window_days: int
) -> tuple[str, str, str, str]:
    pre_imp = int(pre.get("impressions", 0))
    post_imp = int(post.get("impressions", 0))
    imp_delta_text, imp_delta_cls = format_delta(post_imp, pre_imp, window_days)
    imp_short = imp_delta_text.split(" vs ")[0]
    imp_cell = f'{pre_imp:,} &rarr; {post_imp:,} <span class="pill {imp_delta_cls}">{escape(imp_short)}</span>'

    pre_clicks = int(pre.get("clicks", 0))
    post_clicks = int(post.get("clicks", 0))
    clicks_cell = f"{pre_clicks:,} &rarr; {post_clicks:,}"

    pre_ctr = float(pre.get("ctr_pct", 0.0))
    post_ctr = float(post.get("ctr_pct", 0.0))
    ctr_cell = f"{pre_ctr:.2f}% &rarr; {post_ctr:.2f}%"

    pre_pos = pre.get("position")
    post_pos = post.get("position")
    pre_pos_str = f"#{float(pre_pos):.1f}" if pre_pos is not None else "n/a"
    post_pos_str = f"#{float(post_pos):.1f}" if post_pos is not None else "n/a"
    pos_cell = f"{pre_pos_str} &rarr; {post_pos_str}"
    return imp_cell, clicks_cell, ctr_cell, pos_cell


def _render_experiment_row(exp: dict[str, Any], default_category: str = "all") -> str:
    title = escape(str(exp.get("title") or exp.get("url_path") or ""))
    raw_url_path = str(exp.get("url_path") or "")
    display_path = f"{raw_url_path}*" if exp.get("match") == "prefix" and raw_url_path else raw_url_path
    url_path = escape(display_path)
    updated_date = escape(str(exp.get("updated_date") or ""))
    note = escape(str(exp.get("note") or ""))
    status = str(exp.get("status") or "pending")
    window_days = int(exp.get("window_days") or 0)
    target_days = int(exp.get("target_days") or 28)

    if status == "complete":
        status_pill = f'<span class="pill delta-up">Done ({target_days}d)</span>'
    elif status == "early":
        status_pill = f'<span class="pill delta-flat">{window_days}d / {target_days}d</span>'
    else:
        status_pill = f'<span class="pill delta-flat">Waiting (0/{target_days}d)</span>'

    note_line = (
        f"<div class='row-sub'>{updated_date} &middot; {note}</div>"
        if note
        else f"<div class='row-sub'>{updated_date}</div>"
    )

    if status == "pending" or not exp.get("pre") or not exp.get("post"):
        base = exp.get("baseline") or {}
        if base:
            imp_cell = f'{int(base.get("impressions", 0)):,} <span class="muted">(28d base)</span>'
            clicks_cell = f'{int(base.get("clicks", 0)):,}'
            ctr_cell = f'{float(base.get("ctr", 0)):.2f}%'
            pos_val = base.get("position")
            pos_cell = f"#{float(pos_val):.1f}" if pos_val is not None else "n/a"
        else:
            imp_cell = clicks_cell = ctr_cell = pos_cell = '<span class="muted">waiting</span>'
    else:
        imp_cell, clicks_cell, ctr_cell, pos_cell = _format_before_after_cells(
            exp["pre"], exp["post"], window_days
        )

    category = classify_experiment_category(exp)
    hidden_attr = "" if default_category == "all" or category == default_category else " hidden"
    return (
        f'<tr data-exp-cat="{escape(category)}"{hidden_attr}>'
        f"<td><div class='row-title'>{title}</div><div class='row-sub'>{url_path}</div>{note_line}</td>"
        f"<td>{status_pill}</td>"
        f"<td class='num'>{imp_cell}</td>"
        f"<td class='num'>{clicks_cell}</td>"
        f"<td class='num'>{ctr_cell}</td>"
        f"<td class='num'>{pos_cell}</td>"
        "</tr>"
    )


def _pick_default_experiment_filter(counts: dict[str, int]) -> str:
    for preferred in ("recipes", "blog"):
        if counts.get(preferred, 0) > 0:
            return preferred
    return "all"


def _render_experiment_filters(
    experiments: list[dict[str, Any]],
) -> tuple[str, str, dict[str, int]]:
    counts: dict[str, int] = {"all": len(experiments)}
    for exp in experiments:
        cat = classify_experiment_category(exp)
        counts[cat] = counts.get(cat, 0) + 1

    default_cat = _pick_default_experiment_filter(counts)
    filter_defs = list(EXPERIMENT_FILTERS)
    if counts.get("other", 0) > 0:
        filter_defs.append(("other", "Other"))

    buttons = []
    for key, label in filter_defs:
        is_default = key == default_cat
        cls = "filter-btn is-active" if is_default else "filter-btn"
        pressed = "true" if is_default else "false"
        buttons.append(
            f'<button type="button" class="{cls}" data-exp-filter="{escape(key)}" '
            f'aria-pressed="{pressed}">{escape(label)} '
            f'<span class="filter-count">{counts.get(key, 0)}</span></button>'
        )
    html = (
        '<div class="filter-bar" data-exp-filters role="group" '
        f'aria-label="Filter tracked search changes">{"".join(buttons)}</div>'
    )
    return html, default_cat, counts


def _render_section_rollups_block(
    rollups: list[dict[str, Any]], error: str | None
) -> str:
    if error:
        return f'<p class="empty">Section rollups unavailable: {escape(str(error))}</p>'
    if not rollups:
        return ""
    rows = []
    for item in rollups:
        raw_path = str(item.get("url_path") or "")
        display_path = f"{raw_path}*" if raw_path else ""
        window_days = int(item.get("window_days") or 28)
        imp_cell, clicks_cell, ctr_cell, pos_cell = _format_before_after_cells(
            item.get("pre") or {}, item.get("post") or {}, window_days
        )
        range_sub = (
            f"{escape(str(item.get('pre_start', '')))}..{escape(str(item.get('pre_end', '')))} "
            f"&rarr; {escape(str(item.get('post_start', '')))}..{escape(str(item.get('post_end', '')))}"
        )
        rows.append(
            "<tr>"
            f"<td><div class='row-title'>{escape(str(item.get('title') or display_path))}</div>"
            f"<div class='row-sub'>{escape(display_path)} &middot; {range_sub}</div></td>"
            f"<td><span class='pill delta-flat'>Rolling {window_days}d</span></td>"
            f"<td class='num'>{imp_cell}</td>"
            f"<td class='num'>{clicks_cell}</td>"
            f"<td class='num'>{ctr_cell}</td>"
            f"<td class='num'>{pos_cell}</td>"
            "</tr>"
        )
    return (
        '<div class="subblock">'
        "<h3>Whole-Section Rollups (Last 28d vs. Prior 28d)</h3>"
        '<p class="section-desc">All pages under /recipes/* and /blog/* combined, comparing the last 28 days to the 28 days before that. Hover any column header for a plain-English reminder.</p>'
        "<table><thead><tr><th>Section</th><th>Window</th>"
        f"{_render_tip_th('Impressions', 'impressions')}"
        f"{_render_tip_th('Clicks', 'clicks')}"
        f"{_render_tip_th('CTR', 'ctr')}"
        f"{_render_tip_th('Avg Spot', 'avg_spot')}</tr></thead>"
        f"<tbody>{''.join(rows)}</tbody></table>"
        "</div>"
    )


def _render_tracked_experiments_section(
    experiments: list[dict[str, Any]],
    error: str | None,
    rollups: list[dict[str, Any]] | None = None,
    rollups_error: str | None = None,
) -> str:
    rollups_html = _render_section_rollups_block(rollups or [], rollups_error)
    if error:
        body = f'{rollups_html}<p class="empty">Tracked experiments unavailable: {escape(str(error))}</p>'
    elif not experiments and not rollups_html:
        return ""
    elif not experiments:
        body = rollups_html
    else:
        filters_html, default_cat, counts = _render_experiment_filters(experiments)
        rows = "".join(_render_experiment_row(exp, default_cat) for exp in experiments)
        empty_hidden = " hidden" if counts.get(default_cat, 0) > 0 else ""
        body = (
            f"{rollups_html}"
            '<p class="section-desc">Compares Google Search traffic before and after each new post or page edit using equal day counts (growing day by day up to 28d). Built automatically from published post dates, updatedDate frontmatter, and ops/ideas/tracked-refreshes.json.</p>'
            f"{filters_html}"
            "<table><thead><tr><th>Page &amp; Change</th><th>Window</th>"
            f"{_render_tip_th('Impressions', 'impressions')}"
            f"{_render_tip_th('Clicks', 'clicks')}"
            f"{_render_tip_th('CTR', 'ctr')}"
            f"{_render_tip_th('Avg Spot', 'avg_spot')}</tr></thead>"
            f"<tbody>{rows}</tbody></table>"
            f'<p class="empty" id="exp-filter-empty"{empty_hidden}>No tracked search changes in this category yet.</p>'
        )
    return (
        '<section class="card">'
        "<h2>Tracked Search Changes (Before vs. After)</h2>"
        f"{body}"
        "</section>"
    )


def _render_event_detail_cell(item: dict[str, Any]) -> str:
    from_url = str(item.get("from_url") or "").strip()
    to_url = str(item.get("to_url") or "").strip()
    location = str(item.get("location") or "").strip()
    if from_url or to_url:
        parts = []
        if item.get("event") != "link_click" and item.get("detail"):
            parts.append(f'<div class="row-title">{escape(str(item["detail"]))}</div>')
        if from_url:
            parts.append(f'<div class="url-line"><span class="url-tag">From</span> {escape(from_url)}</div>')
        if to_url:
            parts.append(f'<div class="url-line"><span class="url-tag">To</span> {escape(to_url)}</div>')
        if location and item.get("event") == "link_click":
            parts.append(f'<div class="row-sub">section: {escape(location)}</div>')
        return "".join(parts)
    return escape(str(item.get("detail") or "(no detail)"))


def _render_kpi_card(label: str, value_str: str, delta_text: str, delta_cls: str) -> str:
    help_text = KPI_DESCRIPTIONS.get(label, "")
    help_html = f'<div class="kpi-help">{escape(help_text)}</div>' if help_text else ""
    return (
        '<div class="kpi">'
        f'<div class="kpi-label">{escape(label)}</div>'
        f'<div class="kpi-value">{escape(value_str)}</div>'
        f'<div class="kpi-delta {escape(delta_cls)}">{escape(delta_text)}</div>'
        f"{help_html}"
        "</div>"
    )


def _render_cloudflare_body(cf: dict[str, Any] | None, cf_error: str | None, ga_views: int) -> str:
    if cf:
        cf_pvs = int(cf.get("page_views", 0))
        gap_note = (
            f"GA4 saw {ga_views:,} of {cf_pvs:,} edge page views"
            if cf_pvs > 0
            else "No edge page views recorded in this window"
        )
        cards = (
            ("Edge Page Views", cf_pvs),
            ("Edge Uniques (sum of daily)", int(cf.get("unique_visitors", 0))),
            ("XML / RSS Requests", int(cf.get("xml_feed_requests", 0))),
            ("Total HTTP Requests", int(cf.get("total_requests", 0))),
        )
        card_html = "".join(
            '<div class="mini-stat">'
            f'<div class="mini-label">{escape(label)}</div>'
            f'<div class="mini-val">{val:,}</div>'
            f'<div class="mini-help">{escape(CLOUDFLARE_CARD_DESCRIPTIONS[label])}</div>'
            "</div>"
            for label, val in cards
        )
        return (
            f'<div class="mini-grid">{card_html}</div>'
            f'<p class="muted">{escape(gap_note)} (Cloudflare counts ad-blocker browsers, RSS readers, and bots).</p>'
        )
    if cf_error:
        return f'<p class="empty">{escape(cf_error)}</p>'
    return '<p class="empty">Cloudflare edge metrics not configured.</p>'


def _render_events_body(events: dict[str, Any]) -> str:
    totals = events.get("totals", {})
    event_cards = "".join(
        f'<button type="button" class="mini-stat mini-stat-btn" '
        f'data-event-filter="{escape(k)}" aria-pressed="false">'
        f'<div class="mini-label">{escape(EVENT_LABELS.get(k, k))}</div>'
        f'<div class="mini-val">{int(v):,}</div>'
        "</button>"
        for k, v in totals.items()
    )
    details = events.get("details", [])
    event_detail_rows = "".join(
        f'<tr data-event-type="{escape(str(d["event"]))}"'
        f'{" hidden" if idx >= DEFAULT_ALL_EVENT_ROWS else ""}>'
        f'<td>{escape(EVENT_LABELS.get(d["event"], d["event"]))}</td>'
        f"<td>{_render_event_detail_cell(d)}</td>"
        f'<td class="num">{d["count"]:,}</td></tr>'
        for idx, d in enumerate(details)
    )
    if event_detail_rows:
        status_text = (
            f"Showing top {min(len(details), DEFAULT_ALL_EVENT_ROWS)} of {len(details)} click rows (all types)"
            if len(details) > DEFAULT_ALL_EVENT_ROWS
            else f"Showing all {len(details)} click rows"
        )
        table_block = (
            '<div class="event-filter-bar">'
            f'<span class="muted" id="event-filter-status">{escape(status_text)}</span>'
            '<button type="button" class="filter-btn filter-btn-sm" id="event-filter-reset" hidden>Show all</button>'
            "</div>"
            '<table id="event-details-table"><thead><tr><th>Event</th><th>Detail</th><th class="num">Count</th></tr></thead>'
            f"<tbody>{event_detail_rows}</tbody></table>"
            '<p class="empty" id="event-filter-empty" hidden>No recorded details for this click type in this window.</p>'
        )
    else:
        table_block = '<p class="empty">No custom click details recorded yet (these new events start filling in after recent deploys).</p>'

    return (
        '<div class="mini-grid" data-event-filters role="group" aria-label="Filter site clicks by type">'
        f"{event_cards}</div>"
        f"{table_block}"
    )


def _render_gsc_body(gsc_queries: list[dict[str, Any]], gsc_error: str | None) -> str:
    if gsc_error:
        return f'<p class="empty">Search Console unavailable: {escape(str(gsc_error))}</p>'
    if not gsc_queries:
        return '<p class="empty">No Search Console query data returned for this window.</p>'
    q_rows = []
    for q in gsc_queries[:15]:
        clicks = int(q.get("clicks", 0))
        impressions = int(q.get("impressions", 0))
        ctr = (
            float(q["ctr_pct"])
            if q.get("ctr_pct") is not None
            else ((clicks / impressions) * 100 if impressions > 0 else 0.0)
        )
        q_rows.append(
            f'<tr><td>{escape(q["query"])}</td>'
            f'<td class="num">{clicks:,}</td>'
            f'<td class="num">{impressions:,}</td>'
            f'<td class="num">{ctr:.1f}%</td>'
            f'<td class="num">#{float(q["position"]):.1f}</td></tr>'
        )
    return (
        "<table><thead><tr><th>Google Search Query</th>"
        f"{_render_tip_th('Clicks', 'clicks')}"
        f"{_render_tip_th('Impressions', 'impressions')}"
        f"{_render_tip_th('CTR', 'ctr')}"
        f"{_render_tip_th('Avg Spot', 'avg_spot')}</tr></thead>"
        f"<tbody>{''.join(q_rows)}</tbody></table>"
    )


def render_dashboard_html(data: dict[str, Any]) -> str:
    """Render normalized analytics payload into a self-contained HTML string."""
    meta = data.get("meta", {})
    days = int(meta.get("days", 30))
    site = meta.get("site", "eddiewelker.com")
    generated_at = str(meta.get("generated_at", ""))[:19].replace("T", " ")

    summary = data.get("summary", {})
    cur = summary.get("current", {})
    prior = summary.get("prior", {})

    cur_sessions = cur.get("sessions", 0)
    prior_sessions = prior.get("sessions", 0)
    cur_engaged = cur.get("engaged_sessions", 0)
    prior_engaged = prior.get("engaged_sessions", 0)
    cur_avg_eng = (cur.get("engagement_seconds", 0.0) / cur_sessions) if cur_sessions > 0 else 0.0
    prior_avg_eng = (
        (prior.get("engagement_seconds", 0.0) / prior_sessions) if prior_sessions > 0 else 0.0
    )

    kpis_html = "".join(
        [
            _render_kpi_card("Engaged Visits", f"{cur_engaged:,}", *format_delta(cur_engaged, prior_engaged, days)),
            _render_kpi_card("People", f"{cur.get('users', 0):,}", *format_delta(cur.get("users", 0), prior.get("users", 0), days)),
            _render_kpi_card("Page Views", f"{cur.get('views', 0):,}", *format_delta(cur.get("views", 0), prior.get("views", 0), days)),
            _render_kpi_card("All Visits", f"{cur_sessions:,}", *format_delta(cur_sessions, prior_sessions, days)),
            _render_kpi_card("Avg Time per Visit", format_duration(cur_avg_eng), *format_delta(cur_avg_eng, prior_avg_eng, days)),
        ]
    )

    # Top pages rows
    pages_rows = []
    for p in data.get("top_pages", [])[:15]:
        delta_txt, delta_cls = format_delta(p.get("views", 0), p.get("prior_views", 0), days)
        pages_rows.append(
            "<tr>"
            f'<td><div class="row-title">{escape(p.get("title", ""))}</div>'
            f'<div class="row-sub">{escape(p.get("path", "/"))}</div></td>'
            f'<td class="num">{p.get("views", 0):,}</td>'
            f'<td class="num"><span class="pill {delta_cls}">{escape(delta_txt.split(" vs ")[0])}</span></td>'
            f'<td class="num">{p.get("users", 0):,}</td>'
            f'<td class="num">{escape(format_duration(p.get("avg_engagement_seconds", 0.0)))}</td>'
            "</tr>"
        )
    pages_table = (
        "<table><thead><tr><th>Page</th><th class='num'>Views</th><th class='num'>Change</th>"
        "<th class='num'>People</th><th class='num'>Avg Time</th></tr></thead>"
        f"<tbody>{''.join(pages_rows)}</tbody></table>"
        if pages_rows
        else '<p class="empty">No page views recorded in this window.</p>'
    )

    # Referrers rows
    ref_rows = []
    for r in data.get("referrers", [])[:12]:
        delta_txt, delta_cls = format_delta(r.get("sessions", 0), r.get("prior_sessions", 0), days)
        ref_rows.append(
            "<tr>"
            f'<td><div class="row-title">{escape(r.get("label", ""))}</div>'
            f'<div class="row-sub">{escape(r.get("category", ""))}</div></td>'
            f'<td class="num">{r.get("engaged_sessions", 0):,}</td>'
            f'<td class="num">{r.get("sessions", 0):,}</td>'
            f'<td class="num"><span class="pill {delta_cls}">{escape(delta_txt.split(" vs ")[0])}</span></td>'
            f'<td class="num">{r.get("users", 0):,}</td>'
            "</tr>"
        )
    refs_table = (
        "<table><thead><tr><th>Source</th><th class='num'>Engaged</th><th class='num'>Visits</th>"
        "<th class='num'>Change</th><th class='num'>People</th></tr></thead>"
        f"<tbody>{''.join(ref_rows)}</tbody></table>"
        if ref_rows
        else '<p class="empty">No referrer data recorded in this window.</p>'
    )

    # Geography
    geo = data.get("geography", {})
    country_rows = "".join(
        f'<tr><td>{escape(c["country"])}</td><td class="num">{c.get("engaged_sessions", 0):,}</td>'
        f'<td class="num">{c["users"]:,}</td><td class="num">{c["views"]:,}</td></tr>'
        for c in geo.get("countries", [])[:10]
    )
    city_rows = "".join(
        f'<tr><td>{escape(c["city"])} <span class="muted">({escape(c["country"])})</span></td>'
        f'<td class="num">{c.get("engaged_sessions", 0):,}</td>'
        f'<td class="num">{c["users"]:,}</td><td class="num">{c["views"]:,}</td></tr>'
        for c in geo.get("cities", [])[:10]
    )

    cf_body = _render_cloudflare_body(
        data.get("cloudflare"), data.get("cloudflare_error"), int(cur.get("views", 0))
    )
    events_body = _render_events_body(data.get("custom_events", {}))
    gsc_body = _render_gsc_body(data.get("search_queries", []), data.get("gsc_error"))

    experiments_section = _render_tracked_experiments_section(
        data.get("tracked_experiments", []),
        data.get("tracked_experiments_error"),
        data.get("search_section_rollups", []),
        data.get("search_section_rollups_error"),
    )

    chart_svg = render_traffic_svg(data.get("daily", []))

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{escape(site)} - Site Stats ({days} days)</title>
  <style>
    :root {{
      --bg: #f8fafc;
      --card: #ffffff;
      --text: #0f172a;
      --muted: #64748b;
      --border: #e2e8f0;
      --up: #15803d;
      --up-bg: #dcfce7;
      --down: #b91c1c;
      --down-bg: #fee2e2;
      --flat: #475569;
      --flat-bg: #f1f5f9;
    }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      padding: 28px 20px 48px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.45;
    }}
    .wrap {{ max-width: 1120px; margin: 0 auto; }}
    header {{
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: baseline;
      gap: 12px;
      margin-bottom: 20px;
    }}
    h1 {{ margin: 0; font-size: 1.5rem; letter-spacing: -0.02em; }}
    .meta {{ color: var(--muted); font-size: 0.9rem; }}
    .kpis {{
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 14px;
      margin-bottom: 18px;
    }}
    .kpi, .card {{
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 16px 18px;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
    }}
    .kpi-label {{ font-size: 0.85rem; color: var(--muted); font-weight: 500; }}
    .kpi-value {{ font-size: 1.7rem; font-weight: 700; margin: 4px 0; }}
    .kpi-delta {{ font-size: 0.8rem; font-weight: 600; }}
    .kpi-help {{ font-size: 0.76rem; color: var(--muted); margin-top: 8px; line-height: 1.35; }}
    .delta-up {{ color: var(--up); }}
    .delta-down {{ color: var(--down); }}
    .delta-flat {{ color: var(--flat); }}
    .card {{ margin-bottom: 18px; }}
    .card h2 {{ margin: 0 0 6px; font-size: 1.05rem; }}
    .card h3 {{ margin: 0 0 4px; font-size: 0.92rem; color: var(--text); }}
    .section-desc {{ margin: 0 0 12px; font-size: 0.82rem; color: var(--muted); line-height: 1.4; }}
    .subblock {{ margin: 0 0 18px; padding-bottom: 14px; border-bottom: 1px solid var(--border); }}
    .legend {{ font-size: 0.82rem; color: var(--muted); margin-bottom: 8px; }}
    .swatch {{ display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 5px; vertical-align: middle; }}
    .chart-svg {{ width: 100%; height: auto; display: block; }}
    .grid-2 {{
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(420px, 1fr));
      gap: 18px;
    }}
    table {{ width: 100%; border-collapse: collapse; font-size: 0.9rem; }}
    th {{
      text-align: left;
      font-size: 0.78rem;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: var(--muted);
      border-bottom: 1px solid var(--border);
      padding: 6px 8px 8px 0;
    }}
    td {{ padding: 8px 8px 8px 0; border-bottom: 1px solid #f1f5f9; vertical-align: top; }}
    tr:last-child td {{ border-bottom: none; }}
    .num {{ text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }}
    .row-title {{ font-weight: 500; }}
    .row-sub, .muted {{ font-size: 0.8rem; color: var(--muted); }}
    .pill {{
      display: inline-block;
      padding: 2px 7px;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 600;
    }}
    .pill.delta-up {{ background: var(--up-bg); }}
    .pill.delta-down {{ background: var(--down-bg); }}
    .pill.delta-flat {{ background: var(--flat-bg); }}
    .mini-grid {{
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 10px;
      margin-bottom: 14px;
    }}
    .mini-stat {{ background: #f8fafc; border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; }}
    .mini-stat-btn {{
      appearance: none;
      width: 100%;
      text-align: left;
      font: inherit;
      color: inherit;
      cursor: pointer;
      transition: border-color 0.12s ease, background-color 0.12s ease;
    }}
    .mini-stat-btn:hover {{ border-color: #94a3b8; background: #f1f5f9; }}
    .mini-stat-btn:focus-visible {{ outline: 2px solid #2563eb; outline-offset: 2px; }}
    .mini-stat-btn.is-active {{
      background: var(--text);
      border-color: var(--text);
      color: #ffffff;
    }}
    .mini-stat-btn.is-active .mini-label {{ color: #cbd5e1; }}
    .mini-label {{ font-size: 0.78rem; color: var(--muted); }}
    .mini-val {{ font-size: 1.25rem; font-weight: 700; margin-top: 2px; }}
    .mini-help {{ font-size: 0.74rem; color: var(--muted); margin-top: 6px; line-height: 1.32; }}
    .event-filter-bar {{
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin: 0 0 8px;
    }}
    .filter-btn-sm {{ padding: 3px 10px; font-size: 0.76rem; }}
    .tip {{
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      cursor: help;
      border-bottom: 1px dotted #94a3b8;
    }}
    .tip:focus-visible {{ outline: 2px solid #2563eb; outline-offset: 2px; border-radius: 3px; }}
    .tip-icon {{
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 14px;
      height: 14px;
      border-radius: 999px;
      background: #e2e8f0;
      color: #334155;
      font-size: 0.65rem;
      font-weight: 700;
      line-height: 1;
      text-transform: none;
    }}
    .tip::after {{
      content: attr(data-tip);
      position: absolute;
      bottom: calc(100% + 8px);
      right: 0;
      width: 240px;
      padding: 8px 10px;
      border-radius: 8px;
      background: #0f172a;
      color: #f8fafc;
      font-size: 0.76rem;
      font-weight: 400;
      line-height: 1.4;
      text-align: left;
      text-transform: none;
      letter-spacing: normal;
      white-space: normal;
      box-shadow: 0 8px 20px rgba(15, 23, 42, 0.22);
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
      transition: opacity 0.12s ease;
      z-index: 20;
    }}
    .tip:hover::after, .tip:focus-visible::after {{ opacity: 1; visibility: visible; }}
    .empty {{ color: var(--muted); font-size: 0.9rem; margin: 6px 0 0; }}
    .filter-bar {{
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin: 0 0 12px;
    }}
    .filter-btn {{
      appearance: none;
      border: 1px solid var(--border);
      background: #f8fafc;
      color: var(--text);
      border-radius: 999px;
      padding: 5px 12px;
      font-size: 0.82rem;
      font-weight: 500;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }}
    .filter-btn:hover {{ border-color: #94a3b8; background: #f1f5f9; }}
    .filter-btn.is-active {{
      background: var(--text);
      border-color: var(--text);
      color: #ffffff;
    }}
    .filter-count {{
      font-size: 0.75rem;
      opacity: 0.75;
      font-variant-numeric: tabular-nums;
    }}
    .url-line {{
      font-size: 0.84rem;
      overflow-wrap: anywhere;
      line-height: 1.35;
    }}
    .url-tag {{
      display: inline-block;
      min-width: 34px;
      font-size: 0.7rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: var(--muted);
    }}
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <h1>{escape(site)} Stats: Last {days} Days</h1>
      <div class="meta">Updated {escape(generated_at)} UTC &middot; Spam &amp; local previews filtered out</div>
    </header>

    <section class="kpis">{kpis_html}</section>

    <section class="card">
      <h2>Traffic Over Time</h2>
      <p class="section-desc">{escape(SECTION_DESCRIPTIONS["traffic"])}</p>
      <div class="legend">
        <span class="swatch" style="background:#93c5fd"></span>Page Views &nbsp;&nbsp;
        <span class="swatch" style="background:#1d4ed8"></span>People (hover any day for numbers)
      </div>
      {chart_svg}
    </section>

    <div class="grid-2">
      <section class="card">
        <h2>What People Read</h2>
        <p class="section-desc">{escape(SECTION_DESCRIPTIONS["top_pages"])}</p>
        {pages_table}
      </section>

      <section class="card">
        <h2>Where People Come From</h2>
        <p class="section-desc">{escape(SECTION_DESCRIPTIONS["referrers"])}</p>
        {refs_table}
      </section>
    </div>

    <div class="grid-2">
      <section class="card">
        <h2>Where People Are (Countries)</h2>
        <p class="section-desc">{escape(SECTION_DESCRIPTIONS["countries"])}</p>
        {f"<table><thead><tr><th>Country</th><th class='num'>Engaged</th><th class='num'>People</th><th class='num'>Views</th></tr></thead><tbody>{country_rows}</tbody></table>" if country_rows else '<p class="empty">No country data yet.</p>'}
      </section>

      <section class="card">
        <h2>Where People Are (Cities)</h2>
        <p class="section-desc">{escape(SECTION_DESCRIPTIONS["cities"])}</p>
        {f"<table><thead><tr><th>City</th><th class='num'>Engaged</th><th class='num'>People</th><th class='num'>Views</th></tr></thead><tbody>{city_rows}</tbody></table>" if city_rows else '<p class="empty">No city data yet.</p>'}
      </section>
    </div>

    <section class="card">
      <h2>Edge Traffic &amp; Invisible Readers (Cloudflare)</h2>
      <p class="section-desc">{escape(SECTION_DESCRIPTIONS["cloudflare"])}</p>
      {cf_body}
    </section>

    <div class="grid-2">
      <section class="card">
        <h2>What People Click on Your Site</h2>
        <p class="section-desc">{escape(SECTION_DESCRIPTIONS["events"])}</p>
        {events_body}
      </section>

      <section class="card">
        <h2>What People Searched on Google</h2>
        <p class="section-desc">{escape(SECTION_DESCRIPTIONS["search_queries"])}</p>
        {gsc_body}
      </section>
    </div>

    {experiments_section}
  </div>
  <script>
    (() => {{
      const bar = document.querySelector("[data-exp-filters]");
      if (bar) {{
        const buttons = Array.from(bar.querySelectorAll("button[data-exp-filter]"));
        const rows = Array.from(document.querySelectorAll("tr[data-exp-cat]"));
        const emptyMsg = document.getElementById("exp-filter-empty");
        const applyFilter = (category) => {{
          let visible = 0;
          rows.forEach((row) => {{
            const show = category === "all" || row.dataset.expCat === category;
            row.hidden = !show;
            if (show) visible += 1;
          }});
          buttons.forEach((btn) => {{
            const active = btn.dataset.expFilter === category;
            btn.classList.toggle("is-active", active);
            btn.setAttribute("aria-pressed", String(active));
          }});
          if (emptyMsg) emptyMsg.hidden = visible > 0;
        }};
        bar.addEventListener("click", (event) => {{
          const btn = event.target.closest("button[data-exp-filter]");
          if (btn) applyFilter(btn.dataset.expFilter);
        }});
      }}

      const eventGrid = document.querySelector("[data-event-filters]");
      if (eventGrid) {{
        const cards = Array.from(eventGrid.querySelectorAll("button[data-event-filter]"));
        const rows = Array.from(document.querySelectorAll("tr[data-event-type]"));
        const table = document.getElementById("event-details-table");
        const statusEl = document.getElementById("event-filter-status");
        const resetBtn = document.getElementById("event-filter-reset");
        const emptyMsg = document.getElementById("event-filter-empty");
        const allLimit = {DEFAULT_ALL_EVENT_ROWS};
        let activeType = null;

        const applyEventFilter = (nextType) => {{
          activeType = nextType === activeType ? null : nextType;
          let visible = 0;
          rows.forEach((row, idx) => {{
            const show = activeType === null ? idx < allLimit : row.dataset.eventType === activeType;
            row.hidden = !show;
            if (show) visible += 1;
          }});
          cards.forEach((card) => {{
            const isActive = activeType !== null && card.dataset.eventFilter === activeType;
            card.classList.toggle("is-active", isActive);
            card.setAttribute("aria-pressed", String(isActive));
          }});
          if (table) table.hidden = visible === 0;
          if (emptyMsg) emptyMsg.hidden = visible > 0;
          if (resetBtn) resetBtn.hidden = activeType === null;
          if (statusEl) {{
            if (activeType === null) {{
              statusEl.textContent =
                rows.length > allLimit
                  ? `Showing top ${{allLimit}} of ${{rows.length}} click rows (all types)`
                  : `Showing all ${{rows.length}} click rows`;
            }} else {{
              const activeCard = cards.find((c) => c.dataset.eventFilter === activeType);
              const label = activeCard ? activeCard.querySelector(".mini-label").textContent : activeType;
              statusEl.textContent = `Filtered to ${{label}} (${{visible}} ${{visible === 1 ? "row" : "rows"}})`;
            }}
          }}
        }};

        eventGrid.addEventListener("click", (event) => {{
          const card = event.target.closest("button[data-event-filter]");
          if (card) applyEventFilter(card.dataset.eventFilter);
        }});
        if (resetBtn) {{
          resetBtn.addEventListener("click", () => applyEventFilter(activeType));
        }}
      }}
    }})();
  </script>
</body>
</html>
"""


def open_in_firefox(html_path: Path) -> None:
    """Open the generated HTML file in Firefox on macOS, falling back to default browser."""
    uri = html_path.resolve().as_uri()
    if shutil.which("open"):
        result = subprocess.run(["open", "-a", "Firefox", str(html_path)], check=False)
        if result.returncode == 0:
            return
    webbrowser.open(uri)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Render analytics JSON into dashboard.html")
    parser.add_argument("--input", type=Path, default=DEFAULT_INPUT_PATH, help="Input JSON path")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT_PATH, help="Output HTML path")
    parser.add_argument("--no-open", action="store_true", help="Do not open dashboard in Firefox")
    args, _ = parser.parse_known_args(argv)
    return args


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    payload = json.loads(args.input.read_text(encoding="utf-8"))
    html_text = render_dashboard_html(payload)
    args.output.write_text(html_text, encoding="utf-8")
    print(f"Rendered dashboard to {args.output}")
    if not args.no_open:
        open_in_firefox(args.output)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
