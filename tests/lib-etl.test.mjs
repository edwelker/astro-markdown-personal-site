import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  mapConcurrent,
  writeFile,
  hasDataChanged,
  classifyETLError,
  runETL,
} from '../scripts/lib-etl.mjs';
import { sanitizeUrl, fetchOrThrow } from '../scripts/lib-utils.mjs';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';

vi.mock('node:fs/promises');
vi.mock('node:fs', () => ({
  existsSync: vi.fn(),
}));

describe('lib-etl', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe('mapConcurrent', () => {
    it('should process items concurrently', async () => {
      const items = [1, 2, 3, 4, 5];
      const fn = vi.fn(async (x) => x * 2);
      const results = await mapConcurrent(items, 2, fn);
      expect(results).toEqual([2, 4, 6, 8, 10]);
      expect(fn).toHaveBeenCalledTimes(5);
    });
  });

  describe('writeFile', () => {
    it('should create directory and write file', async () => {
      await writeFile('path/to/file.json', { foo: 'bar' });
      expect(fs.mkdir).toHaveBeenCalledWith(expect.stringContaining('path/to'), {
        recursive: true,
      });
      expect(fs.writeFile).toHaveBeenCalledWith(
        expect.stringContaining('file.json'),
        JSON.stringify({ foo: 'bar' }, null, 2)
      );
    });
  });

  describe('runETL', () => {
    it('should run successfully', async () => {
      const fetcher = vi.fn().mockResolvedValue({ raw: 'data' });
      const transform = vi.fn().mockReturnValue({ clean: 'data' });
      const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      const result = await runETL({
        name: 'Test',
        fetcher,
        transform,
        outFile: 'out.json',
      });

      expect(result).toEqual({
        name: 'Test',
        outFile: 'out.json',
        ok: true,
        source: 'fetch',
        changed: true,
        error: null,
      });

      expect(fetcher).toHaveBeenCalled();
      expect(transform).toHaveBeenCalledWith({ raw: 'data' });
      expect(fs.writeFile).toHaveBeenCalledWith(
        expect.stringContaining('out.json'),
        JSON.stringify({ clean: 'data' }, null, 2)
      );
      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining('✅ Test: Wrote data to out.json')
      );
    });

    it('should handle errors and write default data', async () => {
      const authErr = new Error('Request failed: 401 Unauthorized');
      authErr.status = 401;
      const fetcher = vi.fn().mockRejectedValue(authErr);
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      // Mock existsSync to return false so it falls back to default data
      vi.mocked(existsSync).mockReturnValue(false);

      const result = await runETL({
        name: 'Test',
        fetcher,
        transform: vi.fn(),
        outFile: 'out.json',
        defaultData: { default: 'data' },
      });

      expect(result).toEqual({
        name: 'Test',
        outFile: 'out.json',
        ok: false,
        source: 'default',
        changed: false,
        error: {
          kind: 'auth',
          status: 401,
          message: 'Request failed: 401 Unauthorized',
        },
      });

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('❌ Test: Fetch failed')
      );
      expect(fs.writeFile).toHaveBeenCalledWith(
        expect.stringContaining('out.json'),
        JSON.stringify({ default: 'data' }, null, 2)
      );
    });

    it('should fall back to cached data when fetch fails and cache exists', async () => {
      const cached = { items: ['saved'], lastUpdated: '2026-11-20T00:00:00.000Z' };
      const fetcher = vi.fn().mockRejectedValue(new Error('Upstream 503'));
      vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.spyOn(console, 'log').mockImplementation(() => {});

      vi.mocked(existsSync).mockReturnValue(true);
      vi.mocked(fs.readFile).mockResolvedValue(JSON.stringify(cached));

      await runETL({
        name: 'Cycling',
        fetcher,
        transform: vi.fn(),
        outFile: 'src/data/cycling.json',
        defaultData: { items: [] },
      });

      expect(fs.readFile).toHaveBeenCalledWith(
        expect.stringContaining('src/data/cache/cycling.json'),
        'utf-8'
      );
      expect(fs.writeFile).toHaveBeenCalledTimes(1);
      expect(fs.writeFile).toHaveBeenCalledWith(
        expect.stringContaining('src/data/cycling.json'),
        JSON.stringify(cached, null, 2)
      );
    });

    it('should fall back to default data when fetch fails and cache is corrupt JSON', async () => {
      const fetcher = vi.fn().mockRejectedValue(new Error('Upstream 503'));
      vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.spyOn(console, 'log').mockImplementation(() => {});

      vi.mocked(existsSync).mockReturnValue(true);
      vi.mocked(fs.readFile).mockResolvedValue('{not valid json');

      await runETL({
        name: 'Cycling',
        fetcher,
        transform: vi.fn(),
        outFile: 'src/data/cycling.json',
        defaultData: { items: ['fallback'] },
      });

      expect(fs.writeFile).toHaveBeenCalledTimes(1);
      expect(fs.writeFile).toHaveBeenCalledWith(
        expect.stringContaining('src/data/cycling.json'),
        JSON.stringify({ items: ['fallback'] }, null, 2)
      );
    });

    it('should skip updating cache when only lastUpdated changed', async () => {
      const cached = { items: [1, 2], lastUpdated: '2026-11-21T00:00:00.000Z' };
      const fresh = { items: [1, 2], lastUpdated: '2026-11-22T00:00:00.000Z' };
      const fetcher = vi.fn().mockResolvedValue(fresh);
      const transform = vi.fn().mockReturnValue(fresh);
      vi.spyOn(console, 'log').mockImplementation(() => {});

      vi.mocked(existsSync).mockReturnValue(true);
      vi.mocked(fs.readFile).mockResolvedValue(JSON.stringify(cached));

      await runETL({
        name: 'Plex',
        fetcher,
        transform,
        outFile: 'src/data/plex.json',
      });

      // Only outFile should be written, NOT cacheFile
      expect(fs.writeFile).toHaveBeenCalledTimes(1);
      expect(fs.writeFile).toHaveBeenCalledWith(
        expect.stringContaining('src/data/plex.json'),
        JSON.stringify(cached, null, 2)
      );
    });

    it('should update cache when meaningful data changed', async () => {
      const cached = { items: [1, 2], lastUpdated: '2026-11-21T00:00:00.000Z' };
      const fresh = { items: [1, 2, 3], lastUpdated: '2026-11-22T00:00:00.000Z' };
      const fetcher = vi.fn().mockResolvedValue(fresh);
      const transform = vi.fn().mockReturnValue(fresh);
      vi.spyOn(console, 'log').mockImplementation(() => {});

      vi.mocked(existsSync).mockReturnValue(true);
      vi.mocked(fs.readFile).mockResolvedValue(JSON.stringify(cached));

      await runETL({
        name: 'Plex',
        fetcher,
        transform,
        outFile: 'src/data/plex.json',
      });

      expect(fs.writeFile).toHaveBeenCalledTimes(2);
      expect(fs.writeFile).toHaveBeenCalledWith(
        expect.stringContaining('src/data/cache/plex.json'),
        JSON.stringify(fresh, null, 2)
      );
      expect(fs.writeFile).toHaveBeenCalledWith(
        expect.stringContaining('src/data/plex.json'),
        JSON.stringify(fresh, null, 2)
      );
    });

    it('should overwrite cache when existing cache is corrupt JSON', async () => {
      const fresh = { items: [1] };
      const fetcher = vi.fn().mockResolvedValue(fresh);
      const transform = vi.fn().mockReturnValue(fresh);
      vi.spyOn(console, 'log').mockImplementation(() => {});

      vi.mocked(existsSync).mockReturnValue(true);
      vi.mocked(fs.readFile).mockResolvedValue('{invalid json');

      await runETL({
        name: 'Plex',
        fetcher,
        transform,
        outFile: 'src/data/plex.json',
      });

      expect(fs.writeFile).toHaveBeenCalledTimes(2);
    });
  });

  describe('hasDataChanged', () => {
    it('ignores top-level lastUpdated differences by default', () => {
      expect(
        hasDataChanged({ a: 1, lastUpdated: '2026-01-01' }, { a: 1, lastUpdated: '2026-01-02' })
      ).toBe(false);
    });

    it('detects meaningful changes in objects and arrays', () => {
      expect(hasDataChanged({ a: 1 }, { a: 2 })).toBe(true);
      expect(hasDataChanged([1, 2], [1, 2])).toBe(false);
      expect(hasDataChanged([1, 2], [2, 1])).toBe(true);
    });
  });

  describe('classifyETLError', () => {
    it('classifies auth errors by code, flag, status, or message', () => {
      expect(classifyETLError({ code: 'MISSING_CREDENTIALS', message: 'missing' })).toBe('auth');
      expect(classifyETLError({ isAuthError: true, message: 'bad key' })).toBe('auth');
      expect(classifyETLError({ status: 401, message: 'err' })).toBe('auth');
      expect(classifyETLError({ status: 403, message: 'err' })).toBe('auth');
      expect(classifyETLError(new Error('Invalid API key'))).toBe('auth');
    });

    it('classifies rate limit and upstream errors', () => {
      expect(classifyETLError({ status: 429, message: 'slow down' })).toBe('rate-limit');
      expect(classifyETLError(new Error('Too many requests'))).toBe('rate-limit');
      expect(classifyETLError({ status: 503, message: 'Service Unavailable' })).toBe('upstream');
      expect(classifyETLError('timeout')).toBe('upstream');
    });
  });

  describe('lib-utils sanitizeUrl and fetchOrThrow', () => {
    it('redacts sensitive query parameters on valid and malformed URLs', () => {
      expect(
        sanitizeUrl(
          'https://api.flickr.com/services/rest/?method=search&api_key=supersecret&token=tok123&format=json'
        )
      ).toBe(
        'https://api.flickr.com/services/rest/?method=search&api_key=REDACTED&token=REDACTED&format=json'
      );
      expect(sanitizeUrl('not a url ?api_key=abc&X-Plex-Token=xyz&ok=1')).toBe(
        'not a url ?api_key=REDACTED&X-Plex-Token=REDACTED&ok=1'
      );
    });

    it('fetchOrThrow attaches status and redacts secrets in error message', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValueOnce({
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
        })
      );

      let caught;
      try {
        await fetchOrThrow('https://api.themoviedb.org/3/movie/1?api_key=secret-tmdb-key');
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(Error);
      expect(caught.status).toBe(401);
      expect(caught.statusText).toBe('Unauthorized');
      expect(caught.message).not.toContain('secret-tmdb-key');
      expect(caught.message).toContain('api_key=REDACTED');
      vi.unstubAllGlobals();
    });
  });
});
