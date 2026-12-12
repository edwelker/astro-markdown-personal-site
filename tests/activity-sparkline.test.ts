import { describe, it, expect } from 'vitest';
import {
  buildActivityFeed,
  formatDateKey,
  parseShortMonthDay,
  parseToDateKey,
  toDateKey,
} from '../src/lib/activity-sparkline';

describe('activity-sparkline', () => {
  it('formats date keys and parses ISO, Flickr, Date, and invalid inputs', () => {
    expect(toDateKey(new Date('2026-12-12T17:00:00Z'))).toBe('2026-12-12');
    expect(formatDateKey('2026-12-09')).toBe('Dec 9');
    expect(formatDateKey('not-a-date')).toBe('not-a-date');

    expect(parseToDateKey('2026-11-24')).toBe('2026-11-24');
    expect(parseToDateKey('2026-12-09 13:09:41')).toBe('2026-12-09');
    expect(parseToDateKey('2026-12-11T03:57:57.847Z')).toBe('2026-12-10');
    expect(parseToDateKey(new Date('2026-12-01T15:00:00Z'))).toBe('2026-12-01');
    expect(parseToDateKey(new Date('invalid'))).toBeNull();
    expect(parseToDateKey('not-a-date')).toBeNull();
    expect(parseToDateKey(null)).toBeNull();
  });

  it('resolves cycling short month-day labels including December to January wraparound', () => {
    expect(parseShortMonthDay('Dec 11', '2026-12-12')).toBe('2026-12-11');
    expect(parseShortMonthDay('Dec 29', '2027-01-05')).toBe('2026-12-29');
    expect(parseShortMonthDay('Jan 3', '2027-01-05')).toBe('2027-01-03');
    expect(parseShortMonthDay('Bad 99', '2026-12-12')).toBeNull();
    expect(parseShortMonthDay('', '2026-12-12')).toBeNull();
  });

  it('aggregates all 7 streams into a 30-day sparkline and groups same-day Flickr photos', () => {
    const feed = buildActivityFeed(
      {
        rides: [
          {
            id: 'r1',
            name: 'Howard County Road Cycling',
            date: 'Dec 11',
            distance: '11.6',
            elevation: '1,060',
            url: 'https://intervals.icu/activities/1',
          },
          {
            id: 'old-ride',
            name: 'Too Old Ride',
            date: 'Oct 1',
            distance: '20',
          },
        ],
        ratings: [
          {
            id: 'm1',
            title: "Mothers' Instinct",
            rating: 7,
            type: 'movie',
            href: 'https://www.themoviedb.org/movie/758679',
            date: '2026-12-11T18:00:00Z',
          },
          {
            id: 's1',
            title: 'PLUR1BUS',
            rating: 8,
            type: 'show',
            date: '2026-12-10T18:00:00Z',
          },
        ],
        photos: [
          { id: '101', title: 'Untitled', date: '2026-11-26 10:00:00' },
          { id: '102', title: 'Cranberry Relish', date: '2026-11-26 11:00:00' },
          { id: '103', title: 'Untitled', date: '2026-12-09 13:09:41' },
          { id: '104', title: 'Untitled', date: '2026-11-28 16:05:47' },
          { id: '105', title: 'Untitled', date: '2026-11-28 16:05:37' },
        ],
        musicHistory: [
          { date: '2026-11-25', hours: '4.5', topArtist: 'Emma Ruth Rundle' },
          { date: '2026-11-26', hours: '0', topArtist: 'Nobody' },
        ],
        blogPosts: [
          {
            id: 'bassi',
            title: 'Bikes: Bassi Rachel',
            date: new Date('2026-11-28T15:00:00Z'),
            href: '/blog/2026/11/28/bassi-rachel/',
          },
        ],
        recipes: [
          {
            id: 'cranberry',
            title: 'Cranberry Sauce',
            date: new Date('2026-11-26T15:00:00Z'),
            href: '/recipes/cranberry/',
            detail: 'Condiment',
          },
        ],
        highlights: [
          {
            title: 'New Highlight',
            date: '2026-12-05',
            url: 'https://github.com/edwelker',
            type: 'code',
          },
          {
            title: 'Old Highlight',
            date: '2025-12-20',
            url: 'https://github.com/edwelker',
          },
        ],
      },
      { referenceDate: new Date('2026-12-12T17:00:00Z'), windowDays: 30 }
    );

    expect(feed.days).toHaveLength(30);
    expect(feed.rangeLabel).toBe('Nov 13 - Dec 12');
    expect(feed.sourceCounts).toEqual({
      cycling: 1,
      media: 2,
      photos: 3,
      music: 1,
      blog: 1,
      recipes: 1,
      highlights: 1,
    });
    expect(feed.items).toHaveLength(10);
    expect(feed.activeDays).toBe(7);
    expect(feed.maxDayCount).toBe(2);

    // Same-day titled + untitled photo groups cleanly with lead titled photo
    const nov26Photo = feed.items.find((i) => i.id === 'photos-2026-11-26');
    expect(nov26Photo?.title).toBe('Cranberry Relish (+1 more)');
    expect(nov26Photo?.detail).toBe('2 photos');
    expect(nov26Photo?.href).toBe('https://www.flickr.com/photos/ed_welker/102');

    // Multiple untitled photos on one day roll up cleanly
    const nov28Photo = feed.items.find((i) => i.id === 'photos-2026-11-28');
    expect(nov28Photo?.title).toBe('2 photos uploaded to Flickr');

    // Single untitled photo gets clear singular copy
    const dec09Photo = feed.items.find((i) => i.id === 'photos-2026-12-09');
    expect(dec09Photo?.title).toBe('Photo uploaded to Flickr');
    expect(dec09Photo?.detail).toBe('1 photo');

    // Media item without external href falls back to /media/
    const show = feed.items.find((i) => i.id === 'media-s1');
    expect(show?.href).toBe('/media/');
    expect(show?.external).toBe(false);
    expect(show?.detail).toBe('8/10 · TV');

    // Dec 11 has both a ride and a movie rating, ordered deterministically (cycling before media)
    const dec11 = feed.days.find((d) => d.dateKey === '2026-12-11');
    expect(dec11?.total).toBe(2);
    expect(dec11?.items.map((i) => i.source)).toEqual(['cycling', 'media']);
  });

  it('handles empty sources cleanly', () => {
    const feed = buildActivityFeed({}, { referenceDate: new Date('2026-12-12T17:00:00Z') });
    expect(feed.items).toEqual([]);
    expect(feed.activeDays).toBe(0);
    expect(feed.maxDayCount).toBe(1);
    expect(feed.days).toHaveLength(30);
  });
});
