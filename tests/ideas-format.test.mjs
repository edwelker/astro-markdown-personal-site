import { describe, it, expect, vi } from 'vitest';
import {
  DISCORD_MAX_LENGTH,
  formatDigest,
  formatDuration,
  formatGoogleSpot,
  formatShownAndClicks,
  postToDiscord,
  splitDiscordMessages,
} from '../ops/ideas/ideas-format.mjs';

const FORBIDDEN_JARGON = [
  /\bimpr\b/i,
  /\bpos\b/i,
  /\bCTR\b/i,
  /Striking Distance/i,
  /Period Regressions/i,
  /CTR Gaps/i,
  /\b\d+s\b/,
  /trafficheap/i,
  /partytown/i,
  /How to read/i,
  /—/,
  /–/,
];

function buildRealisticDigestData() {
  return {
    gsc: {
      ctrGaps: [
        {
          page: '/recipes/instant_pot_chili/',
          clicks: 3,
          impressions: 183,
          ctr: 1.64,
          position: 4.2,
        },
        { page: '/recipes/pelmeni/', clicks: 3, impressions: 120, ctr: 2.5, position: 5.5 },
        { page: '/blog/all_city_mr_pink/', clicks: 1, impressions: 64, ctr: 1.56, position: 4.8 },
        { page: '/recipes/irish-boxty/', clicks: 2, impressions: 90, ctr: 2.2, position: 5.1 },
      ],
      striking: [
        {
          query: 'boxty wedges',
          page: '/recipes/irish-boxty/',
          clicks: 0,
          impressions: 74,
          ctr: 0,
          position: 9.5,
        },
        {
          query: 'fresh milled boule',
          page: '/recipes/country-fresh-milled-boule/',
          clicks: 0,
          impressions: 42,
          ctr: 0,
          position: 14.2,
        },
        {
          query: 'mr pink clearance',
          page: '/blog/all_city_mr_pink/',
          clicks: 0,
          impressions: 28,
          ctr: 0,
          position: 11.4,
        },
        {
          query: 'extra query 4',
          page: '/blog/surly_ogre/',
          clicks: 0,
          impressions: 19,
          ctr: 0,
          position: 23.0,
        },
      ],
      rising: [
        { query: 'instant pot chili', impressions: 183, delta: 45, position: 4.2 },
        { query: 'irish boxty recipe', impressions: 95, delta: 22, position: 7.4 },
        { query: 'fresh milled sourdough', impressions: 60, delta: 15, position: 12.1 },
        { query: 'extra rising', impressions: 30, delta: 5, position: 18.0 },
      ],
      regressions: [
        {
          page: '/music/',
          impressions_prior: 37,
          impressions_current: 18,
          impressions_pct_change: -51.4,
        },
        {
          page: '/recipes/pelmeni/',
          impressions_prior: 100,
          impressions_current: 75,
          impressions_pct_change: -25,
          clicks_prior: 10,
          clicks_current: 4,
          clicks_pct_change: -60,
        },
      ],
      refreshes: [
        {
          urlPath: '/recipes/cranberry-sauce/',
          daysSinceUpdate: 35,
          summary: {
            impressions_pre: 100,
            impressions_post: 160,
            impressions_delta: 60,
            clicks_pre: 2,
            clicks_post: 8,
            clicks_delta: 6,
            position_pre: 12.3,
            position_post: 7.1,
          },
        },
      ],
    },
    ga4: {
      rows: [
        { page: '/recipes/instant_pot_chili/', views: 6, engSec: 1047, avgSec: 174.5 },
        { page: '/blog/how-this-site-is-built/', views: 5, engSec: 660, avgSec: 132 },
        { page: '/recipes/irish-boxty/', views: 4, engSec: 210, avgSec: 52.5 },
        { page: '/recipes/pelmeni/', views: 3, engSec: 180, avgSec: 60 },
      ],
      recipeDevices: [
        { device: 'mobile', sessions: 72, views: 90 },
        { device: 'desktop', sessions: 28, views: 35 },
      ],
      referrers: [
        { source: 'google', sessions: 142, engSec: 3200 },
        { source: 'direct', sessions: 38, engSec: 800 },
        { source: 'duckduckgo', sessions: 12, engSec: 250 },
        { source: 'bing', sessions: 4, engSec: 80 },
      ],
      customEvents: [
        { event: 'recipe_tool_used', count: 14 },
        { event: 'profile_click', count: 5 },
      ],
    },
    scoredDrafts: [
      {
        type: 'recipe',
        title: 'Country Fresh Milled Boule',
        score: 5,
        suggestions: ['country fresh milled boule', 'fresh milled flour bread'],
      },
      {
        type: 'blog',
        title: 'Surly Ogre Touring Setup',
        score: 3,
        suggestions: ['surly ogre bikepacking', 'surly ogre tire clearance'],
      },
    ],
    topicResults: [
      {
        query: 'astro cloudflare workers',
        base: ['astro cloudflare workers adapter', 'astro cloudflare workers kv'],
        angles: ['astro cloudflare workers vs pages'],
        hn: [{ title: 'Astro on Cloudflare Workers', points: 92, comments: 31 }],
        gh: [
          {
            title: 'SSR image optimization issue',
            repo: 'withastro/astro',
            reactions: 14,
            comments: 8,
          },
        ],
      },
      {
        query: 'fresh milled flour bread',
        base: ['fresh milled flour bread recipe', 'fresh milled flour hydration'],
        angles: [],
        hn: [],
        gh: [],
      },
    ],
    trendsUrl:
      'https://trends.google.com/trends/explore?date=today%205-y&geo=US&q=astro%20cloudflare%20workers,fresh%20milled%20flour%20bread',
  };
}

