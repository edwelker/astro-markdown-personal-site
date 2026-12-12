import { describe, it, expect } from 'vitest';
import {
  buildGasMetaDescription,
  getCheapestStation,
  resolveGasUpdatedTimestamp,
} from '../src/lib/gas-summary';

describe('gas-summary', () => {
  describe('getCheapestStation', () => {
    it('returns the cheapest valid station formatted with city', () => {
      const result = getCheapestStation([
        { Station: 'Royal Farms', City: 'Jessup', Net: '3.13' },
        { Station: 'Exxon', City: 'Columbia', Net: '3.25' },
      ]);

      expect(result).toEqual({
        price: '$3.13',
        station: 'Royal Farms',
        city: 'Jessup',
        locationLabel: 'Royal Farms in Jessup',
      });
    });

    it('uses the first city segment when a slash is present', () => {
      const result = getCheapestStation([
        { Station: 'Exxon', City: 'Scaggsville / Laurel', Net: '3.42' },
      ]);

      expect(result?.city).toBe('Scaggsville');
      expect(result?.locationLabel).toBe('Exxon in Scaggsville');
    });

    it('omits city from locationLabel when city is missing', () => {
      const result = getCheapestStation([{ Station: '76', City: '', Net: 3.39 }]);

      expect(result).toEqual({
        price: '$3.39',
        station: '76',
        city: '',
        locationLabel: '76',
      });
    });

    it('skips rows with missing station or invalid net price', () => {
      const result = getCheapestStation([
        { Station: '', City: 'Jessup', Net: '2.99' },
        { Station: 'Shell', City: 'Columbia', Net: 'N/A' },
        { Station: 'Sunoco', City: 'Chicopee', Net: '3.06' },
      ]);

      expect(result?.station).toBe('Sunoco');
      expect(result?.price).toBe('$3.06');
    });

    it('returns null when no valid stations exist', () => {
      expect(getCheapestStation([])).toBeNull();
      expect(getCheapestStation([{ Station: null, City: null, Net: '' }])).toBeNull();
    });
  });

  describe('buildGasMetaDescription', () => {
    it('leads with the cheapest price and station when available', () => {
      const description = buildGasMetaDescription('Columbia, Maryland', {
        price: '$3.13',
        station: 'Royal Farms',
        city: 'Jessup',
        locationLabel: 'Royal Farms in Jessup',
      });

      expect(description).toBe(
        'Cheapest right now: $3.13 at Royal Farms in Jessup. Current gas prices in Columbia, Maryland, sorted by net price after station discounts.'
      );
    });

    it('falls back to generic copy when cheapest is null', () => {
      const description = buildGasMetaDescription('Columbia, Maryland', null);

      expect(description).toBe(
        'Current gas prices in Columbia, Maryland, sorted by net price after station discounts with live driving times. Updated multiple times a day.'
      );
    });
  });

  describe('resolveGasUpdatedTimestamp', () => {
    it('formats a valid ISO timestamp in Eastern Time', () => {
      const result = resolveGasUpdatedTimestamp(
        '2026-12-12T19:30:00.000Z',
        new Date('2026-01-01T00:00:00.000Z')
      );

      expect(result.iso).toBe('2026-12-12T19:30:00.000Z');
      expect(result.label).toContain('Dec 12');
      expect(result.label).toContain('2:30 PM');
      expect(result.label).toContain('EST');
    });

    it('falls back to fallbackDate when rawLastUpdated is missing or invalid', () => {
      const fallback = new Date('2026-07-04T16:15:00.000Z');

      const fromMissing = resolveGasUpdatedTimestamp(undefined, fallback);
      const fromInvalid = resolveGasUpdatedTimestamp('not-a-date', fallback);

      expect(fromMissing.iso).toBe('2026-07-04T16:15:00.000Z');
      expect(fromMissing.label).toContain('Jul 4');
      expect(fromMissing.label).toContain('12:15 PM');
      expect(fromMissing.label).toContain('EDT');
      expect(fromInvalid).toEqual(fromMissing);
    });
  });
});
