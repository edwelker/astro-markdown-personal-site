import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import {
  fetchReleaseGroupMetaBatch,
  resolveAlbumMetadata,
  searchItunesAlbumCover,
  searchMusicBrainzReleaseGroup,
} from '../scripts/music-album-resolver.mjs';
import { albumLookupKey } from '../scripts/music-logic.mjs';

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

describe('Music Album Resolver', () => {
  it('batch-fetches release group metadata from ListenBrainz', async () => {
    const fetchFn = vi.fn().mockResolvedValueOnce(
      jsonResponse({
        'rg-1': {
          release_group: {
            name: 'These Killing Times',
            caa_release_mbid: 'rel-1',
            caa_id: 12345,
          },
        },
      })
    );

    const meta = await fetchReleaseGroupMetaBatch(['rg-1', 'rg-1'], {
      token: 'tok',
      fetchFn,
      sleepFn: vi.fn(),
    });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(meta['rg-1']).toEqual({
      name: 'These Killing Times',
      caaReleaseMbid: 'rel-1',
      caaId: 12345,
    });
  });

  it('searches MusicBrainz release groups and rejects mismatched numbers or artists', async () => {
    const fetchFn = vi.fn().mockResolvedValueOnce(
      jsonResponse({
        'release-groups': [
          {
            id: 'rg-wrong-no3',
            score: 100,
            title: 'Tchaikovsky: Piano Concerto no. 1 / Prokofiev: Piano Concerto no. 3',
            'artist-credit': [{ name: 'Prokofiev' }, { name: 'Tchaikovsky' }],
          },
          {
            id: 'rg-right-no2',
            score: 100,
            title: 'Prokofiev: Piano Concerto no. 2 / Tchaikovsky: Piano Concerto no. 1',
            'artist-credit': [{ name: 'Prokofiev' }, { name: 'Beatrice Rana' }],
          },
        ],
      })
    );

    const match = await searchMusicBrainzReleaseGroup(
      'Sergei Prokofiev',
      'Prokofiev: Piano Concerto no. 2 / Tchaikovsky: Piano Concerto no. 1',
      { fetchFn, sleepFn: vi.fn() }
    );

    expect(match?.releaseGroupMbid).toBe('rg-right-no2');
    expect(match?.creditArtists).toEqual(['Prokofiev', 'Beatrice Rana']);
  });

  it('prefers MusicBrainz release groups that credit the artist over title-only matches', async () => {
    const fetchFn = vi.fn().mockResolvedValueOnce(
      jsonResponse({
        'release-groups': [
          {
            id: 'rg-title-only',
            score: 100,
            title: 'Tchaikovsky: Nutcracker Suite',
            'artist-credit': [{ name: 'Pop Network Orchestra' }],
          },
          {
            id: 'rg-credited',
            score: 95,
            title: 'Tchaikovsky: Nutcracker Suite',
            'artist-credit': [
              { name: 'Pyotr Ilyich Tchaikovsky' },
              { name: 'Mstislav Rostropovich' },
            ],
          },
        ],
      })
    );

    const match = await searchMusicBrainzReleaseGroup(
      'Pyotr Ilyich Tchaikovsky',
      'Tchaikovsky: Nutcracker Suite',
      { fetchFn, sleepFn: vi.fn() }
    );

    expect(match?.releaseGroupMbid).toBe('rg-credited');
    expect(match?.creditArtists).toEqual(['Pyotr Ilyich Tchaikovsky', 'Mstislav Rostropovich']);
  });

  it('upgrades matched iTunes cover art to 300x300 and uses extra performer credits', async () => {
    const fetchFn = vi.fn().mockResolvedValueOnce(
      jsonResponse({
        results: [
          {
            collectionName: 'Stone Trail',
            artistName: 'Off the Beaten Path Ensemble',
            artworkUrl100: 'https://is1-ssl.mzstatic.com/image/100x100bb.jpg',
          },
        ],
      })
    );

    const image = await searchItunesAlbumCover(
      'Dobrinka Tabakova',
      'Stone Trail',
      ['Off the Beaten Path Ensemble'],
      { fetchFn, sleepFn: vi.fn() }
    );

    expect(image).toBe('https://is1-ssl.mzstatic.com/image/300x300bb.jpg');
  });

  it('verifies mappings, resolves explicit release MBIDs and MB/iTunes fallbacks, and caches results', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'album-resolver-'));
    const cachePath = path.join(tmpDir, 'album-covers.json');
    const nowMs = Date.parse('2026-12-15T12:00:00Z');
    const nowSec = Math.floor(nowMs / 1000);

    const listens = [
      // Verified album (no extra lookup needed)
      {
        listened_at: nowSec - 60,
        track_metadata: {
          artist_name: 'Emma Ruth Rundle',
          release_name: 'These Killing Times',
          track_name: 'Enough',
          mbid_mapping: {
            release_group_mbid: 'rg-good',
            caa_release_mbid: 'rel-good',
            caa_id: 555,
          },
        },
      },
      // Mismatched mapping with explicit lastfm_release_mbid
      {
        listened_at: nowSec - 120,
        track_metadata: {
          artist_name: 'Sergei Prokofiev',
          release_name: 'Fiftieth Anniversary Edition',
          track_name: 'Concerto 4',
          additional_info: { lastfm_release_mbid: 'rel-50th' },
          mbid_mapping: { release_group_mbid: 'rg-bad' },
        },
      },
      // Missing mapping resolved via MusicBrainz search -> iTunes fallback
      {
        listened_at: nowSec - 180,
        track_metadata: {
          artist_name: 'Dobrinka Tabakova',
          release_name: 'Stone Trail',
          track_name: 'Stone Trail',
        },
      },
    ];

    const fetchFn = vi.fn(async (url) => {
      if (url.includes('/metadata/release_group/') && url.includes('rg-good')) {
        return jsonResponse({
          'rg-good': {
            release_group: {
              name: 'These Killing Times',
              caa_release_mbid: 'rel-good',
              caa_id: 555,
            },
          },
          'rg-bad': {
            release_group: { name: 'Completely Wrong Album' },
          },
        });
      }
      if (url.includes('/ws/2/release/rel-50th')) {
        return jsonResponse({
          'release-group': { id: 'rg-50th', title: 'Fiftieth Anniversary Edition' },
        });
      }
      if (url.includes('/ws/2/release-group/?query=')) {
        return jsonResponse({
          'release-groups': [
            {
              id: 'rg-stone',
              score: 100,
              title: 'Stone Trail',
              'artist-credit': [
                { name: 'Dobrinka Tabakova' },
                { name: 'Off the Beaten Path Ensemble' },
              ],
            },
          ],
        });
      }
      if (url.includes('/metadata/release_group/') && url.includes('rg-50th')) {
        return jsonResponse({
          'rg-50th': {
            release_group: {
              name: 'Fiftieth Anniversary Edition',
              caa_release_mbid: 'rel-50th',
              caa_id: 4295,
            },
          },
        });
      }
      if (url.includes('coverartarchive.org/release-group/rg-stone')) {
        return jsonResponse({}, 404);
      }
      if (url.includes('itunes.apple.com/search')) {
        return jsonResponse({
          results: [
            {
              collectionName: 'Stone Trail',
              artistName: 'Off the Beaten Path Ensemble',
              artworkUrl100: 'https://is1-ssl.mzstatic.com/image/stone/100x100bb.jpg',
            },
          ],
        });
      }
      return jsonResponse({}, 404);
    });

    const first = await resolveAlbumMetadata({
      listens,
      nowMs,
      fetchFn,
      sleepFn: vi.fn(),
      cachePath,
    });

    const key50 = albumLookupKey('Sergei Prokofiev', 'Fiftieth Anniversary Edition');
    const keyStone = albumLookupKey('Dobrinka Tabakova', 'Stone Trail');
    expect(first.albumResolutions[key50]).toEqual({
      releaseGroupMbid: 'rg-50th',
      releaseMbid: 'rel-50th',
      image: 'https://coverartarchive.org/release/rel-50th/4295-250.jpg',
    });
    expect(first.albumResolutions[keyStone]).toEqual({
      releaseGroupMbid: 'rg-stone',
      releaseMbid: null,
      image: 'https://is1-ssl.mzstatic.com/image/stone/300x300bb.jpg',
    });

    // Second run uses cached resolutions and skips MusicBrainz / iTunes calls
    fetchFn.mockClear();
    const second = await resolveAlbumMetadata({
      listens,
      nowMs,
      fetchFn,
      sleepFn: vi.fn(),
      cachePath,
    });
    expect(second.albumResolutions[key50]).toEqual(first.albumResolutions[key50]);
    expect(second.albumResolutions[keyStone]).toEqual(first.albumResolutions[keyStone]);
    expect(fetchFn).toHaveBeenCalledTimes(1); // Only the initial LB release_group verification batch

    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('prefers a matching release group that has cover art and retries stale empty-image cache entries', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'album-resolver-retry-'));
    const cachePath = path.join(tmpDir, 'album-covers.json');
    const nowMs = Date.parse('2026-12-18T12:00:00Z');
    const nowSec = Math.floor(nowMs / 1000);
    const key = albumLookupKey('Ludwig van Beethoven', 'Complete Piano Concertos');

    // Seed a stale (>30 days) cache entry with a releaseGroupMbid but empty image
    await fs.writeFile(
      cachePath,
      JSON.stringify({
        [key]: {
          releaseGroupMbid: 'rg-no-art',
          releaseMbid: null,
          image: '',
          source: 'musicbrainz-search',
          checkedAt: '2026-11-01T00:00:00.000Z',
        },
      })
    );

    const listens = [
      {
        listened_at: nowSec - 60,
        track_metadata: {
          artist_name: 'Ludwig van Beethoven',
          release_name: 'Complete Piano Concertos',
          track_name: 'Piano Concerto No. 1',
        },
      },
    ];

    const fetchFn = vi.fn(async (url) => {
      if (url.includes('/ws/2/release-group/?query=')) {
        return jsonResponse({
          'release-groups': [
            {
              id: 'rg-no-art',
              score: 100,
              title: 'Complete Piano Concertos',
              'artist-credit': [{ name: 'Ludwig van Beethoven' }],
            },
            {
              id: 'rg-with-art',
              score: 100,
              title: 'Complete Piano Concertos',
              'artist-credit': [{ name: 'Ludwig van Beethoven' }, { name: 'Alfred Brendel' }],
            },
          ],
        });
      }
      if (url.includes('/metadata/release_group/')) {
        return jsonResponse({
          'rg-no-art': { release_group: { name: 'Complete Piano Concertos' } },
          'rg-with-art': {
            release_group: {
              name: 'Complete Piano Concertos',
              caa_release_mbid: 'rel-brendel',
              caa_id: 9876,
            },
          },
        });
      }
      return jsonResponse({}, 404);
    });

    const result = await resolveAlbumMetadata({
      listens,
      nowMs,
      fetchFn,
      sleepFn: vi.fn(),
      cachePath,
    });

    expect(result.albumResolutions[key]).toEqual({
      releaseGroupMbid: 'rg-with-art',
      releaseMbid: null,
      image: 'https://coverartarchive.org/release/rel-brendel/9876-250.jpg',
    });

    await fs.rm(tmpDir, { recursive: true, force: true });
  });
});
