/**
 * Pure, deterministic helpers for on-demand GSC and GA4 feedback-loop checks.
 */

const DAY_MS = 86_400_000;
const MIN_BASELINE_AGE_DAYS = 28;

/**
 * Identify striking-distance (page, query) opportunities from GSC rows.
 * @param {Array<{ page: string, query: string, clicks: number, impressions: number, ctr: number, position: number }>} rows
 * @param {{ minImpressions?: number, minPos?: number, maxPos?: number, maxCtrPct?: number }} [opts]
 */
export function findStrikingDistance(
  rows,
  { minImpressions = 10, minPos = 4, maxPos = 25, maxCtrPct = 2 } = {}
) {
  return rows
    .filter(
      (r) =>
        r.impressions >= minImpressions &&
        r.position >= minPos &&
        r.position <= maxPos &&
        r.ctr <= maxCtrPct
    )
    .sort((a, b) => b.impressions - a.impressions || a.position - b.position);
}

/**
 * Identify pages with significant period-over-period impression or click drops.
 * @param {Array<{ page: string, clicks_current: number, clicks_prior: number, impressions_current: number, impressions_prior: number }>} rows
 * @param {{ minPriorImpressions?: number, minPriorClicks?: number, dropPctThreshold?: number }} [opts]
 */
export function findPeriodRegressions(
  rows,
  { minPriorImpressions = 20, minPriorClicks = 5, dropPctThreshold = -20 } = {}
) {
  const regressions = [];
  for (const r of rows) {
    const hasImpSample = r.impressions_prior >= minPriorImpressions;
    const impPct = hasImpSample
      ? ((r.impressions_current - r.impressions_prior) / r.impressions_prior) * 100
      : null;
    const impDropped = impPct !== null && impPct <= dropPctThreshold;

    const hasClickSample = r.clicks_prior >= minPriorClicks;
    const clickPct = hasClickSample
      ? ((r.clicks_current - r.clicks_prior) / r.clicks_prior) * 100
      : null;
    const clickDropped = clickPct !== null && clickPct <= dropPctThreshold;

    if (!impDropped && !clickDropped) continue;

    const entry = {
      page: r.page,
      impressions_prior: r.impressions_prior,
      impressions_current: r.impressions_current,
      impressions_pct_change:
        r.impressions_prior > 0
          ? Number(
              (((r.impressions_current - r.impressions_prior) / r.impressions_prior) * 100).toFixed(
                1
              )
            )
          : 0,
    };

    if (clickDropped) {
      entry.clicks_prior = r.clicks_prior;
      entry.clicks_current = r.clicks_current;
      entry.clicks_pct_change = Number(clickPct.toFixed(1));
    }

    regressions.push(entry);
  }

  return regressions.sort((a, b) => {
    const aWorst = Math.min(a.impressions_pct_change, a.clicks_pct_change ?? 0);
    const bWorst = Math.min(b.impressions_pct_change, b.clicks_pct_change ?? 0);
    return aWorst - bWorst;
  });
}

/**
 * Identify pages ranking near the top (position <= maxPos) with low CTR (< maxCtrPct%).
 * @param {Array<{ page: string, clicks: number, impressions: number, ctr: number, position: number }>} rows
 * @param {{ minImpressions?: number, maxPos?: number, maxCtrPct?: number }} [opts]
 */
export function findCtrGaps(rows, { minImpressions = 20, maxPos = 6, maxCtrPct = 5 } = {}) {
  return rows
    .filter((r) => r.impressions >= minImpressions && r.position <= maxPos && r.ctr < maxCtrPct)
    .sort((a, b) => b.impressions - a.impressions || a.position - b.position);
}

/**
 * Select published blog posts and recipes updated within [minDays, maxDays] ago.
 * @param {Array<{ type: string, title: string, urlPath: string, updatedDate?: string | Date | null, draft?: boolean }>} entries
 * @param {{ now?: Date, minDays?: number, maxDays?: number }} [opts]
 */
