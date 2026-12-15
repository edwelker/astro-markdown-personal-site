import { describe, it, expect, vi, beforeEach } from 'vitest';
import plexPoller, { pollPlexRatings } from '../workers/plex_poller.js';

function createMockKV(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    get: vi.fn(async (key) => (store.has(key) ? store.get(key) : null)),
    put: vi.fn(async (key, val) => {
      store.set(key, val);
    }),
    _store: store,
  };
}

describe('Plex Ratings Poller Worker (plex_poller.js)', () => {
  let mockEnv;
  let fetchSpy;

  function mockPlexResponses(nodes) {
    fetchSpy = vi.fn(async (url) => {
      if (url === 'https://plex.tv/api/v2/user') {
        return new Response(JSON.stringify({ uuid: 'user-uuid-123' }), { status: 200 });
      }
      if (url === 'https://community.plex.tv/api') {
        return new Response(JSON.stringify({ data: { user: { ratingsV2: { nodes } } } }), {
          status: 200,
        });
      }
      return new Response('OK', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchSpy);
  }

  beforeEach(() => {
    mockEnv = {
      PLEX_TOKEN: 'test-plex-token',
      DEPLOY_HOOK_URL: 'https://api.cloudflare.com/deploy-hook',
      DISCORD_WEBHOOK_URL: 'https://discord.com/api/webhooks/general',
      PLEX_RATINGS_KV: createMockKV(),
    };
  });

  it('seeds last_seen_date on first run without triggering a build', async () => {
    mockPlexResponses([
      {
        rating: 8,
        date: '2026-11-24T02:57:34.167Z',
        metadataItem: { id: '1', title: 'The End of Oak Street', year: 2026, type: 'MOVIE' },
      },
    ]);

    const result = await pollPlexRatings(mockEnv);
    expect(result.status).toBe('SEEDED');
    expect(mockEnv.PLEX_RATINGS_KV._store.get('last_seen_date')).toBe('2026-11-24T02:57:34.167Z');
    expect(fetchSpy).not.toHaveBeenCalledWith(mockEnv.DEPLOY_HOOK_URL, expect.any(Object));
  });

  it('triggers build and sends Plex Bot Discord alert on a new movie rating', async () => {
    mockEnv.PLEX_RATINGS_KV = createMockKV({
      plex_user_uuid: 'user-uuid-123',
      last_seen_date: '2026-11-24T02:50:00.000Z',
    });

    mockPlexResponses([
      {
        rating: 8,
        date: '2026-11-24T02:57:34.167Z',
        metadataItem: { id: '1', title: 'The End of Oak Street', year: 2026, type: 'MOVIE' },
      },
    ]);

    const result = await pollPlexRatings(mockEnv);
    expect(result.status).toBe('TRIGGERED');
    expect(result.count).toBe(1);
    expect(mockEnv.PLEX_RATINGS_KV._store.get('last_seen_date')).toBe('2026-11-24T02:57:34.167Z');

    expect(fetchSpy).toHaveBeenCalledWith(mockEnv.DEPLOY_HOOK_URL, { method: 'POST' });
    expect(fetchSpy).toHaveBeenCalledWith(
      mockEnv.DISCORD_WEBHOOK_URL,
      expect.objectContaining({
        method: 'POST',
        body: expect.stringMatching(/Plex Bot.*The End of Oak Street \(2026\).*8\/10/s),
      })
    );
  });

  it('includes parent show name for Season ratings and catches re-ratings', async () => {
    mockEnv.PLEX_RATINGS_KV = createMockKV({
      plex_user_uuid: 'user-uuid-123',
      last_seen_date: '2026-11-24T02:40:31.092Z', // previous rating timestamp
    });

    mockPlexResponses([
      {
        rating: 7,
        date: '2026-11-24T02:51:44.420Z', // re-rated timestamp
        metadataItem: {
          id: '2',
          title: 'Season 1',
          year: 2026,
          type: 'SEASON',
          parent: { title: 'The Hawk', year: 2026 },
        },
      },
    ]);

    const result = await pollPlexRatings(mockEnv);
    expect(result.status).toBe('TRIGGERED');
    expect(fetchSpy).toHaveBeenCalledWith(
      mockEnv.DISCORD_WEBHOOK_URL,
      expect.objectContaining({
        body: expect.stringMatching(/The Hawk - Season 1 \(2026\).*7\/10/s),
      })
    );
  });

  it('batches multiple new ratings into one build and one Discord message', async () => {
    mockEnv.PLEX_RATINGS_KV = createMockKV({
      plex_user_uuid: 'user-uuid-123',
      last_seen_date: '2026-11-24T02:00:00.000Z',
    });

    mockPlexResponses([
      {
        rating: 8,
        date: '2026-11-24T02:57:34.167Z',
        metadataItem: { id: '1', title: 'The End of Oak Street', year: 2026, type: 'MOVIE' },
      },
      {
        rating: 7,
        date: '2026-11-24T02:51:44.420Z',
        metadataItem: {
          id: '2',
          title: 'Season 1',
          year: 2026,
          type: 'SEASON',
          parent: { title: 'The Hawk', year: 2026 },
        },
      },
    ]);

    const result = await pollPlexRatings(mockEnv);
    expect(result.status).toBe('TRIGGERED');
    expect(result.count).toBe(2);

    const deployCalls = fetchSpy.mock.calls.filter(([u]) => u === mockEnv.DEPLOY_HOOK_URL);
    expect(deployCalls).toHaveLength(1);

    expect(fetchSpy).toHaveBeenCalledWith(
      mockEnv.DISCORD_WEBHOOK_URL,
      expect.objectContaining({
        body: expect.stringMatching(
          /2 New Plex Ratings.*The End of Oak Street.*The Hawk - Season 1/s
        ),
      })
    );
  });

  it('does nothing when no ratings are newer than last_seen_date', async () => {
    mockEnv.PLEX_RATINGS_KV = createMockKV({
      plex_user_uuid: 'user-uuid-123',
      last_seen_date: '2026-11-24T02:57:34.167Z',
    });

    mockPlexResponses([
      {
        rating: 8,
        date: '2026-11-24T02:57:34.167Z',
        metadataItem: { id: '1', title: 'The End of Oak Street', year: 2026, type: 'MOVIE' },
      },
    ]);

    const result = await pollPlexRatings(mockEnv);
    expect(result.status).toBe('NO_NEW_RATINGS');
    expect(fetchSpy).not.toHaveBeenCalledWith(mockEnv.DEPLOY_HOOK_URL, expect.any(Object));
  });

  it('routes to DISCORD_PLEX_WEBHOOK_URL when configured', async () => {
    mockEnv.DISCORD_PLEX_WEBHOOK_URL = 'https://discord.com/api/webhooks/plex-channel';
    mockEnv.PLEX_RATINGS_KV = createMockKV({
      plex_user_uuid: 'user-uuid-123',
      last_seen_date: '2026-11-24T02:00:00.000Z',
    });

    mockPlexResponses([
      {
        rating: 10,
        date: '2026-11-24T03:00:00.000Z',
        metadataItem: { id: '3', title: 'Interstellar', year: 2014, type: 'MOVIE' },
      },
    ]);

    await pollPlexRatings(mockEnv);
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://discord.com/api/webhooks/plex-channel',
      expect.any(Object)
    );
  });

  it('exposes a healthy fetch endpoint', async () => {
    const res = await plexPoller.fetch();
    expect(res.status).toBe(200);
  });
});
