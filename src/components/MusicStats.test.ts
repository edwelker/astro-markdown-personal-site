import { describe, it, expect } from 'vitest';
import { truncateString } from '../lib/utils';
import { fallbackDayName, formatSignedHours, summarizeWeekHistory } from '../lib/music-stats';

describe('MusicStats Utilities', () => {
  describe('truncateString', () => {
    it('returns empty string for empty input', () => {
      expect(truncateString('', 10)).toBe('');
    });

    it('returns original string if length is within limit', () => {
      expect(truncateString('short', 10)).toBe('short');
      expect(truncateString('exact', 5)).toBe('exact');
    });

    it('truncates string and adds ellipsis if length exceeds limit', () => {
      expect(truncateString('longer string', 6)).toBe('longer...');
    });

    it('truncates long strings correctly', () => {
      const longString = 'a'.repeat(200);
      const truncated = truncateString(longString, 150);
      expect(truncated.length).toBe(153);
      expect(truncated.endsWith('...')).toBe(true);
    });
  });

  describe('formatSignedHours', () => {
    it('formats positive, negative, and zero deltas without -0.0h', () => {
      // Guards against: 0.0h or -0.04h rendering as negative/red delta in the widget
      expect(formatSignedHours(1.24)).toEqual({ text: '+1.2h', sign: 'positive' });
      expect(formatSignedHours(-1.8)).toEqual({ text: '-1.8h', sign: 'negative' });
      expect(formatSignedHours(0)).toEqual({ text: '0.0h', sign: 'neutral' });
      expect(formatSignedHours(-0.04)).toEqual({ text: '0.0h', sign: 'neutral' });
    });
  });

  describe('summarizeWeekHistory', () => {
    it('computes totals, trend, bar widths, and preserves ETL dayName', () => {
      const result = summarizeWeekHistory([
        {
          dayName: 'Tue',
          date: '2026-11-24',
          hours: '2.5',
          lastHours: '4.0',
          topArtist: 'Anna Clyne',
        },
        {
          dayName: 'Wed',
          date: '2026-11-25',
          hours: '4.5',
          lastHours: '3.0',
          topArtist: 'Emma Ruth Rundle',
        },
      ]);

      expect(result.totalThisWeek).toBe('7.0');
      expect(result.totalLastWeek).toBe('7.0');
      expect(result.trend).toEqual({ text: '0.0h', sign: 'neutral' });
      expect(result.rows[1].widthPct).toBe(100);
      expect(result.rows[0].dayName).toBe('Tue');
    });

    it('falls back to UTC weekday name and handles missing/invalid numeric hours', () => {
      expect(fallbackDayName('')).toBe('');
      expect(fallbackDayName('2026-11-24')).toBe('Tue');

      const result = summarizeWeekHistory([
        { date: '2026-11-24', hours: 'bad', lastHours: '', topArtist: null },
      ]);

      expect(result.totalThisWeek).toBe('0.0');
      expect(result.totalLastWeek).toBe('0.0');
      expect(result.rows[0].dayName).toBe('Tue');
      expect(result.rows[0].widthPct).toBe(0);
    });
  });
});