export function selectEligibleRefreshedContent(
  entries,
  { now = new Date(), minDays = 28, maxDays = 60 } = {}
) {
  const nowMs = now.getTime();
  const eligible = [];

  for (const entry of entries) {
    if (entry.draft === true || !entry.updatedDate) continue;
    const updated = new Date(entry.updatedDate);
    if (Number.isNaN(updated.valueOf())) continue;

    const ageDays = (nowMs - updated.getTime()) / DAY_MS;
    if (ageDays >= minDays && ageDays <= maxDays) {
      eligible.push({
        ...entry,
        updatedDate: updated,
        daysSinceUpdate: Math.floor(ageDays),
      });
    }
  }

  return eligible.sort((a, b) => b.updatedDate.getTime() - a.updatedDate.getTime());
}

/**
 * Compute non-overlapping 28-day pre-update and post-update GSC date windows.
 * @param {string | Date} updatedDate
 * @returns {{ preStart: string, preEnd: string, postStart: string, postEnd: string }}
 */
export function getRefreshComparisonWindows(updatedDate) {
  const base = new Date(updatedDate);
  const utcDay = Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate());
  const fmt = (ms) => new Date(ms).toISOString().slice(0, 10);

  return {
    preStart: fmt(utcDay - 28 * DAY_MS),
    preEnd: fmt(utcDay - 1 * DAY_MS),
    postStart: fmt(utcDay + 1 * DAY_MS),
    postEnd: fmt(utcDay + 28 * DAY_MS),
  };
}

/**
 * Summarize pre-update vs post-update GSC metrics for a refreshed page.
 * @param {{ clicks?: number, impressions?: number, ctr?: number, position?: number } | null} preRow
 * @param {{ clicks?: number, impressions?: number, ctr?: number, position?: number } | null} postRow
 */
export function summarizeRefreshDelta(preRow, postRow) {
  const impPre = preRow?.impressions ?? 0;
  const impPost = postRow?.impressions ?? 0;
  const clicksPre = preRow?.clicks ?? 0;
  const clicksPost = postRow?.clicks ?? 0;
  const ctrPre = Number(((preRow?.ctr ?? 0) * 100).toFixed(2));
  const ctrPost = Number(((postRow?.ctr ?? 0) * 100).toFixed(2));
  const posPre = preRow?.position ? Number(preRow.position.toFixed(1)) : null;
  const posPost = postRow?.position ? Number(postRow.position.toFixed(1)) : null;

  return {
    impressions_pre: impPre,
    impressions_post: impPost,
    impressions_delta: impPost - impPre,
    clicks_pre: clicksPre,
    clicks_post: clicksPost,
    clicks_delta: clicksPost - clicksPre,
    ctr_pre: ctrPre,
    ctr_post: ctrPost,
    position_pre: posPre,
    position_post: posPost,
  };
}

/**
 * Return true if a GA4 pagePath should appear in engagement summaries.
 * @param {string} pagePath
 * @returns {boolean}
 */
export function isIncludedGa4Path(pagePath) {
  if (!pagePath) return false;
  return !pagePath.startsWith('/drafts') && !pagePath.startsWith('/~partytown/');
}

/**
 * Return true for /gas utility paths so content reports are not drowned out by gas searches.
 * @param {string} pagePath
 * @returns {boolean}
 */
export function isGasPage(pagePath) {
  return String(pagePath || '').startsWith('/gas');
}

/**
 * Exclude /gas utility paths from query/page rows.
 * @template {{ page?: string }} T
 * @param {T[]} rows
 * @returns {T[]}
 */
export function excludeGasPages(rows) {
  return rows.filter((r) => !isGasPage(r.page));
}

/**
 * Place recipe/blog/content pages ahead of /gas utility pages while preserving relative order.
 * @template {{ page?: string }} T
 * @param {T[]} rows
 * @returns {T[]}
 */
export function prioritizeContentPages(rows) {
  return [...rows.filter((r) => !isGasPage(r.page)), ...rows.filter((r) => isGasPage(r.page))];
}

function normalizeUrlPath(rawPath) {
  const trimmed = String(rawPath || '').trim();
  if (!trimmed) return '';
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

function toUtcDayMs(value) {
  if (!value) return null;
  if (typeof value === 'string') {
    const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    }
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.valueOf())) return null;
  return Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
}

function isWithinInitialPublishWindow(publishedDate, updatedDate, minDays = MIN_BASELINE_AGE_DAYS) {
  const pubDay = toUtcDayMs(publishedDate);
  const updDay = toUtcDayMs(updatedDate);
  if (pubDay === null || updDay === null) return false;
  return (updDay - pubDay) / DAY_MS < minDays;
}

