import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  fetchPlexUserUuid,
  fetchPlexCloudRatings,
  fetchCloudItemMetadata,
  discoverPlexServerUri,
  fetchPlexLibrarySections,
  fetchPlexRatedItems,
  fetchPlexServerRatings,
  enrichItem,
  fetchAndEnrichPlexData,
  run,
} from '../scripts/plex-fetch.mjs';
import fs from 'node:fs/promises';
import { runETL } from '../scripts/lib-etl.mjs';

vi.mock('node:fs/promises');
vi.mock('../scripts/lib-etl.mjs', () => ({
  runETL: vi.fn(),
  mapConcurrent: vi.fn(async (items, limit, fn) => Promise.all(items.map(fn))),
  writeFile: vi.fn(),
}));

vi.mock('../scripts/lib-credentials.mjs', () => ({
  validateEnv: vi.fn(() => ({
    plexToken: 'mock-plex-token',
  })),
}));

describe('Plex Fetch Logic', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    global.fetch = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('fetchPlexUserUuid', () => {
    it('fetches user uuid and username from plex.tv', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ uuid: 'user-uuid-123', username: 'testuser' }),
      });

      const res = await fetchPlexUserUuid({ plexToken: 'tok123' });
      expect(res).toEqual({ uuid: 'user-uuid-123', username: 'testuser' });
      expect(global.fetch).toHaveBeenCalledWith(
        'https://plex.tv/api/v2/user',
        expect.objectContaining({
          headers: expect.objectContaining({
            'X-Plex-Token': 'tok123',
            'X-Plex-Client-Identifier': 'edwelker-site-fetcher',
          }),
        })
      );
    });
  });

  describe('fetchPlexCloudRatings', () => {
    it('fetches and paginates through cloud ratings', async () => {
      // Page 1
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: {
            user: {
              ratingsV2: {
                pageInfo: { hasNextPage: true, endCursor: 'cursor1' },
                nodes: [{ rating: 8, metadataItem: { id: 'm1', title: 'Movie 1', year: 2020 } }],
              },
            },
          },
        }),
      });
      // Page 2
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: {
            user: {
              ratingsV2: {
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: [{ rating: 9, metadataItem: { id: 'm2', title: 'Movie 2', year: 2021 } }],
              },
            },
          },
        }),
      });

      const nodes = await fetchPlexCloudRatings({ plexToken: 'tok', userUuid: 'uuid1' });
      expect(nodes).toHaveLength(2);
      expect(nodes[0].metadataItem.title).toBe('Movie 1');
      expect(nodes[1].metadataItem.title).toBe('Movie 2');
      expect(global.fetch).toHaveBeenCalledTimes(2);
    });

    it('returns empty array if user or ratingsV2 is missing or nodes are omitted', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: { user: null } }),
      });

      const nodes = await fetchPlexCloudRatings({ plexToken: 'tok', userUuid: 'uuid1' });
      expect(nodes).toEqual([]);

      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: { user: { ratingsV2: {} } } }),
      });

      const emptyNodes = await fetchPlexCloudRatings({ plexToken: 'tok', userUuid: 'uuid1' });
      expect(emptyNodes).toEqual([]);
    });

    it('throws when GraphQL returns errors and marks auth errors', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          errors: [{ message: 'Token expired or unauthorized' }],
        }),
      });

      await expect(
        fetchPlexCloudRatings({ plexToken: 'expired-tok', userUuid: 'uuid1' })
      ).rejects.toMatchObject({
        message: 'Plex GraphQL error: Token expired or unauthorized',
        isAuthError: true,
      });

      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          errors: [{ message: 'Internal upstream timeout' }],
        }),
      });

      try {
        await fetchPlexCloudRatings({ plexToken: 'tok', userUuid: 'uuid1' });
        expect.unreachable('should have thrown');
      } catch (err) {
        expect(err.message).toBe('Plex GraphQL error: Internal upstream timeout');
        expect(err.isAuthError).toBeUndefined();
      }
    });
  });

  describe('fetchCloudItemMetadata', () => {
    it('fetches item metadata from metadata.provider.plex.tv', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          MediaContainer: {
            Metadata: [{ title: 'Fetched Movie', year: 2026, thumb: 'https://thumb.jpg' }],
          },
        }),
      });

      const meta = await fetchCloudItemMetadata({ id: 'meta1', plexToken: 'tok' });
      expect(meta?.title).toBe('Fetched Movie');
      expect(meta?.thumb).toBe('https://thumb.jpg');
    });

    it('returns null when metadata array is empty or on network error', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ MediaContainer: {} }),
      });
      expect(await fetchCloudItemMetadata({ id: 'meta-empty', plexToken: 'tok' })).toBeNull();

      global.fetch.mockRejectedValueOnce(new Error('Network failure'));
      const meta = await fetchCloudItemMetadata({ id: 'meta-fail', plexToken: 'tok' });
      expect(meta).toBeNull();
    });
  });

  describe('discoverPlexServerUri', () => {
    it('discovers server with https connection', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            name: 'HomeServer',
            provides: 'server',
            accessToken: 'custom-token',
            connections: [
              { protocol: 'http', uri: 'http://192.168.1.10:32400' },
              { protocol: 'https', uri: 'https://192-168-1-10.plex.direct:32400' },
            ],
          },
        ],
      });

      const result = await discoverPlexServerUri({ plexToken: 'token123' });
      expect(result.uri).toBe('https://192-168-1-10.plex.direct:32400');
      expect(result.token).toBe('custom-token');
      expect(global.fetch).toHaveBeenCalledWith(
        'https://plex.tv/api/v2/resources?includeHttps=1&includeRelay=1',
        expect.objectContaining({
          headers: expect.objectContaining({
            'X-Plex-Token': 'token123',
          }),
        })
      );
    });

    it('falls back to non-https uri and original token when accessToken is not set', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            name: 'LocalOnlyServer',
            provides: 'server',
            connections: [{ protocol: 'http', uri: 'http://localhost:32400' }],
          },
        ],
      });

      const result = await discoverPlexServerUri({ plexToken: 'original-token' });
      expect(result.uri).toBe('http://localhost:32400');
      expect(result.token).toBe('original-token');
    });

    it('throws error when no server is returned', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => [{ provides: 'player' }],
      });

      await expect(discoverPlexServerUri({ plexToken: 't' })).rejects.toThrow(
        'No Plex Media Server found'
      );
    });

    it('throws error when resources payload is not an array or server has no connections field', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ invalid: true }),
      });
      await expect(discoverPlexServerUri({ plexToken: 't' })).rejects.toThrow(
        'No Plex Media Server found'
      );

      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => [{ name: 'NoConnServer', provides: 'server' }],
      });
      await expect(discoverPlexServerUri({ plexToken: 't' })).rejects.toThrow(
        'No valid connection URI found'
      );
    });

    it('throws error when server has no valid connections', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => [{ name: 'DeadServer', provides: 'server', connections: [] }],
      });

      await expect(discoverPlexServerUri({ plexToken: 't' })).rejects.toThrow(
        'No valid connection URI found'
      );
    });
  });

  describe('fetchPlexLibrarySections', () => {
    it('fetches and filters movie and show sections', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          MediaContainer: {
            Directory: [
              { key: '1', title: 'Movies', type: 'movie' },
              { key: '2', title: 'TV Shows', type: 'show' },
              { key: '3', title: 'Music', type: 'artist' },
            ],
          },
        }),
      });

      const sections = await fetchPlexLibrarySections({
        plexUrl: 'http://localhost:32400',
        plexToken: 'tok',
      });

      expect(sections).toHaveLength(2);
      expect(sections[0].key).toBe('1');
      expect(sections[1].key).toBe('2');
    });

    it('returns empty array when Directory or Metadata is missing', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ MediaContainer: {} }),
      });
      expect(
        await fetchPlexLibrarySections({ plexUrl: 'http://localhost:32400', plexToken: 'tok' })
      ).toEqual([]);
    });

    it('handles single object Directory instead of array', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          MediaContainer: {
            Directory: { key: '1', title: 'Movies', type: 'movie' },
          },
        }),
      });

      const sections = await fetchPlexLibrarySections({
        plexUrl: 'http://localhost:32400',
        plexToken: 'tok',
      });

      expect(sections).toHaveLength(1);
      expect(sections[0].type).toBe('movie');
    });
  });

  describe('fetchPlexRatedItems', () => {
    it('fetches and filters rated items in section', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          MediaContainer: {
            Metadata: [
              { ratingKey: '10', title: 'Rated Movie', userRating: 8 },
              { ratingKey: '11', title: 'Unrated Movie', userRating: 0 },
              { ratingKey: '12', title: 'Missing Rating Movie' },
            ],
          },
        }),
      });

      const items = await fetchPlexRatedItems({
        plexUrl: 'http://localhost:32400',
        plexToken: 'tok',
        sectionKey: '1',
      });

      expect(items).toHaveLength(1);
      expect(items[0].ratingKey).toBe('10');
    });

    it('handles single Metadata object', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          MediaContainer: {
            Metadata: { ratingKey: '20', title: 'Single Show', userRating: 10 },
          },
        }),
      });

      const items = await fetchPlexRatedItems({
        plexUrl: 'http://localhost:32400',
        plexToken: 'tok',
        sectionKey: '2',
      });

      expect(items).toHaveLength(1);
      expect(items[0].ratingKey).toBe('20');
    });
  });

  describe('fetchPlexServerRatings', () => {
    it('fetches rated items across sections', async () => {
      // Sections call
      global.fetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            MediaContainer: { Directory: [{ key: '1', type: 'movie' }] },
          }),
        })
        // Rated items call
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            MediaContainer: { Metadata: [{ title: 'PMS Movie', userRating: 8 }] },
          }),
        });

      const items = await fetchPlexServerRatings({
        plexUrl: 'http://localhost:32400',
        plexToken: 'tok',
      });
      expect(items).toHaveLength(1);
      expect(items[0].title).toBe('PMS Movie');
    });

    it('auto-discovers server URI and access token when plexUrl is omitted', async () => {
      global.fetch
        // 1. Discover resources call
        .mockResolvedValueOnce({
          ok: true,
          json: async () => [
            {
              name: 'HomePlex',
              provides: 'server',
              accessToken: 'discovered-server-token',
              connections: [{ protocol: 'https', uri: 'https://home.plex.direct:32400' }],
            },
          ],
        })
        // 2. Sections call using discovered URI & token
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            MediaContainer: { Directory: [{ key: '4', type: 'movie' }] },
          }),
        })
        // 3. Rated items call
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            MediaContainer: { Metadata: [{ title: 'Discovered Film', userRating: 9 }] },
          }),
        });

      const items = await fetchPlexServerRatings({ plexUrl: '', plexToken: 'account-token' });
      expect(items).toHaveLength(1);
      expect(items[0].title).toBe('Discovered Film');
      expect(global.fetch).toHaveBeenNthCalledWith(
        2,
        'https://home.plex.direct:32400/library/sections',
        expect.objectContaining({
          headers: expect.objectContaining({ 'X-Plex-Token': 'discovered-server-token' }),
        })
      );
    });

    it('returns empty array and logs warning if server is unreachable', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      global.fetch.mockRejectedValueOnce(new Error('Connection refused'));

      const items = await fetchPlexServerRatings({
        plexUrl: 'http://localhost:32400',
        plexToken: 'tok',
      });
      expect(items).toEqual([]);
      expect(warnSpy).toHaveBeenCalled();
    });
  });

  describe('enrichItem', () => {
    it('uses cached item if available in cache Map', async () => {
      const item = {
        Guid: [{ id: 'imdb://tt12345' }],
      };
      const cache = new Map([['tt12345', { poster: 'cached-poster.jpg', director: 'Cached' }]]);

      const result = await enrichItem(item, { cache, apiKey: 'apikey' });
      expect(result.poster).toBe('cached-poster.jpg');
      expect(result.director).toBe('Cached');
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('fetches from TMDB when item is not in cache', async () => {
      const item = {
        type: 'movie',
        Guid: [{ id: 'tmdb://550' }],
        Director: [{ tag: 'Plex Director' }],
        Genre: [{ tag: 'Drama' }],
      };
      const cache = new Map();

      global.fetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            poster_path: '/fight_club.jpg',
            genres: [{ name: 'Drama' }, { name: 'Thriller' }],
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            crew: [{ job: 'Director', name: 'David Fincher' }],
          }),
        });

      const result = await enrichItem(item, { cache, apiKey: 'test-key' });
      expect(result.poster).toBe('https://image.tmdb.org/t/p/w500/fight_club.jpg');
      expect(result.director).toBe('David Fincher');
      expect(result.genres).toEqual(['drama', 'thriller']);
    });

    it('handles missing apiKey, show type, tmdb cache hits, and sparse TMDB responses', async () => {
      // Cache hit via tmdbId
      const cached = await enrichItem(
        { type: 'show', Guid: [{ id: 'tmdb://42' }] },
        {
          cache: new Map([['42', { poster: 'https://cached.jpg', director: 'Showrunner' }]]),
          apiKey: 'k',
        }
      );
      expect(cached.poster).toBe('https://cached.jpg');

      // No apiKey skips TMDB
      const noKey = await enrichItem({ type: 'show', title: 'No Key Show' }, { cache: new Map() });
      expect(noKey).toMatchObject({ poster: null, director: 'Unknown', genres: [] });
      expect(global.fetch).not.toHaveBeenCalled();

      // Sparse TMDB response for show (no poster_path, no Director in crew, no genres)
      global.fetch
        .mockResolvedValueOnce({ ok: true, json: async () => ({}) })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ crew: [{ job: 'Writer', name: 'W' }] }),
        });

      const sparse = await enrichItem(
        { type: 'show', director: 'Existing Dir', Guid: [{ id: 'tmdb://101' }] },
        { cache: new Map(), apiKey: 'test-key' }
      );
      expect(sparse).toMatchObject({ poster: null, director: 'Existing Dir', genres: [] });
    });

    it('gracefully falls back to Plex director/genres if TMDB fails', async () => {
      const item = {
        type: 'movie',
        Guid: [{ id: 'tmdb://99999' }],
        Director: [{ tag: 'Fallback Director' }],
        Genre: ['Horror'],
      };
      const cache = new Map();
      const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      global.fetch.mockRejectedValue(new Error('TMDB Network Error'));

      const result = await enrichItem(item, { cache, apiKey: 'test-key' });
      expect(result.poster).toBeNull();
      expect(result.director).toBe('Fallback Director');
      expect(result.genres).toEqual(['Horror']);
      expect(consoleWarnSpy).toHaveBeenCalled();
    });
  });

  describe('fetchAndEnrichPlexData', () => {
    it('loads archive, fetches user & cloud & pms ratings, merges append-only, and saves archive', async () => {
      // 1. Existing historical archive with 1 item
      fs.readFile.mockResolvedValueOnce(
        JSON.stringify([
          {
            id: 'legacy-1',
            title: 'Preserved Historical Film',
            year: 1960,
            rating: 10,
            type: 'movie',
            poster: 'legacy.jpg',
            director: 'Legacy Director',
          },
        ])
      );

      // 2. User info call
      global.fetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ uuid: 'uuid-10', username: 'edwelker' }),
        })
        // 3. Cloud ratings GraphQL call
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            data: {
              user: {
                ratingsV2: {
                  pageInfo: { hasNextPage: false },
                  nodes: [
                    {
                      rating: 9,
                      date: '2026-10-13T00:00:00.000Z',
                      metadataItem: {
                        id: 'cloud-1',
                        title: 'Cloud New Movie',
                        year: 2026,
                        type: 'MOVIE',
                      },
                    },
                  ],
                },
              },
            },
          }),
        })
        // 4. Cloud item metadata call
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            MediaContainer: {
              Metadata: [
                {
                  title: 'Cloud New Movie',
                  year: 2026,
                  thumb: 'https://cloud-poster.jpg',
                  Director: [{ tag: 'Cloud Director' }],
                  Genre: [{ tag: 'Sci-Fi' }],
                },
              ],
            },
          }),
        })
        // 5. PMS Sections call
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            MediaContainer: { Directory: [] },
          }),
        });

      fs.writeFile.mockResolvedValueOnce(undefined);

      const result = await fetchAndEnrichPlexData({
        plexServerUrl: 'http://localhost:32400',
        plexToken: 'tok',
        archivePath: 'archive.json',
      });

      // Both legacy and new cloud item must be preserved
      expect(result).toHaveLength(2);
      expect(result.find((r) => r.title === 'Preserved Historical Film')).toBeDefined();
      expect(result.find((r) => r.title === 'Cloud New Movie')).toBeDefined();
      expect(fs.writeFile).toHaveBeenCalledWith(
        'archive.json',
        expect.stringContaining('Preserved Historical Film'),
        'utf-8'
      );
    });

    it('falls back to cachePath when archivePath is missing, reuses cached metadata, enriches via TMDB, and maps PMS ratings', async () => {
      // 1. archivePath missing -> falls back to cachePath
      fs.readFile.mockRejectedValueOnce(new Error('ENOENT')).mockResolvedValueOnce(
        JSON.stringify({
          allRatings: [
            {
              id: 'cached-1',
              title: 'Cached Classic',
              year: 1999,
              rating: 8,
              type: 'movie',
              poster: 'https://cached-poster.jpg',
              director: 'Cached Director',
              genres: ['drama'],
            },
          ],
        })
      );

      global.fetch
        // 2. User info
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ uuid: 'uuid-20', username: 'edwelker' }),
        })
        // 3. Cloud ratings: one cached hit + one uncached item missing poster/director
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            data: {
              user: {
                ratingsV2: {
                  pageInfo: { hasNextPage: false },
                  nodes: [
                    {
                      rating: 10,
                      date: '2026-11-01T00:00:00.000Z',
                      metadataItem: {
                        id: 'cloud-cached',
                        title: 'Cached Classic',
                        year: 1999,
                        type: 'MOVIE',
                      },
                    },
                    {
                      rating: 8,
                      date: '2026-11-02T00:00:00.000Z',
                      metadataItem: {
                        id: 'cloud-tmdb',
                        title: 'Needs Enrichment',
                        year: 2025,
                        type: 'MOVIE',
                      },
                    },
                  ],
                },
              },
            },
          }),
        })
        // 4. Cloud metadata only for uncached item (missing thumb & Director, has tmdb guid)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            MediaContainer: {
              Metadata: [
                {
                  title: 'Needs Enrichment',
                  year: 2025,
                  Guid: [{ id: 'tmdb://777' }],
                },
              ],
            },
          }),
        })
        // 5. TMDB movie details
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            poster_path: '/enriched.jpg',
            genres: [{ name: 'Action' }],
          }),
        })
        // 6. TMDB movie credits
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            crew: [{ job: 'Director', name: 'TMDB Director' }],
          }),
        })
        // 7. PMS sections
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            MediaContainer: { Directory: [{ key: '1', type: 'movie' }] },
          }),
        })
        // 8. PMS rated items (movie with tmdb guid + show with imdb guid)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            MediaContainer: {
              Metadata: [
                {
                  ratingKey: 'pms-m1',
                  type: 'movie',
                  title: 'Local Movie',
                  year: 2024,
                  userRating: 8.6,
                  lastRatedAt: 1700000000,
                  thumb: 'https://pms-poster.jpg',
                  Guid: [{ id: 'tmdb://888' }],
                  Director: [{ tag: 'Local Dir' }],
                  Genre: [{ tag: 'Thriller' }],
                },
                {
                  ratingKey: 'pms-s1',
                  type: 'show',
                  title: 'Local Show',
                  year: 2023,
                  userRating: 9,
                  Guid: [{ id: 'imdb://tt9999999' }],
                  Genre: ['Comedy'],
                },
              ],
            },
          }),
        });

      fs.writeFile.mockResolvedValueOnce(undefined);

      const result = await fetchAndEnrichPlexData({
        plexServerUrl: 'http://localhost:32400',
        plexToken: 'tok',
        tmdbApiKey: 'tmdb-key',
        archivePath: 'missing-archive.json',
        cachePath: 'cache-plex.json',
      });

      const cachedItem = result.find((r) => r.title === 'Cached Classic');
      expect(cachedItem).toMatchObject({
        poster: 'https://cached-poster.jpg',
        director: 'Cached Director',
        rating: 10,
      });

      const enrichedItem = result.find((r) => r.title === 'Needs Enrichment');
      expect(enrichedItem).toMatchObject({
        tmdbId: 777,
        href: 'https://www.themoviedb.org/movie/777',
        poster: 'https://image.tmdb.org/t/p/w500/enriched.jpg',
        director: 'TMDB Director',
        genres: ['action'],
      });

      const pmsMovie = result.find((r) => r.title === 'Local Movie');
      expect(pmsMovie).toMatchObject({
        id: 'pms-m1',
        rating: 9,
        href: 'https://www.themoviedb.org/movie/888',
        poster: 'https://pms-poster.jpg',
        director: 'Local Dir',
        genres: ['Thriller'],
        date: new Date(1700000000 * 1000).toISOString(),
      });

      const pmsShow = result.find((r) => r.title === 'Local Show');
      expect(pmsShow).toMatchObject({
        id: 'pms-s1',
        type: 'show',
        href: 'https://www.imdb.com/title/tt9999999/',
        genres: ['Comedy'],
      });
    });

    it('filters non-movie/show cloud nodes, handles sparse cloud/PMS metadata, and supports imdb-only cloud items', async () => {
      fs.readFile.mockResolvedValueOnce(
        JSON.stringify({
          allRatings: [
            {
              id: 'cached-id',
              imdbId: 'tt0000001',
              title: 'Cached No Year',
              poster: 'https://p.jpg',
              director: 'Dir',
            },
          ],
        })
      );

      global.fetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ uuid: 'uuid-40', username: 'edwelker' }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            data: {
              user: {
                ratingsV2: {
                  pageInfo: { hasNextPage: false },
                  nodes: [
                    {
                      rating: 7,
                      date: '2026-11-03T00:00:00.000Z',
                      metadataItem: {
                        id: 'ep-1',
                        title: 'Some Episode',
                        year: 2025,
                        type: 'EPISODE',
                      },
                    },
                    {
                      rating: 8,
                      date: '2026-11-04T00:00:00.000Z',
                      metadataItem: {
                        id: 'cloud-show',
                        title: 'Sparse Show',
                        year: 2025,
                        type: 'SHOW',
                      },
                    },
                    {
                      rating: 6,
                      date: '2026-11-05T00:00:00.000Z',
                      metadataItem: { id: 'cloud-empty', type: '' },
                    },
                  ],
                },
              },
            },
          }),
        })
        // Cloud metadata for Sparse Show (has tmdbId, TMDB returns empty)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            MediaContainer: {
              Metadata: [{ Guid: [{ id: 'tmdb://321' }] }],
            },
          }),
        })
        // Cloud metadata for cloud-empty (null metadata)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ MediaContainer: {} }),
        })
        // TMDB details + credits for Sparse Show (empty)
        .mockResolvedValueOnce({ ok: true, json: async () => ({}) })
        .mockResolvedValueOnce({ ok: true, json: async () => ({}) })
        // PMS sections
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ MediaContainer: { Directory: [{ key: '1', type: 'movie' }] } }),
        })
        // PMS rated item with relative thumb, id instead of ratingKey, no year/Director/lastRatedAt
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            MediaContainer: {
              Metadata: [
                {
                  id: 'pms-fallback-id',
                  type: 'movie',
                  title: 'Sparse PMS Film',
                  userRating: 7,
                  thumb: '/library/metadata/1/thumb',
                },
              ],
            },
          }),
        });

      fs.writeFile.mockResolvedValueOnce(undefined);

      const result = await fetchAndEnrichPlexData({
        plexServerUrl: 'http://localhost:32400',
        plexToken: 'tok',
        tmdbApiKey: 'tmdb-key',
        archivePath: 'archive.json',
      });

      expect(result.find((r) => r.title === 'Some Episode')).toBeUndefined();
      expect(result.find((r) => r.title === 'Sparse Show')).toMatchObject({
        type: 'show',
        tmdbId: 321,
        href: 'https://www.themoviedb.org/tv/321',
        director: 'Unknown',
      });
      expect(result.find((r) => r.title === 'Sparse PMS Film')).toMatchObject({
        id: 'pms-fallback-id',
        year: 0,
        poster: '',
        director: 'Unknown',
        date: undefined,
      });
    });

    it('starts with an empty archive when both archivePath and cachePath are unreadable', async () => {
      fs.readFile
        .mockRejectedValueOnce(new Error('ENOENT archive'))
        .mockRejectedValueOnce(new Error('ENOENT cache'));

      global.fetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ uuid: 'uuid-30', username: 'edwelker' }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            data: { user: { ratingsV2: { pageInfo: { hasNextPage: false }, nodes: [] } } },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ MediaContainer: { Directory: [] } }),
        });

      fs.writeFile.mockResolvedValueOnce(undefined);

      const result = await fetchAndEnrichPlexData({
        plexServerUrl: 'http://localhost:32400',
        plexToken: 'tok',
        archivePath: 'missing-archive.json',
        cachePath: 'missing-cache.json',
      });

      expect(result).toEqual([]);
    });
  });

  describe('run', () => {
    it('calls runETL with appropriate options', async () => {
      process.env.PLEX_USERNAME = 'myuser';
      process.env.PLEX_SERVER_URL = 'http://127.0.0.1:32400';

      await run();

      expect(runETL).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Plex',
          outFile: 'src/data/plex.json',
          defaultData: expect.objectContaining({
            username: 'ewelker',
          }),
        })
      );

      delete process.env.PLEX_USERNAME;
      delete process.env.PLEX_SERVER_URL;
    });

    it('executes fetcher and transform callbacks passed to runETL', async () => {
      let capturedOptions;
      runETL.mockImplementationOnce(async (options) => {
        capturedOptions = options;
      });

      fs.readFile.mockResolvedValueOnce(JSON.stringify([]));
      fs.writeFile.mockResolvedValueOnce(undefined);

      // User info call
      global.fetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ uuid: 'uuid-1', username: 'edwelker' }),
        })
        // Cloud ratings call
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            data: { user: { ratingsV2: { pageInfo: { hasNextPage: false }, nodes: [] } } },
          }),
        })
        // PMS sections call
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ MediaContainer: { Directory: [] } }),
        });

      delete process.env.PLEX_SERVER_URL;
      process.env.PLEX_URL = 'http://127.0.0.1:32400';
      await run();

      expect(capturedOptions).toBeDefined();
      const rawData = await capturedOptions.fetcher();
      expect(rawData).toEqual([]);
      const transformed = capturedOptions.transform([]);
      expect(transformed.allRatings).toEqual([]);
      delete process.env.PLEX_URL;
    });
  });
});
