import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fetchIntervalsData } from '../scripts/cycling-fetch.mjs';
import {
  fetchListenBrainz,
  fetchListensSince,
  fetchMusicData,
  USER_AGENT,
} from '../scripts/music-fetch.mjs';
import { fetchFlickrData } from '../scripts/flickr-fetch.mjs';

// Mock the global fetch function
global.fetch = vi.fn();

// Mock credentials validation to avoid needing actual env vars during tests
vi.mock('../scripts/lib-credentials.mjs', () => ({
  validateEnv: vi.fn(() => ({
    clientId: 'mock-client-id',
    clientSecret: 'mock-secret',
    refreshToken: 'mock-refresh',
    username: 'mock-user',
    apiKey: 'mock-api-key',
  })),
}));

describe('Cycling Fetch Logic (Intervals.icu)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe('fetchIntervalsData', () => {
    it('should fetch activities from Intervals.icu successfully and map them', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            id: 'i12345',
            name: 'Test Activity',
            type: 'Ride',
            distance: 10000,
            total_elevation_gain: 100,
            start_date: '2026-06-01T12:00:00Z',
            trainer: true,
            strava_id: '987654321',
          },
        ],
      });

      const activities = await fetchIntervalsData({ apiKey: 'key', athleteId: 'athlete' });

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('https://intervals.icu/api/v1/athlete/athlete/activities?oldest='),
        expect.objectContaining({
          headers: {
            Authorization: 'Basic QVBJX0tFWTprZXk=', // API_KEY:key in base64
          },
        })
      );

      expect(activities).toHaveLength(1);
      expect(activities[0]).toEqual({
        id: 987654321,
        url: 'https://www.strava.com/activities/987654321',
        name: 'Test Activity',
        type: 'Ride',
        sport_type: 'Ride',
        distance: 10000,
        total_elevation_gain: 100,
        start_date: '2026-06-01T12:00:00Z',
        trainer: true,
        visibility: 'everyone',
      });
    });

    it('should handle activities without strava_id by falling back to strava profile link', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            id: 'i12345',
            name: 'Garmin Activity',
            type: 'Ride',
            distance: 10000,
            total_elevation_gain: 100,
            start_date: '2026-06-01T12:00:00Z',
            trainer: false,
          },
        ],
      });

      const activities = await fetchIntervalsData({ apiKey: 'key', athleteId: 'athlete' });

      expect(activities).toHaveLength(1);
      expect(activities[0]).toEqual({
        id: 'i12345',
        url: 'https://www.strava.com/athletes/43444098',
        name: 'Garmin Activity',
        type: 'Ride',
        sport_type: 'Ride',
        distance: 10000,
        total_elevation_gain: 100,
        start_date: '2026-06-01T12:00:00Z',
        trainer: false,
        visibility: 'everyone',
      });
    });

    it('should throw an error on failed request', async () => {
      global.fetch.mockResolvedValueOnce({ ok: false, status: 500, statusText: 'Internal Error' });
      await expect(fetchIntervalsData({ apiKey: 'key', athleteId: 'athlete' })).rejects.toThrow(
        'Request failed: 500 Internal Error'
      );
    });
  });
});

