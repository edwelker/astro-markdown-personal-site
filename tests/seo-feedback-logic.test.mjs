import { describe, it, expect } from 'vitest';
import {
  findStrikingDistance,
  findPeriodRegressions,
  findCtrGaps,
  selectEligibleRefreshedContent,
  getRefreshComparisonWindows,
  summarizeRefreshDelta,
  isIncludedGa4Path,
  isGasPage,
  excludeGasPages,
  prioritizeContentPages,
  mergeTrackedRefreshEntries,
} from '../ops/ideas/seo-feedback-logic.mjs';

describe('SEO Feedback Loop Logic', () => {
  it('finds striking-distance queries sorted by impressions', () => {
    const rows = [
      { page: '/a/', query: 'low imp', clicks: 0, impressions: 4, ctr: 0, position: 8 },
      { page: '/b/', query: 'boxty wedges', clicks: 0, impressions: 74, ctr: 0, position: 9.5 },
      { page: '/c/', query: 'already top', clicks: 10, impressions: 100, ctr: 10, position: 2.1 },
      {
        page: '/d/',
        query: 'western mass gas',
        clicks: 0,
        impressions: 25,
        ctr: 0,
        position: 11.2,
      },
    ];
    const res = findStrikingDistance(rows);
    expect(res.map((r) => r.query)).toEqual(['boxty wedges', 'western mass gas']);
  });

  it('flags period-over-period impression drops beyond threshold', () => {
    const rows = [
      {
        page: '/music/',
        clicks_current: 1,
        clicks_prior: 1,
        impressions_current: 18,
        impressions_prior: 37,
      },
      {
        page: '/stable/',
        clicks_current: 5,
        clicks_prior: 5,
        impressions_current: 95,
        impressions_prior: 100,
      },
      {
        page: '/tiny/',
        clicks_current: 0,
        clicks_prior: 0,
        impressions_current: 1,
        impressions_prior: 5,
      },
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

  it('flags period-over-period click drops even when impressions stay steady', () => {
    const rows = [
      {
        page: '/recipes/pelmeni/',
        clicks_current: 4,
        clicks_prior: 10,
        impressions_current: 100,
        impressions_prior: 100,
      },
      {
        page: '/recipes/boxty/',
        clicks_current: 9,
        clicks_prior: 10,
        impressions_current: 100,
        impressions_prior: 100,
      },
      {
        page: '/low-clicks/',
        clicks_current: 0,
        clicks_prior: 2,
        impressions_current: 15,
        impressions_prior: 15,
      },
    ];
    const res = findPeriodRegressions(rows);
    expect(res).toEqual([
      {
        page: '/recipes/pelmeni/',
        impressions_prior: 100,
        impressions_current: 100,
        impressions_pct_change: 0,
        clicks_prior: 10,
        clicks_current: 4,
        clicks_pct_change: -60,
      },
    ]);
  });

  it('finds CTR gaps where position <= 6, CTR < 5%, and impressions >= 20', () => {
    const rows = [
      { page: '/recipes/chili/', clicks: 1, impressions: 50, ctr: 2.0, position: 4.2 },
      { page: '/recipes/soda-bread/', clicks: 10, impressions: 100, ctr: 10.0, position: 3.1 },
      { page: '/recipes/low-imp/', clicks: 0, impressions: 12, ctr: 0, position: 2.5 },
      { page: '/recipes/page2/', clicks: 0, impressions: 80, ctr: 0, position: 9.0 },
      { page: '/recipes/pelmeni/', clicks: 3, impressions: 120, ctr: 2.5, position: 5.5 },
    ];
    const res = findCtrGaps(rows);
    expect(res.map((r) => r.page)).toEqual(['/recipes/pelmeni/', '/recipes/chili/']);
  });

  it('selects published content updated between 28 and 60 days ago', () => {
    const now = new Date('2026-12-05T12:00:00Z');
    const entries = [
      {
        type: 'recipe',
        title: 'Too recent',
        urlPath: '/recipes/a/',
        updatedDate: '2026-12-01',
        draft: false,
      },
      {
        type: 'recipe',
        title: 'Eligible 35d',
        urlPath: '/recipes/b/',
        updatedDate: '2026-10-31',
        draft: false,
      },
      {
        type: 'blog',
        title: 'Eligible 55d',
        urlPath: '/blog/c/',
        updatedDate: '2026-10-11',
        draft: false,
      },
      {
        type: 'blog',
        title: 'Too old 70d',
        urlPath: '/blog/d/',
        updatedDate: '2026-09-26',
        draft: false,
      },
      {
        type: 'recipe',
        title: 'Draft',
        urlPath: '/recipes/e/',
        updatedDate: '2026-10-25',
        draft: true,
      },
    ];

    const res = selectEligibleRefreshedContent(entries, { now });
    expect(res.map((e) => e.urlPath)).toEqual(['/recipes/b/', '/blog/c/']);
  });

  it('computes 28d pre/post comparison windows and summarizes metric deltas', () => {
    const windows = getRefreshComparisonWindows('2026-10-31T12:00:00-05:00');
    expect(windows).toEqual({
      preStart: '2026-10-03',
      preEnd: '2026-10-30',
      postStart: '2026-11-01',
      postEnd: '2026-11-28',
    });

    const summary = summarizeRefreshDelta(
      { impressions: 100, clicks: 2, ctr: 0.02, position: 12.34 },
      { impressions: 160, clicks: 8, ctr: 0.05, position: 7.12 }
    );
    expect(summary).toEqual({
      impressions_pre: 100,
      impressions_post: 160,
      impressions_delta: 60,
      clicks_pre: 2,
      clicks_post: 8,
      clicks_delta: 6,
      ctr_pre: 2,
      ctr_post: 5,
      position_pre: 12.3,
      position_post: 7.1,
    });
  });

  it('excludes /drafts and /~partytown/ from GA4 paths', () => {
    expect(isIncludedGa4Path('/recipes/irish-boxty/')).toBe(true);
    expect(isIncludedGa4Path('/drafts/')).toBe(false);
    expect(isIncludedGa4Path('/~partytown/partytown.js')).toBe(false);
    expect(isIncludedGa4Path('')).toBe(false);
  });

  it('filters or deprioritizes /gas/ utility pages so recipes and blog posts stay visible', () => {
    const rows = [
      { page: '/gas/', query: 'western mass gas' },
      { page: '/gas/local/', query: 'chicopee gas' },
      { page: '/recipes/irish-boxty/', query: 'boxty wedges' },
      { page: '/blog/all_city_mr_pink/', query: 'mr pink tire clearance' },
    ];

    expect(isGasPage('/gas/')).toBe(true);
    expect(isGasPage('/recipes/irish-boxty/')).toBe(false);
    expect(excludeGasPages(rows).map((r) => r.page)).toEqual([
      '/recipes/irish-boxty/',
      '/blog/all_city_mr_pink/',
    ]);
    expect(prioritizeContentPages(rows).map((r) => r.page)).toEqual([
      '/recipes/irish-boxty/',
      '/blog/all_city_mr_pink/',
      '/gas/',
      '/gas/local/',
    ]);
  });

  it('merges tracked non-markdown page updates with scanned content and keeps the newest date', () => {
    const scanned = [
      {
        type: 'recipe',
        title: 'Chili',
        urlPath: '/recipes/instant_pot_chili/',
        updatedDate: '2026-12-01',
        draft: false,
      },
      {
        type: 'recipe',
        title: 'Draft',
        urlPath: '/recipes/draft/',
        updatedDate: '2026-12-10',
        draft: true,
      },
    ];
    const tracked = [
      {
        title: 'Columbia, MD Gas Prices',
        urlPath: 'gas/columbia_md',
        updatedDate: '2026-12-12',
      },
      {
        type: 'recipe',
        title: 'Chili (newer)',
        urlPath: '/recipes/instant_pot_chili',
        updatedDate: '2026-12-12',
      },
      {
        urlPath: '/gas/invalid/',
        updatedDate: 'not-a-date',
      },
      {
        urlPath: '',
        updatedDate: '2026-12-12',
      },
    ];

    const merged = mergeTrackedRefreshEntries(scanned, tracked);
    expect(merged).toEqual([
      {
        type: 'recipe',
        title: 'Chili (newer)',
        urlPath: '/recipes/instant_pot_chili/',
        updatedDate: '2026-12-12',
        draft: false,
      },
      {
        type: 'page',
        title: 'Columbia, MD Gas Prices',
        urlPath: '/gas/columbia_md/',
        updatedDate: '2026-12-12',
        draft: false,
      },
    ]);
  });

  it('tracks recently published posts from launch date, ignores early tweaks, and keeps mature/explicit entries', () => {
    const now = new Date('2026-12-16T12:00:00Z');
    const scanned = [
      {
        type: 'blog',
        title: 'Bikes: Bassi Rachel',
        urlPath: '/blog/2026/11/28/bassi_rachel/',
        publishedDate: new Date('2026-11-28T10:00:00-05:00'),
        updatedDate: new Date('2026-12-14T23:14:00-05:00'),
        draft: false,
      },
      {
        type: 'recipe',
        title: 'Brand New Recipe',
        urlPath: '/recipes/brand-new/',
        publishedDate: '2026-12-15',
        updatedDate: null,
        draft: false,
      },
      {
        type: 'blog',
        title: 'Mature Post',
        urlPath: '/blog/2026/11/16/mature_post/',
        publishedDate: '2026-11-16',
        updatedDate: '2026-12-14',
        draft: false,
      },
      {
        type: 'blog',
        title: 'Old Early Edit',
        urlPath: '/blog/2025/05/01/old_early_edit/',
        publishedDate: '2025-05-01',
        updatedDate: '2025-05-10',
        draft: false,
      },
      {
        type: 'recipe',
        title: 'Explicit Young Recipe',
        urlPath: '/recipes/explicit-young/',
        publishedDate: '2026-11-25',
        updatedDate: '2026-12-06',
        draft: false,
      },
    ];
    const tracked = [
      {
        type: 'recipe',
        title: 'Explicit Young Recipe',
        urlPath: '/recipes/explicit-young/',
        updatedDate: '2026-12-06',
      },
    ];

    const merged = mergeTrackedRefreshEntries(scanned, tracked, { now });
    const byPath = new Map(merged.map((e) => [e.urlPath, e]));
    expect([...byPath.keys()]).toEqual([
      '/blog/2026/11/28/bassi_rachel/',
      '/recipes/brand-new/',
      '/blog/2026/11/16/mature_post/',
      '/recipes/explicit-young/',
    ]);
    expect(byPath.get('/blog/2026/11/28/bassi_rachel/').updatedDate).toEqual(
      new Date('2026-11-28T10:00:00-05:00')
    );
    expect(byPath.get('/recipes/brand-new/').updatedDate).toBe('2026-12-15');
    expect(byPath.get('/blog/2026/11/16/mature_post/').updatedDate).toBe('2026-12-14');
    expect(byPath.get('/recipes/explicit-young/').updatedDate).toBe('2026-12-06');
  });

  it('preserves prefix match mode on section-wide tracked refresh entries', () => {
    const merged = mergeTrackedRefreshEntries(
      [],
      [
        {
          type: 'recipe',
          title: 'All Recipes (Structured Data)',
          urlPath: '/recipes/',
          match: 'prefix',
          updatedDate: '2026-12-16',
        },
      ]
    );
    expect(merged).toEqual([
      {
        type: 'recipe',
        title: 'All Recipes (Structured Data)',
        urlPath: '/recipes/',
        match: 'prefix',
        updatedDate: '2026-12-16',
        draft: false,
      },
    ]);
  });

  // Guards against: minor follow-up Markdown edits within a tracked experiment's 28-day window
  // overwriting the explicit tracked-refreshes.json baseline date, while still allowing
  // newer explicit tracked entries or post-window (>28d) refreshes to take over.
  it('preserves active tracked experiments against minor markdown edits within 28 days', () => {
    const scanned = [
      {
        type: 'recipe',
        title: 'Irish Boxty',
        urlPath: '/recipes/irish-boxty/',
        publishedDate: '2025-03-16',
        updatedDate: '2026-12-14',
        draft: false,
      },
      {
        type: 'recipe',
        title: 'Old Tracked Refresh',
        urlPath: '/recipes/old-refresh/',
        publishedDate: '2025-03-16',
        updatedDate: '2027-01-03',
        draft: false,
      },
      {
        type: 'blog',
        title: 'Corned Beef',
        urlPath: '/blog/2008/03/17/corned-beef/',
        publishedDate: '2008-03-17',
        updatedDate: '2026-12-20',
        draft: false,
      },
    ];
    const tracked = [
      {
        type: 'recipe',
        title: 'Irish Boxty (Dec 5 Refresh)',
        urlPath: '/recipes/irish-boxty/',
        updatedDate: '2026-12-05',
      },
      {
        type: 'recipe',
        title: 'Old Tracked Refresh (Dec 5)',
        urlPath: '/recipes/old-refresh/',
        updatedDate: '2026-12-05',
      },
      {
        type: 'blog',
        title: 'Corned Beef (Dec 5)',
        urlPath: '/blog/2008/03/17/corned-beef/',
        updatedDate: '2026-12-05',
      },
      {
        type: 'blog',
        title: 'Corned Beef (Dec 20)',
        urlPath: '/blog/2008/03/17/corned-beef/',
        updatedDate: '2026-12-20',
      },
    ];

    const merged = mergeTrackedRefreshEntries(scanned, tracked, {
      now: new Date('2027-01-10T12:00:00Z'),
    });
    const byPath = new Map(merged.map((e) => [e.urlPath, e]));

    expect(byPath.get('/recipes/irish-boxty/')).toEqual({
      type: 'recipe',
      title: 'Irish Boxty (Dec 5 Refresh)',
      urlPath: '/recipes/irish-boxty/',
      updatedDate: '2026-12-05',
      draft: false,
    });
    expect(byPath.get('/recipes/old-refresh/')).toEqual({
      type: 'recipe',
      title: 'Old Tracked Refresh',
      urlPath: '/recipes/old-refresh/',
      updatedDate: '2027-01-03',
      draft: false,
    });
    expect(byPath.get('/blog/2008/03/17/corned-beef/')).toEqual({
      type: 'blog',
      title: 'Corned Beef (Dec 20)',
      urlPath: '/blog/2008/03/17/corned-beef/',
      updatedDate: '2026-12-20',
      draft: false,
    });
  });
});
