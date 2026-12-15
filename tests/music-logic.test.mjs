import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  buildAlbumUrl,
  buildArtistUrl,
  buildCoverArtUrl,
  buildTrackUrl,
  getListenMinutes,
  isExcludedArtist,
  transformMusicData,
} from '../scripts/music-logic.mjs';

function makeListen({
  ts,
  artist,
  album = '',
  track = '',
  durationMs,
  durationSec,
  artistMbid,
  releaseGroupMbid,
  recordingMbid,
  caaReleaseMbid,
  caaId,
} = {}) {
  const additional_info = {};
  if (durationMs !== undefined) additional_info.duration_ms = durationMs;
  if (durationSec !== undefined) additional_info.duration = durationSec;

  const mbid_mapping = {};
  if (artistMbid) mbid_mapping.artist_mbids = [artistMbid];
  if (releaseGroupMbid) mbid_mapping.release_group_mbid = releaseGroupMbid;
  if (recordingMbid) mbid_mapping.recording_mbid = recordingMbid;
  if (caaReleaseMbid) mbid_mapping.caa_release_mbid = caaReleaseMbid;
  if (caaId) mbid_mapping.caa_id = caaId;

  return {
    listened_at: ts,
    track_metadata: {
      artist_name: artist,
      release_name: album,
      track_name: track,
      additional_info,
      mbid_mapping,
    },
  };
}

