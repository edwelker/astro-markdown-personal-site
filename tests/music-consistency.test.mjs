import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

describe('Music Data Consistency', () => {
  it('should have matching periods in music logic and UI components', () => {
    const logicScript = fs.readFileSync('scripts/music-logic.mjs', 'utf-8');
    expect(logicScript).toContain(
      'week: aggregateWindow(parsedListens, nowSec - 7 * SECONDS_PER_DAY'
    );
    expect(logicScript).toContain(
      'month: aggregateWindow(parsedListens, nowSec - 90 * SECONDS_PER_DAY'
    );
    expect(logicScript).toContain(
      'year: aggregateWindow(parsedListens, nowSec - 365 * SECONDS_PER_DAY'
    );
    expect(logicScript).toContain('allTime: mapAllTime(');

    const musicStats = fs.readFileSync('src/components/MusicStats.astro', 'utf-8');
    expect(musicStats).toContain('Last 7 Days');
    expect(musicStats).toContain('Last 3 Months');

    const musicPage = fs.readFileSync('src/pages/music.astro', 'utf-8');
    for (const heading of ['Last 7 Days', 'Last 3 Months', 'Last 12 Months', 'All Time']) {
      expect(musicPage).toContain(heading);
    }
  });
});