const NEW_PUBLISH_TRACK_WINDOW_DAYS = 60;

function resolveScannedTrackingDate(raw, nowDayMs, newPublishWindowDays) {
  if (raw.updatedDate && !isWithinInitialPublishWindow(raw.publishedDate, raw.updatedDate)) {
    return raw.updatedDate;
  }
  const pubDay = toUtcDayMs(raw.publishedDate);
  if (pubDay === null) return null;
  const ageDays = (nowDayMs - pubDay) / DAY_MS;
  return ageDays >= 0 && ageDays <= newPublishWindowDays ? raw.publishedDate : null;
}

function isWithinTrackedWindow(trackedDate, scannedDate, windowDays = MIN_BASELINE_AGE_DAYS) {
  const trackedDay = toUtcDayMs(trackedDate);
  const scannedDay = toUtcDayMs(scannedDate);
  if (trackedDay === null || scannedDay === null) return false;
  const deltaDays = (scannedDay - trackedDay) / DAY_MS;
  return deltaDays >= 0 && deltaDays <= windowDays;
}

function toRefreshCandidate(raw) {
  if (!raw || raw.draft === true || !raw.updatedDate) return null;
  const urlPath = normalizeUrlPath(raw.urlPath);
  const updatedMs = new Date(raw.updatedDate).getTime();
  if (!urlPath || Number.isNaN(updatedMs)) return null;
  return {
    type: String(raw.type || 'page'),
    title: String(raw.title || urlPath),
    urlPath,
    updatedDate: raw.updatedDate,
    draft: false,
    ...(raw.match === 'prefix' ? { match: 'prefix' } : {}),
  };
}

function upsertRefreshCandidate(byPath, candidate, replaceOnTie) {
  const existing = byPath.get(candidate.urlPath);
  const candidateMs = new Date(candidate.updatedDate).getTime();
  const existingMs = existing ? new Date(existing.updatedDate).getTime() : -Infinity;
  const shouldReplace = replaceOnTie ? candidateMs >= existingMs : candidateMs > existingMs;
  if (!existing || shouldReplace) {
    byPath.set(candidate.urlPath, candidate);
  }
}

/**
 * Merge scanned frontmatter entries with manually tracked non-markdown page updates.
 * Uses mature updatedDate (>= 28 days after publish), falls back to publishedDate for
 * recently published posts (within 60 days) so launch day counts as a tracked change,
 * and preserves explicit tracked-refreshes.json entries against minor Markdown edits
 * within their 28-day post window.
 * @param {Array<{ type?: string, title?: string, urlPath?: string, publishedDate?: string | Date | null, updatedDate?: string | Date | null, draft?: boolean }>} scannedEntries
 * @param {Array<{ type?: string, title?: string, urlPath?: string, updatedDate?: string | Date | null, draft?: boolean }>} trackedEntries
 * @param {{ now?: Date, newPublishWindowDays?: number }} [opts]
 */
export function mergeTrackedRefreshEntries(
  scannedEntries = [],
  trackedEntries = [],
  { now = new Date(), newPublishWindowDays = NEW_PUBLISH_TRACK_WINDOW_DAYS } = {}
) {
  const trackedByPath = new Map();
  for (const raw of trackedEntries) {
    const candidate = toRefreshCandidate(raw);
    if (candidate) upsertRefreshCandidate(trackedByPath, candidate, true);
  }

  const byPath = new Map();
  const nowDayMs = toUtcDayMs(now);
  for (const raw of scannedEntries) {
    if (!raw || raw.draft === true) continue;
    const trackedDate = resolveScannedTrackingDate(raw, nowDayMs, newPublishWindowDays);
    const candidate = trackedDate ? toRefreshCandidate({ ...raw, updatedDate: trackedDate }) : null;
    if (!candidate) continue;
    const explicit = trackedByPath.get(candidate.urlPath);
    if (explicit && isWithinTrackedWindow(explicit.updatedDate, candidate.updatedDate)) {
      continue;
    }
    upsertRefreshCandidate(byPath, candidate, false);
  }

  for (const candidate of trackedByPath.values()) {
    upsertRefreshCandidate(byPath, candidate, true);
  }

  return [...byPath.values()];
}
