import { describe, it, expect } from 'vitest';
import {
  findStrikingDistance,
  findPeriodRegressions,
} from '../scripts/seo-feedback-logic.mjs';

describe('SEO Feedback Loop Logic', () => {
  it('finds striking-distance queries sorted by impressions', () => {
    const rows = [
      { page: '/a/', query: 'low imp', clicks: 0, impressions: 4, ctr: 0, position: 8 },
      { page: '/b/', query: 'boxty wedges', clicks: 0, impressions: 74, ctr: 0, position: 9.5 },
      { page: '/c/', query: 'already top', clicks: 10, impressions: 100, ctr: 10, position: 2.1 },
      { page: '/d/', query: 'western mass gas', clicks: 0, impressions: 25, ctr: 0, position: 11.2 },
    ];
    const res = findStrikingDistance(rows);
    expect(res.map((r) => r.query)).toEqual(['boxty wedges', 'western mass gas']);
  });

  it('flags period-over-period impression drops beyond threshold', () => {
    const rows = [
      { page: '/music/', clicks_current: 1, clicks_prior: 1, impressions_current: 18, impressions_prior: 37 },
      { page: '/stable/', clicks_current: 5, clicks_prior: 5, impressions_current: 95, impressions_prior: 100 },
      { page: '/tiny/', clicks_current: 0, clicks_prior: 0, impressions_current: 1, impressions_prior: 5 },
    ];
    const res = findPeriodRegressions(rows);
    expect(res).toEqual([
      {
        page: '/music/',
        impressions_prior: 37,
        impressions_current: 18,
        impressions_pct_change: -51.4,
      },
    ]);
  });
});
