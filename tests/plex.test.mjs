import { describe, it, expect } from 'vitest';
import data from '../src/data/cache/plex.json';

describe('Plex Final Output Validation', () => {
  it('checks that every item in allRatings is a flat rated object', () => {
    // Guards against: nested { allRatings: { allRatings: [] } } or malformed items anywhere in the archive.
    expect(Array.isArray(data.allRatings)).toBe(true);
    expect(data.allRatings.length).toBeGreaterThan(0);

    for (const item of data.allRatings) {
      expect(Array.isArray(item)).toBe(false);
      expect(typeof item.title).toBe('string');
      expect(item.title.length).toBeGreaterThan(0);
      expect(typeof item.rating).toBe('number');
    }
  });
});
