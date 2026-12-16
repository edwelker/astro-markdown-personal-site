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
    ("all", "All"),
    ("blog", "Blog"),
    ("recipes", "Recipes"),
    ("about", "About"),
    ("tools", "Gas / Sports / API"),
)
TOOL_PATH_PREFIXES = ("/gas", "/sports", "/api")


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


def _render_experiment_row(exp: dict[str, Any]) -> str:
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

    note_line = f"<div class='row-sub'>{updated_date} &middot; {note}</div>" if note else f"<div class='row-sub'>{updated_date}</div>"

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
        pre = exp["pre"]
        post = exp["post"]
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

    category = classify_experiment_category(exp)
    return (
        f'<tr data-exp-cat="{escape(category)}">'
        f"<td><div class='row-title'>{title}</div><div class='row-sub'>{url_path}</div>{note_line}</td>"
        f"<td>{status_pill}</td>"
        f"<td class='num'>{imp_cell}</td>"
        f"<td class='num'>{clicks_cell}</td>"
        f"<td class='num'>{ctr_cell}</td>"
        f"<td class='num'>{pos_cell}</td>"
        "</tr>"
    )


def _render_experiment_filters(experiments: list[dict[str, Any]]) -> str:
    counts: dict[str, int] = {"all": len(experiments)}
    for exp in experiments:
        cat = classify_experiment_category(exp)
        counts[cat] = counts.get(cat, 0) + 1

    filter_defs = list(EXPERIMENT_FILTERS)
    if counts.get("other", 0) > 0:
        filter_defs.append(("other", "Other"))

    buttons = []
    for key, label in filter_defs:
        is_default = key == "all"
        cls = "filter-btn is-active" if is_default else "filter-btn"
        pressed = "true" if is_default else "false"
        buttons.append(
            f'<button type="button" class="{cls}" data-exp-filter="{escape(key)}" '
            f'aria-pressed="{pressed}">{escape(label)} '
            f'<span class="filter-count">{counts.get(key, 0)}</span></button>'
        )
    return f'<div class="filter-bar" data-exp-filters role="group" aria-label="Filter tracked search changes">{"".join(buttons)}</div>'