describe('Music Logic (ListenBrainz)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('URL and duration helpers', () => {
    it('builds Cover Art Archive URLs or empty string when incomplete', () => {
      expect(buildCoverArtUrl('rel-1', 999)).toBe(
        'https://coverartarchive.org/release/rel-1/999-250.jpg'
      );
      expect(buildCoverArtUrl('rel-1', null)).toBe('');
      expect(buildCoverArtUrl('', 999)).toBe('');
    });

    it('builds MBID URLs with ListenBrainz search fallbacks', () => {
      expect(buildArtistUrl('Phish', 'mbid-1')).toBe('https://listenbrainz.org/artist/mbid-1/');
      expect(buildArtistUrl('Phish & Co')).toBe(
        'https://listenbrainz.org/search/?search_term=Phish%20%26%20Co&search_type=artist'
      );

      expect(buildAlbumUrl('Rift', 'Phish', 'rg-1')).toBe('https://listenbrainz.org/album/rg-1/');
      expect(buildAlbumUrl('Rift', 'Phish')).toBe(
        'https://listenbrainz.org/search/?search_term=Phish%20Rift&search_type=album'
      );

      expect(buildTrackUrl('Maze', 'Phish', 'rec-1')).toBe(
        'https://musicbrainz.org/recording/rec-1'
      );
      expect(buildTrackUrl('Maze', 'Phish')).toBe(
        'https://listenbrainz.org/search/?search_term=Phish%20Maze&search_type=track'
      );
    });

    it('extracts listen minutes from duration_ms, duration, or falls back to 3.5m', () => {
      expect(getListenMinutes(makeListen({ ts: 1, artist: 'A', durationMs: 240_000 }))).toBe(4);
      expect(getListenMinutes(makeListen({ ts: 1, artist: 'A', durationSec: 180 }))).toBe(3);
      // Over 60 min sanity cap falls back to 3.5m
      expect(getListenMinutes(makeListen({ ts: 1, artist: 'A', durationMs: 7_200_000 }))).toBe(3.5);
      expect(getListenMinutes(makeListen({ ts: 1, artist: 'A', durationSec: 4000 }))).toBe(3.5);
      expect(getListenMinutes(makeListen({ ts: 1, artist: 'A' }))).toBe(3.5);
      expect(getListenMinutes({})).toBe(3.5);
    });
  });

  describe('transformMusicData', () => {
    it('handles empty or missing input gracefully', () => {
      const result = transformMusicData({}, new Date('2026-10-13T18:00:00Z'));
      expect(result.user.scrobbles).toBe(0);
      expect(result.history).toHaveLength(7);
      expect(result.week).toEqual({ artists: [], albums: [], tracks: [] });
      expect(result.month).toEqual({ artists: [], albums: [], tracks: [] });
      expect(result.year).toEqual({ artists: [], albums: [], tracks: [] });
      expect(result.allTime).toEqual({ artists: [], albums: [], tracks: [] });
    });

    it('maps listenCount and allTime stats including null 204 sections', () => {
      const result = transformMusicData(
        {
          listenCount: { payload: { count: 280136 } },
          listens: [],
          allTimeArtists: {
            payload: {
              artists: [
                { artist_name: 'Phish', artist_mbid: 'art-1', listen_count: 1400 },
                { artist_name: 'Goose', artist_mbids: ['art-2'], listen_count: 500 },
                { artist_name: 'Unknown Band', listen_count: 10 },
              ],
            },
          },
          allTimeAlbums: {
            payload: {
              release_groups: [
                {
                  release_group_name: 'Rift',
                  artist_name: 'Phish',
                  release_group_mbid: 'rg-rift',
                  listen_count: 320,
                  caa_release_mbid: 'rel-rift',
                  caa_id: 12345,
                },
              ],
            },
          },
          allTimeTracks: null,
        },
        new Date('2026-10-13T18:00:00Z')
      );

      expect(result.user.scrobbles).toBe(280136);
      expect(result.allTime.artists[0]).toEqual({
        name: 'Phish',
        url: 'https://listenbrainz.org/artist/art-1/',
        artist: undefined,
        plays: '1400',
        image: '',
      });
      expect(result.allTime.artists[1].url).toBe('https://listenbrainz.org/artist/art-2/');
      expect(result.allTime.artists[2].url).toContain('search_term=Unknown%20Band');
      expect(result.allTime.albums[0]).toEqual({
        name: 'Rift',
        url: 'https://listenbrainz.org/album/rg-rift/',
        artist: 'Phish',
        plays: '320',
        image: 'https://coverartarchive.org/release/rel-rift/12345-250.jpg',
      });
      expect(result.allTime.tracks).toEqual([]);
    });

    it('aggregates rolling 7d, 90d, and 365d windows with case-insensitive dedup and cover art fallback', () => {
      const now = new Date('2026-10-13T18:00:00Z');
      const nowSec = Math.floor(now.getTime() / 1000);
      const day = 24 * 60 * 60;

      const listens = [
        // Within 7 days (2 plays of Rift, second carries MBIDs, cover art falls back to allTimeAlbums)
        makeListen({ ts: nowSec - 2 * day, artist: 'Phish', album: 'Rift', track: 'Maze' }),
        makeListen({
          ts: nowSec - 3 * day,
          artist: 'phish',
          album: 'rift',
          track: 'maze',
          artistMbid: 'art-phish',
          releaseGroupMbid: 'rg-rift',
          recordingMbid: 'rec-maze',
        }),
        // Within 90 days (30 days ago) with inline cover art
        makeListen({
          ts: nowSec - 30 * day,
          artist: 'Khruangbin',
          album: 'Mordechai',
          track: 'Time',
          caaReleaseMbid: 'rel-mord',
          caaId: 777,
        }),
        // Within 365 days (200 days ago)
        makeListen({
          ts: nowSec - 200 * day,
          artist: 'Ween',
          album: 'Quebec',
          track: 'Tried and True',
        }),
        // Older than 365 days (ignored in year window)
        makeListen({
          ts: nowSec - 400 * day,
          artist: 'Old Band',
          album: 'Old Album',
          track: 'Old Track',
        }),
        // Invalid listens (missing timestamp or artist) should be skipped
        { listened_at: 0, track_metadata: { artist_name: 'Bad Ts' } },
        { listened_at: nowSec - 10, track_metadata: { artist_name: '   ' } },
      ];

      const result = transformMusicData(
        {
          listenCount: { payload: { count: 500 } },
          listens,
          allTimeAlbums: {
            payload: {
              release_groups: [
                {
                  release_group_name: 'Rift',
                  artist_name: 'Phish',
                  release_group_mbid: 'rg-rift',
                  listen_count: 50,
                  caa_release_mbid: 'rel-rift',
                  caa_id: 12345,
                },
              ],
            },
          },
          allTimeTracks: {
            payload: {
              recordings: [
                {
                  track_name: 'Maze',
                  artist_name: 'Phish',
                  recording_mbid: 'rec-maze',
                  listen_count: 42,
                },
              ],
            },
          },
        },
        now
      );

      // 7-day window: only Phish
      expect(result.week.artists).toEqual([
        {
          name: 'Phish',
          url: 'https://listenbrainz.org/artist/art-phish/',
          artist: undefined,
          plays: '2',
          image: '',
        },
      ]);
      expect(result.week.albums[0]).toEqual({
        name: 'Rift',
        url: 'https://listenbrainz.org/album/rg-rift/',
        artist: 'Phish',
        plays: '2',
        image: 'https://coverartarchive.org/release/rel-rift/12345-250.jpg',
      });
      expect(result.week.tracks[0]).toEqual({
        name: 'Maze',
        url: 'https://musicbrainz.org/recording/rec-maze',
        artist: 'Phish',
        plays: '2',
        image: '',
      });

      // 90-day window: Phish (2) + Khruangbin (1)
      expect(result.month.artists.map((a) => a.name)).toEqual(['Phish', 'Khruangbin']);
      expect(result.month.albums.find((a) => a.name === 'Mordechai')?.image).toBe(
        'https://coverartarchive.org/release/rel-mord/777-250.jpg'
      );

      // 365-day window: includes Ween, excludes Old Band
      expect(result.year.artists.map((a) => a.name)).toEqual(['Phish', 'Khruangbin', 'Ween']);
      expect(result.allTime.tracks[0].plays).toBe('42');
    });

    it('builds 7-day history with EDT attribution, actual track durations, comparison week, and URLs', () => {
      // 2026-10-14T02:00:00Z is 2026-10-13 22:00 EDT (Tue)
      const now = new Date('2026-10-14T02:00:00Z');
      // 21:00 EDT on Oct 13 is 01:00 UTC on Oct 14
      const lateEveningTs = Math.floor(new Date('2026-10-14T01:00:00Z').getTime() / 1000);
      // 7 days earlier (Oct 6)
      const lastWeekTs = Math.floor(new Date('2026-10-06T16:00:00Z').getTime() / 1000);

      const listens = [
        makeListen({
          ts: lateEveningTs,
          artist: 'Evening Band',
          album: 'Night Drive',
          durationMs: 360_000, // 6 min
          artistMbid: 'art-evening',
          releaseGroupMbid: 'rg-night',
        }),
        makeListen({
          ts: lateEveningTs - 600,
          artist: 'Evening Band',
          album: 'Night Drive',
          durationMs: 360_000, // 6 min -> total 12 min = 0.2h
        }),
        makeListen({
          ts: lastWeekTs,
          artist: 'Last Week Band',
          durationMs: 600_000, // 10 min -> 0.2h
        }),
      ];

      const result = transformMusicData({ listens }, now);
      expect(result.history).toHaveLength(7);

      const today = result.history[6];
      expect(today).toEqual({
        dayName: 'Tue',
        date: '2026-10-13',
        hours: '0.2',
        lastHours: '0.2',
        topArtist: 'Evening Band',
        topArtistUrl: 'https://listenbrainz.org/artist/art-evening/',
        topAlbum: 'Night Drive',
        topAlbumArtist: 'Evening Band',
        topAlbumUrl: 'https://listenbrainz.org/album/rg-night/',
      });
    });

    it('shifts history window back one day when today has zero listens', () => {
      const now = new Date('2026-10-13T18:00:00Z'); // Tue
      const yesterdayTs = Math.floor(new Date('2026-10-12T18:00:00Z').getTime() / 1000); // Mon

      const result = transformMusicData(
        {
          listens: [
            makeListen({ ts: yesterdayTs, artist: 'Artist B', album: '' }),
            makeListen({ ts: yesterdayTs - 120, artist: 'Artist B', album: 'Real Album' }),
          ],
        },
        now
      );

      expect(result.history).toHaveLength(7);
      const last = result.history[6];
      expect(last.date).toBe('2026-10-12');
      expect(last.dayName).toBe('Mon');
      expect(last.topArtist).toBe('Artist B');
      expect(last.topArtistUrl).toContain('search_term=Artist%20B');
      expect(last.topAlbum).toBe('Real Album');
      expect(last.topAlbumArtist).toBe('Artist B');
      expect(last.topAlbumUrl).toContain('search_term=Artist%20B%20Real%20Album');
    });

    it('filters excluded artists from history, rolling windows, and allTime stats', () => {
      expect(isExcludedArtist('Taylor Swift')).toBe(true);
      expect(isExcludedArtist('taylor swift feat. Post Malone')).toBe(true);
      expect(isExcludedArtist('Nine Inch Nails')).toBe(false);
      expect(isExcludedArtist('')).toBe(false);

      const now = new Date('2026-10-13T18:00:00Z');
      const nowSec = Math.floor(now.getTime() / 1000);

      const result = transformMusicData(
        {
          listenCount: { payload: { count: 100 } },
          listens: [
            makeListen({
              ts: nowSec - 60,
              artist: 'Taylor Swift',
              album: 'The Tortured Poets Department',
              track: 'Fortnight',
            }),
            makeListen({
              ts: nowSec - 120,
              artist: 'Taylor Swift feat. Post Malone',
              album: 'The Tortured Poets Department',
              track: 'Fortnight',
            }),
            makeListen({
              ts: nowSec - 180,
              artist: 'Nine Inch Nails',
              album: 'The Fragile',
              track: 'Somewhat Damaged',
            }),
          ],
          allTimeArtists: {
            payload: {
              artists: [
                { artist_name: 'Taylor Swift', listen_count: 500 },
                { artist_name: 'Nine Inch Nails', listen_count: 1000 },
              ],
            },
          },
          allTimeAlbums: {
            payload: {
              release_groups: [
                { release_group_name: 'Midnights', artist_name: 'Taylor Swift', listen_count: 200 },
                {
                  release_group_name: 'The Fragile',
                  artist_name: 'Nine Inch Nails',
                  listen_count: 500,
                },
              ],
            },
          },
          allTimeTracks: {
            payload: {
              recordings: [
                { track_name: 'Anti-Hero', artist_name: 'Taylor Swift', listen_count: 100 },
                {
                  track_name: 'Somewhat Damaged',
                  artist_name: 'Nine Inch Nails',
                  listen_count: 250,
                },
              ],
            },
          },
        },
        now
      );

      expect(result.history[6].topArtist).toBe('Nine Inch Nails');
      expect(result.week.artists.map((a) => a.name)).toEqual(['Nine Inch Nails']);
      expect(result.month.albums.map((a) => a.artist)).toEqual(['Nine Inch Nails']);
      expect(result.year.tracks.map((t) => t.artist)).toEqual(['Nine Inch Nails']);
      expect(result.allTime.artists.map((a) => a.name)).toEqual(['Nine Inch Nails']);
      expect(result.allTime.albums.map((a) => a.artist)).toEqual(['Nine Inch Nails']);
      expect(result.allTime.tracks.map((t) => t.artist)).toEqual(['Nine Inch Nails']);
    });

    it('overrides mis-mapped Cinderella / "Classical" Symphony to the Andre Previn release group and cover', () => {
      const now = new Date('2026-10-13T18:00:00Z');
      const nowSec = Math.floor(now.getTime() / 1000);

      const result = transformMusicData(
        {
          listens: [
            makeListen({
              ts: nowSec - 60,
              artist: 'Sergei Prokofiev',
              album: 'Cinderella / "Classical" Symphony',
              track: 'Cinderella, Op. 87: Introduction',
              releaseGroupMbid: '2f6c9cef-ad42-40fa-9520-7e96339a0815',
              caaReleaseMbid: '9654a26d-1315-45ff-8a46-739b6ec5f4cb',
              caaId: '28675837605',
            }),
          ],
          allTimeAlbums: {
            payload: {
              release_groups: [
                {
                  release_group_name: 'Cinderella / "Classical" Symphony',
                  artist_name: 'Sergei Prokofiev',
                  release_group_mbid: '2f6c9cef-ad42-40fa-9520-7e96339a0815',
                  caa_release_mbid: '9654a26d-1315-45ff-8a46-739b6ec5f4cb',
                  caa_id: '28675837605',
                  listen_count: 72,
                },
              ],
            },
          },
        },
        now
      );

      const expectedUrl = 'https://listenbrainz.org/album/f612ef7c-8ee7-4db1-b653-f546efe891d2/';
      const expectedImage =
        'https://coverartarchive.org/release/50950b7b-db98-4a4f-9a96-1240cc159016/39876093854-250.jpg';

      expect(result.week.albums[0].url).toBe(expectedUrl);
      expect(result.week.albums[0].image).toBe(expectedImage);
      expect(result.history[6].topAlbumUrl).toBe(expectedUrl);
      expect(result.allTime.albums[0].url).toBe(expectedUrl);
      expect(result.allTime.albums[0].image).toBe(expectedImage);
    });
  });
});
