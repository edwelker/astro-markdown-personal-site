/**
 * Pure, deterministic helpers for on-demand GSC feedback-loop checks.
 */

/**
 * Identify striking-distance (page, query) opportunities from GSC rows.
 * @param {Array<{ page: string, query: string, clicks: number, impressions: number, ctr: number, position: number }>} rows
 * @param {{ minImpressions?: number, minPos?: number, maxPos?: number, maxCtrPct?: number }} [opts]
 */
export function findStrikingDistance(
  rows,
  { minImpressions = 10, minPos = 4, maxPos = 25, maxCtrPct = 2 } = {},
) {
  return rows
    .filter(
      (r) =>
        r.impressions >= minImpressions &&
        r.position >= minPos &&
        r.position <= maxPos &&
        r.ctr <= maxCtrPct,
    )
    .sort((a, b) => b.impressions - a.impressions || a.position - b.position);
}

/**
 * Identify pages with significant period-over-period impression drops.
 * @param {Array<{ page: string, clicks_current: number, clicks_prior: number, impressions_current: number, impressions_prior: number }>} rows
 * @param {{ minPriorImpressions?: number, dropPctThreshold?: number }} [opts]
 */
export function findPeriodRegressions(
  rows,
  { minPriorImpressions = 20, dropPctThreshold = -20 } = {},
) {
  const regressions = [];
  for (const r of rows) {
    if (r.impressions_prior < minPriorImpressions) continue;
    const impPct = ((r.impressions_current - r.impressions_prior) / r.impressions_prior) * 100;
    if (impPct <= dropPctThreshold) {
      regressions.push({
        page: r.page,
        impressions_prior: r.impressions_prior,
        impressions_current: r.impressions_current,
        impressions_pct_change: Number(impPct.toFixed(1)),
      });
    }
  }
  return regressions.sort((a, b) => a.impressions_pct_change - b.impressions_pct_change);
}