describe('Plain-English Formatting Helpers', () => {
  it('formats durations into human-readable sec, min, and hr', () => {
    expect(formatDuration(42)).toBe('42 sec');
    expect(formatDuration(90)).toBe('1 min 30 sec');
    expect(formatDuration(180)).toBe('3 min');
    expect(formatDuration(1047)).toBe('17 min');
    expect(formatDuration(3900)).toBe('1 hr 5 min');
  });

  it('translates decimal Google Search positions into plain spots and pages', () => {
    expect(formatGoogleSpot(4.2)).toBe('spot #4 on Google');
    expect(formatGoogleSpot(4.8)).toBe('spot #5 on Google');
    expect(formatGoogleSpot(9.5)).toBe('bottom of page 1, #10');
    expect(formatGoogleSpot(11.4)).toBe('top of page 2, #11');
    expect(formatGoogleSpot(16.8)).toBe('page 2, #17');
    expect(formatGoogleSpot(24.1)).toBe('page 3, #24');
  });

  it('formats shown and click counts without CTR or impr jargon', () => {
    expect(formatShownAndClicks(183, 3, { emphasizeLowClicks: true, includeGoogle: true })).toBe(
      'shown 183 times on Google, only 3 clicks'
    );
    expect(formatShownAndClicks(1, 1, { emphasizeLowClicks: true })).toBe(
      'shown 1 time, only 1 click'
    );
    expect(formatShownAndClicks(74, 0)).toBe('shown 74 times, 0 clicks');
  });
});