def _render_tracked_experiments_section(
    experiments: list[dict[str, Any]], error: str | None
) -> str:
    if error:
        body = f'<p class="empty">Tracked experiments unavailable: {escape(str(error))}</p>'
    elif not experiments:
        return ""
    else:
        filters_html = _render_experiment_filters(experiments)
        rows = "".join(_render_experiment_row(exp) for exp in experiments)
        body = (
            '<p class="muted" style="margin:0 0 10px">Symmetric Google Search before vs. after windows from published updatedDate frontmatter and ops/ideas/tracked-refreshes.json (grows day by day up to 28d).</p>'
            f"{filters_html}"
            "<table><thead><tr><th>Page &amp; Change</th><th>Window</th>"
            "<th class='num'>Impressions</th><th class='num'>Clicks</th>"
            "<th class='num'>CTR</th><th class='num'>Avg Spot</th></tr></thead>"
            f"<tbody>{rows}</tbody></table>"
            '<p class="empty" id="exp-filter-empty" hidden>No tracked search changes in this category yet.</p>'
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
    return (
        '<div class="kpi">'
        f'<div class="kpi-label">{escape(label)}</div>'
        f'<div class="kpi-value">{escape(value_str)}</div>'
        f'<div class="kpi-delta {escape(delta_cls)}">{escape(delta_text)}</div>'
        "</div>"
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

    # Cloudflare Edge Traffic (server-side: includes RSS & ad-blocker visitors)
    cf = data.get("cloudflare")
    cf_error = data.get("cloudflare_error")
    if cf:
        ga_views = int(cur.get("views", 0))
        cf_pvs = int(cf.get("page_views", 0))
        gap_note = (
            f"GA4 saw {ga_views:,} of {cf_pvs:,} edge page views"
            if cf_pvs > 0
            else "No edge page views recorded in this window"
        )
        cf_body = (
            '<div class="mini-grid">'
            f'<div class="mini-stat"><div class="mini-label">Edge Page Views</div><div class="mini-val">{cf_pvs:,}</div></div>'
            f'<div class="mini-stat"><div class="mini-label">Edge Uniques (sum of daily)</div><div class="mini-val">{int(cf.get("unique_visitors", 0)):,}</div></div>'
            f'<div class="mini-stat"><div class="mini-label">XML / RSS Requests</div><div class="mini-val">{int(cf.get("xml_feed_requests", 0)):,}</div></div>'
            f'<div class="mini-stat"><div class="mini-label">Total HTTP Requests</div><div class="mini-val">{int(cf.get("total_requests", 0)):,}</div></div>'
            "</div>"
            f'<p class="muted">{escape(gap_note)} (Cloudflare counts ad-blocker browsers, RSS readers, and bots).</p>'
        )
    elif cf_error:
        cf_body = f'<p class="empty">{escape(cf_error)}</p>'
    else:
        cf_body = '<p class="empty">Cloudflare edge metrics not configured.</p>'

    # Custom events
    events = data.get("custom_events", {})
    totals = events.get("totals", {})
    event_cards = "".join(
        '<div class="mini-stat">'
        f'<div class="mini-label">{escape(EVENT_LABELS.get(k, k))}</div>'
        f'<div class="mini-val">{int(v):,}</div>'
        "</div>"
        for k, v in totals.items()
    )
    event_detail_rows = "".join(
        f'<tr><td>{escape(EVENT_LABELS.get(d["event"], d["event"]))}</td>'
        f"<td>{_render_event_detail_cell(d)}</td>"
        f'<td class="num">{d["count"]:,}</td></tr>'
        for d in events.get("details", [])[:20]
    )
    events_body = (
        f'<div class="mini-grid">{event_cards}</div>'
        + (
            "<table><thead><tr><th>Event</th><th>Detail</th><th class='num'>Count</th></tr></thead>"
            f"<tbody>{event_detail_rows}</tbody></table>"
            if event_detail_rows
            else '<p class="empty">No custom click details recorded yet (these new events start filling in after recent deploys).</p>'
        )
    )

    # Google Search Console queries
    gsc_queries = data.get("search_queries", [])
    gsc_error = data.get("gsc_error")
    if gsc_error:
        gsc_body = f'<p class="empty">Search Console unavailable: {escape(str(gsc_error))}</p>'
    elif not gsc_queries:
        gsc_body = '<p class="empty">No Search Console query data returned for this window.</p>'
    else:
        q_rows = "".join(
            f'<tr><td>{escape(q["query"])}</td>'
            f'<td class="num">{q["clicks"]:,}</td>'
            f'<td class="num">{q["impressions"]:,}</td>'
            f'<td class="num">{q["position"]:.1f}</td></tr>'
            for q in gsc_queries[:15]
        )
        gsc_body = (
            "<table><thead><tr><th>Google Search Query</th><th class='num'>Clicks</th>"
            "<th class='num'>Impressions</th><th class='num'>Avg Rank</th></tr></thead>"
            f"<tbody>{q_rows}</tbody></table>"
        )

    experiments_section = _render_tracked_experiments_section(
        data.get("tracked_experiments", []),
        data.get("tracked_experiments_error"),
    )

    chart_svg = render_traffic_svg(data.get("daily", []))

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{escape(site)} — Site Stats ({days} days)</title>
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
    .delta-up {{ color: var(--up); }}
    .delta-down {{ color: var(--down); }}
    .delta-flat {{ color: var(--flat); }}
    .card {{ margin-bottom: 18px; }}
    .card h2 {{ margin: 0 0 12px; font-size: 1.05rem; }}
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
    .mini-label {{ font-size: 0.78rem; color: var(--muted); }}
    .mini-val {{ font-size: 1.25rem; font-weight: 700; margin-top: 2px; }}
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
      <h1>{escape(site)} Stats — Last {days} Days</h1>
      <div class="meta">Updated {escape(generated_at)} UTC &middot; Spam &amp; local previews filtered out</div>
    </header>

    <section class="kpis">{kpis_html}</section>

    <section class="card">
      <h2>Traffic Over Time</h2>
      <div class="legend">
        <span class="swatch" style="background:#93c5fd"></span>Page Views &nbsp;&nbsp;
        <span class="swatch" style="background:#1d4ed8"></span>People (hover any day for numbers)
      </div>
      {chart_svg}
    </section>

    <div class="grid-2">
      <section class="card">
        <h2>What People Read</h2>
        {pages_table}
      </section>

      <section class="card">
        <h2>Where People Come From</h2>
        {refs_table}
      </section>
    </div>

    <div class="grid-2">
      <section class="card">
        <h2>Where People Are (Countries)</h2>
        {f"<table><thead><tr><th>Country</th><th class='num'>Engaged</th><th class='num'>People</th><th class='num'>Views</th></tr></thead><tbody>{country_rows}</tbody></table>" if country_rows else '<p class="empty">No country data yet.</p>'}
      </section>

      <section class="card">
        <h2>Where People Are (Cities)</h2>
        {f"<table><thead><tr><th>City</th><th class='num'>Engaged</th><th class='num'>People</th><th class='num'>Views</th></tr></thead><tbody>{city_rows}</tbody></table>" if city_rows else '<p class="empty">No city data yet.</p>'}
      </section>
    </div>

    <section class="card">
      <h2>Edge Traffic &amp; Invisible Readers (Cloudflare)</h2>
      {cf_body}
    </section>

    <div class="grid-2">
      <section class="card">
        <h2>What People Click on Your Site</h2>
        {events_body}
      </section>

      <section class="card">
        <h2>What People Searched on Google</h2>
        {gsc_body}
      </section>
    </div>

    {experiments_section}
  </div>
  <script>
    (() => {{
      const bar = document.querySelector("[data-exp-filters]");
      if (!bar) return;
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
