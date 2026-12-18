import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { transformMusicData } from '../scripts/music-logic.mjs';
import { transformStravaData } from '../scripts/cycling-logic.mjs';
import { transformFlickrData } from '../scripts/flickr-logic.mjs';
import { transformPlexData } from '../scripts/plex-logic.mjs';
import { FILES as GAS_FILES } from '../scripts/gas-fetch.mjs';

const STRAVA_ACTIVITY_URL_RE = /^https:\/\/www\.strava\.com\/activities\/\d+$/;

const readJsonIfExists = (filePath) => {
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
};

function assertValidDataset(filename, data) {
  switch (filename) {
    case 'cycling.json':
      expect(data).toHaveProperty('year');
      expect(Array.isArray(data.chart)).toBe(true);
      expect(data.recent.length).toBeGreaterThan(0);
      for (const ride of data.recent) {
        expect(ride.url).toMatch(STRAVA_ACTIVITY_URL_RE);
      }
      break;
    case 'flickr-photos.json':
      expect(Array.isArray(data)).toBe(true);
      expect(data.length).toBeGreaterThan(0);
      for (const photo of data) {
        expect(typeof photo.isPortrait).toBe('boolean');
        expect(photo.src).toMatch(/^https:\/\//);
      }
      break;
    case 'music.json':
      expect(data.user.scrobbles).toBeGreaterThan(0);
      expect(data).toHaveProperty('week');
      break;
    case 'plex.json':
      expect(Array.isArray(data.allRatings)).toBe(true);
      expect(data.allRatings.length).toBeGreaterThan(0);
      for (const item of data.allRatings) {
        expect(item).toHaveProperty('title');
        expect(item).toHaveProperty('imdbId');
      }
      break;
    case 'gas.json':
      expect(typeof data.lastUpdated).toBe('string');
      for (const region of Object.keys(GAS_FILES)) {
        expect(Array.isArray(data[region]), `gas.json missing region array ${region}`).toBe(true);
      }
      break;
    default:
      expect(data).toBeDefined();
  }
}

describe('Data Transformation Logic', () => {
  describe('Transformation Unit Tests', () => {
    it('Cycling: converts metric to imperial correctly', () => {
      vi.useFakeTimers().setSystemTime(new Date('2025-12-23'));
      const mock = [
        {
          sport_type: 'Ride',
          start_date: '2025-12-01',
          distance: 16093.4,
          total_elevation_gain: 304.8,
          visibility: 'public',
        },
      ];
      const res = transformStravaData(mock);
      expect(res.year.distance).toBe('10.0');
      expect(res.year.elevation).toBe('1,000');
      vi.useRealTimers();
    });

    it('Cycling: falls back to previous month if current month has 0 distance', () => {
      // Set date to Jan 1st, 2026
      vi.useFakeTimers().setSystemTime(new Date('2026-01-01T12:00:00Z'));

      const mock = [
        // Ride in Dec 2025
        {
          sport_type: 'Ride',
          start_date: '2025-12-15T12:00:00Z',
          distance: 16093.4,
          total_elevation_gain: 100,
          visibility: 'public',
        },
      ];

      const res = transformStravaData(mock);

      // Year stats (2026) should be 0
      expect(res.year.distance).toBe('0.0');

      // Month stats should show December (fallback)
      expect(res.month.name).toBe('December');
      expect(res.month.distance).toBe('10.0'); // 10 miles from Dec ride

      vi.useRealTimers();
    });

    it('Flickr: validates aspect ratio calculation', () => {
      const mock = { photos: { photo: [{ width_m: '1000', height_m: '500', id: '1' }] } };
      const res = transformFlickrData(mock);
      expect(res[0].aspect).toBe(2);
      expect(res[0].isLandscape).toBe(true);
    });

    it('Music: parses listen counts from ListenBrainz payload', () => {
      const res = transformMusicData({ listenCount: { payload: { count: 500 } } });
      expect(res.user.scrobbles).toBe(500);
    });

    it('Plex: unifies schema for movies and shows', () => {
      const mock = [{ ratingKey: '1', title: 'A', Guid: [{ id: 'tmdb://123' }], userRating: 10 }];
      const res = transformPlexData(mock);
      expect(res[0].type).toBe('movie');
      expect(res[0].href).toContain('themoviedb.org/movie/123');
    });
  });

  describe('Fetched & Cached Data Schema Validation', () => {
    const cacheDir = path.resolve('./src/data/cache');
    const liveDir = path.resolve('./src/data');
    const etlJsonFiles = [
      'cycling.json',
      'flickr-photos.json',
      'gas.json',
      'music.json',
      'plex.json',
    ];

    it.each(etlJsonFiles)('validates every item in git-tracked src/data/cache/%s', (filename) => {
      // Guards against: broken ETL cache snapshots or skipping validation when live src/data/ is absent.
      const cached = readJsonIfExists(path.join(cacheDir, filename));
      expect(cached, `Missing required cache file src/data/cache/${filename}`).not.toBeNull();
      assertValidDataset(filename, cached);
    });

    it('validates every JSON file present in src/data/cache/ is parseable JSON', () => {
      const files = fs.readdirSync(cacheDir).filter((f) => f.endsWith('.json'));
      expect(files.length).toBeGreaterThan(0);
      for (const file of files) {
        expect(() => JSON.parse(fs.readFileSync(path.join(cacheDir, file), 'utf8'))).not.toThrow();
      }
    });

    it.each(etlJsonFiles)('validates live src/data/%s when present', (filename) => {
      const live = readJsonIfExists(path.join(liveDir, filename));
      if (live) {
        assertValidDataset(filename, live);
      }
    });
  });
});