describe('Music Fetch Logic (ListenBrainz)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('fetchListenBrainz sends User-Agent, optional Authorization token, handles 204, and respects rate limits', async () => {
    const sleepFn = vi.fn().mockResolvedValue(undefined);
    const headers = new Map([
      ['x-ratelimit-remaining', '1'],
      ['x-ratelimit-reset-in', '2'],
    ]);
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce({ status: 204, ok: true })
      .mockResolvedValueOnce({
        status: 200,
        ok: true,
        headers: { get: (k) => headers.get(k) ?? null },
        json: async () => ({ payload: { ok: true } }),
      });

    const empty = await fetchListenBrainz('https://api.listenbrainz.org/1/test', {
      token: 'secret-tok',
      fetchFn,
      sleepFn,
    });
    expect(empty).toBeNull();
    expect(fetchFn).toHaveBeenNthCalledWith(1, 'https://api.listenbrainz.org/1/test', {
      headers: {
        Accept: 'application/json',
        'User-Agent': USER_AGENT,
        Authorization: 'Token secret-tok',
      },
    });

    const data = await fetchListenBrainz('https://api.listenbrainz.org/1/test2', {
      fetchFn,
      sleepFn,
    });
    expect(data).toEqual({ payload: { ok: true } });
    expect(fetchFn).toHaveBeenNthCalledWith(2, 'https://api.listenbrainz.org/1/test2', {
      headers: {
        Accept: 'application/json',
        'User-Agent': USER_AGENT,
      },
    });
    expect(sleepFn).toHaveBeenCalledWith(2100);
  });

  it('fetchListenBrainz throws with status and sanitized URL on HTTP failure', async () => {
    const fetchFn = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
    });

    await expect(
      fetchListenBrainz('https://api.listenbrainz.org/1/user/edwelker/listens?token=leakme', {
        fetchFn,
      })
    ).rejects.toMatchObject({
      message: expect.stringContaining('401 Unauthorized'),
      status: 401,
      statusText: 'Unauthorized',
    });

    const fetchFn2 = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 503,
      statusText: 'Service Unavailable',
    });
    try {
      await fetchListenBrainz('https://api.listenbrainz.org/1/x?token=secret123', {
        fetchFn: fetchFn2,
      });
    } catch (err) {
      expect(err.message).not.toContain('secret123');
      expect(err.message).toContain('REDACTED');
    }
  });

  it('fetchListensSince paginates with max_ts and stops at minTs or short page', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          payload: {
            listens: [{ listened_at: 2000 }, { listened_at: 1800 }],
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          payload: {
            listens: [{ listened_at: 1500 }, { listened_at: 900 }],
          },
        }),
      });

    const listens = await fetchListensSince({
      username: 'edwelker',
      minTs: 1000,
      count: 2,
      fetchFn,
      sleepFn: vi.fn(),
    });

    expect(listens.map((l) => l.listened_at)).toEqual([2000, 1800, 1500]);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(fetchFn.mock.calls[0][0]).toContain('/user/edwelker/listens?count=2');
    expect(fetchFn.mock.calls[1][0]).toContain('/user/edwelker/listens?count=2&max_ts=1800');
  });

  it('fetchListensSince stops immediately on an empty batch', async () => {
    const fetchFn = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ payload: { listens: [] } }),
    });

    const listens = await fetchListensSince({
      username: 'edwelker',
      minTs: 1000,
      fetchFn,
      sleepFn: vi.fn(),
    });
    expect(listens).toEqual([]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('fetchMusicData calls listen-count, 3 all_time stats endpoints, and listens pagination', async () => {
    global.fetch
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ payload: { count: 280000 } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ payload: { artists: [{ artist_name: 'Phish', listen_count: 100 }] } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ payload: { release_groups: [] } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ payload: { recordings: [] } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ payload: { listens: [{ listened_at: 1_750_000_000 }] } }),
      });

    const data = await fetchMusicData({
      username: 'edwelker',
      nowMs: 1_750_000_100 * 1000,
    });

    expect(global.fetch).toHaveBeenCalledTimes(5);
    const urls = global.fetch.mock.calls.map((c) => c[0]);
    expect(urls[0]).toContain('/user/edwelker/listen-count');
    expect(urls[1]).toContain('/stats/user/edwelker/artists?range=all_time');
    expect(urls[2]).toContain('/stats/user/edwelker/release-groups?range=all_time');
    expect(urls[3]).toContain('/stats/user/edwelker/recordings?range=all_time');
    expect(urls[4]).toContain('/user/edwelker/listens?count=1000');
    expect(data.listenCount.payload.count).toBe(280000);
    expect(data.listens).toHaveLength(1);
  });

  it('should throw an error on a failed fetch', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: false,
      status: 503,
      statusText: 'Service Unavailable',
    });
    await expect(fetchMusicData({ username: 'testuser' })).rejects.toThrow(
      'Request failed: 503 Service Unavailable'
    );
  });
});

describe('Flickr Fetch Logic', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('should fetch flickr data successfully', async () => {
    const mockFlickrResponse = { stat: 'ok', photos: { photo: [{ id: '1' }] } };
    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => mockFlickrResponse,
    });

    const data = await fetchFlickrData('mock-api-key');

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('flickr.com'),
      expect.anything()
    );
    expect(data).toEqual(mockFlickrResponse);
  });

  it('throws an auth error when Flickr returns stat fail with code 100', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ stat: 'fail', code: 100, message: 'Invalid API Key' }),
    });

    await expect(fetchFlickrData('bad-key')).rejects.toMatchObject({
      message: 'Flickr API error 100: Invalid API Key',
      code: 100,
      isAuthError: true,
    });
  });

  it('throws a non-auth error when Flickr returns stat fail with upstream code', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ stat: 'fail', code: 105, message: 'Service currently unavailable' }),
    });

    try {
      await fetchFlickrData('good-key');
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err.message).toBe('Flickr API error 105: Service currently unavailable');
      expect(err.code).toBe(105);
      expect(err.isAuthError).toBeUndefined();
    }
  });

  it('should throw an error on a failed fetch', async () => {
    global.fetch.mockResolvedValueOnce({ ok: false, status: 500, statusText: 'Server Error' });
    await expect(fetchFlickrData('mock-api-key')).rejects.toThrow(
      'Request failed: 500 Server Error'
    );
  });
});
