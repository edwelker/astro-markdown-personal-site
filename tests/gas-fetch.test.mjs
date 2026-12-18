import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  fetchGasData,
  parseCSV,
  transformGasData,
  FILES,
  REPO_BASE,
} from '../scripts/gas-fetch.mjs';

// Mock global fetch
global.fetch = vi.fn();

describe('Gas Fetch Logic', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe('fetchGasData', () => {
    it('should fetch data for all regions', async () => {
      const mockText = 'Station,Address\nShell,123 Main St';
      global.fetch.mockResolvedValue({
        ok: true,
        text: async () => mockText,
      });

      const data = await fetchGasData();

      expect(global.fetch).toHaveBeenCalledTimes(Object.keys(FILES).length);

      // Verify correct URLs were called
      Object.values(FILES).forEach((filename) => {
        expect(global.fetch).toHaveBeenCalledWith(
          `${REPO_BASE}/${filename}`,
          expect.anything() // fetchOrThrow adds options object
        );
      });

      expect(data).toEqual(Object.fromEntries(Object.keys(FILES).map((k) => [k, mockText])));
    });

    it('keeps FILES regions in sync with GasRegionItem.astro and cache/gas.json', () => {
      // Guards against: adding a new region to gas-fetch.mjs without wiring its Astro route or cache data.
      const template = fs.readFileSync(
        path.resolve(process.cwd(), 'src/templates/GasRegionItem.astro'),
        'utf-8'
      );
      const cached = JSON.parse(
        fs.readFileSync(path.resolve(process.cwd(), 'src/data/cache/gas.json'), 'utf-8')
      );

      for (const region of Object.keys(FILES)) {
        expect(template, `GasRegionItem.astro should reference gasData.${region}`).toContain(
          `gasData.${region}`
        );
        expect(Array.isArray(cached[region]), `cache/gas.json should have array "${region}"`).toBe(
          true
        );
      }
      expect(typeof cached.lastUpdated).toBe('string');
    });

    it('should throw error on fetch failure', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: false,
        status: 404,
        statusText: 'Not Found',
      });

      await expect(fetchGasData()).rejects.toThrow('Request failed: 404 Not Found');
    });
  });

  describe('parseCSV', () => {
    it('should parse simple CSV', () => {
      const csv = 'Name,Age\nAlice,30\nBob,25';
      const result = parseCSV(csv);
      expect(result).toEqual([
        { Name: 'Alice', Age: '30' },
        { Name: 'Bob', Age: '25' },
      ]);
    });

    it('should handle quoted values with commas', () => {
      const csv = 'Name,Location\n"Smith, John","New York, NY"';
      const result = parseCSV(csv);
      expect(result).toEqual([{ Name: 'Smith, John', Location: 'New York, NY' }]);
    });

    it('should return empty array for empty input', () => {
      expect(parseCSV('')).toEqual([]);
      expect(parseCSV(null)).toEqual([]);
    });
  });

  describe('transformGasData', () => {
    it('should transform raw map of CSV strings to objects with a lastUpdated timestamp', () => {
      const rawData = {
        md: 'Station,Price\nShell,3.50',
        ny: 'Station,Price\nExxon,3.60',
      };
      const fixedNow = new Date('2026-12-12T19:30:00.000Z');

      const result = transformGasData(rawData, fixedNow);

      expect(result.md).toHaveLength(1);
      expect(result.md[0]).toEqual({ Station: 'Shell', Price: '3.50' });
      expect(result.ny).toHaveLength(1);
      expect(result.ny[0]).toEqual({ Station: 'Exxon', Price: '3.60' });
      expect(result.lastUpdated).toBe('2026-12-12T19:30:00.000Z');
    });

    it('should sort stations deterministically without losing any rows', () => {
      const csvA = [
        'City,Zip,Station,Address,Net',
        'Laurel,20723,Weis,9250 Washington Blvd,3.69',
        'Columbia,21045,Liberty,6425 Dobbin Center Way,3.49',
        'Laurel,20723,Shell,9100 Washington Blvd,3.64',
      ].join('\n');

      const csvB = [
        'City,Zip,Station,Address,Net',
        'Columbia,21045,Liberty,6425 Dobbin Center Way,3.49',
        'Laurel,20723,Shell,9100 Washington Blvd,3.64',
        'Laurel,20723,Weis,9250 Washington Blvd,3.69',
      ].join('\n');

      const resultA = transformGasData({ md: csvA });
      const resultB = transformGasData({ md: csvB });

      expect(resultA.md).toHaveLength(3);
      expect(resultA.md).toEqual(resultB.md);
      expect(resultA.md.map((s) => s.Station)).toEqual(['Shell', 'Weis', 'Liberty']);
    });
  });
});