describe('Digest Formatting (Discord & CLI)', () => {
  it('writes plain-English actionable Discord output without SEO jargon and fits under 1900 chars', () => {
    const discord = formatDigest(buildRealisticDigestData(), { mode: 'discord' });

    for (const pattern of FORBIDDEN_JARGON) {
      expect(discord).not.toMatch(pattern);
    }

    expect(discord).toContain('Quick wins (high Google rank, few clicks)');
    expect(discord).toContain('What to do: rewrite the title and description');
    expect(discord).toContain('shown 183 times, only 3 clicks');
    expect(discord).toContain('Almost on page 1');
    expect(discord).toContain('What to do: use that exact phrase in the intro or a heading.');
    expect(discord).toContain('Gaining attention');
    expect(discord).toContain('Losing search traffic');
    expect(discord).toContain('17 min on page');
    expect(discord).toContain('Drafts worth finishing');
    expect(discord).toContain('Compare 5-year Google Trends');
    expect(discord).not.toContain('Interactive events:');
    expect(discord.length).toBeLessThanOrEqual(DISCORD_MAX_LENGTH);
  });

  it('also keeps CLI output free of SEO jargon while preserving topic and command details', () => {
    const cli = formatDigest(buildRealisticDigestData(), { mode: 'cli' });

    for (const pattern of FORBIDDEN_JARGON) {
      expect(cli).not.toMatch(pattern);
    }

    expect(cli).toContain('Interactive events: recipe_tool_used (14), profile_click (5)');
    expect(cli).toContain('SSR image optimization issue');
    expect(cli).toContain('Astro on Cloudflare Workers');
    expect(cli).toContain('npm run ideas -- --from-drafts');
  });

  it('deduplicates repeated skip messages when both GSC and GA4 lack credentials', () => {
    const output = formatDigest(
      {
        gsc: { skipped: 'No service account JSON at /tmp/sa.json' },
        ga4: { skipped: 'No service account JSON at /tmp/sa.json' },
        scoredDrafts: [],
        topicResults: [],
        trendsUrl: 'https://trends.google.com/trends/explore?q=test',
      },
      { mode: 'discord' }
    );

    const matches = output.match(/No service account JSON/g) || [];
    expect(matches).toHaveLength(1);
  });
});

describe('Discord Safe Splitting & Webhook Posting', () => {
  /**
   * Guards against: Discord 2000-char truncation dropping later digest sections or
   * splitting mid-line when a message exceeds DISCORD_MAX_LENGTH.
   */
  it('splits long digests on paragraph/line boundaries without exceeding maxLength or dropping content', () => {
    const paragraphs = Array.from(
      { length: 12 },
      (_, i) =>
        `**Section ${i + 1}**\n- Item A for section ${i + 1} with enough words to fill space\n- Item B for section ${i + 1} with more plain English details`
    );
    const fullText = paragraphs.join('\n\n');

    const chunks = splitDiscordMessages(fullText, 350);
    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(350);
    }
    expect(chunks.join('\n\n')).toBe(fullText);
  });

  it('splits single oversized blocks on line boundaries and oversized lines on word boundaries', () => {
    const singleBlock = Array.from(
      { length: 10 },
      (_, i) => `- Line ${i}: some readable text`
    ).join('\n');
    const chunks = splitDiscordMessages(singleBlock, 90);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(90);
    }
    expect(chunks.join('\n')).toBe(singleBlock);

    const longLine = 'word '.repeat(60).trim();
    const wordChunks = splitDiscordMessages(longLine, 80);
    for (const chunk of wordChunks) {
      expect(chunk.length).toBeLessThanOrEqual(80);
    }
    expect(wordChunks.join(' ')).toBe(longLine);
  });

  it('posts each chunk sequentially and throws when Discord returns a non-OK status', async () => {
    const postedBodies = [];
    const okFetch = vi.fn(async (_url, init) => {
      postedBodies.push(JSON.parse(init.body).content);
      return { ok: true, status: 204 };
    });

    const content = 'Block one line\n\nBlock two line';
    const res = await postToDiscord('https://discord.example/hook', content, {
      fetchImpl: okFetch,
      maxLength: 20,
    });

    expect(res.sent).toBe(2);
    expect(postedBodies).toEqual(['Block one line', 'Block two line']);

    const failFetch = vi.fn(async () => ({ ok: false, status: 400 }));
    await expect(
      postToDiscord('https://discord.example/hook', 'hello', { fetchImpl: failFetch })
    ).rejects.toThrow('Discord webhook failed: HTTP 400');
  });
});
