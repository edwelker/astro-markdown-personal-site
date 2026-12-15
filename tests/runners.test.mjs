import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { pathToFileURL } from 'node:url';
import { run as runCycling } from '../scripts/cycling-fetch.mjs';
import { run as runMusic } from '../scripts/music-fetch.mjs';
import { run as runFlickr } from '../scripts/flickr-fetch.mjs';
import { runETL } from '../scripts/lib-etl.mjs';
import { runIfMain } from '../scripts/lib-utils.mjs';

vi.mock('../scripts/lib-etl.mjs', () => ({
  runETL: vi.fn(),
  mapConcurrent: vi.fn(),
  writeFile: vi.fn(),
}));

describe('ETL Runners', () => {
  const originalArgv1 = process.argv[1];

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => [],
      })
    );
    runETL.mockImplementation(async (config) => {
      if (typeof config.fetcher === 'function') {
        await config.fetcher();
      }
      return { name: config.name, outFile: config.outFile, ok: true, source: 'fetch' };
    });
    process.env.INTERVALS_API_KEY = 'key';
    process.env.INTERVALS_ATHLETE_ID = 'id';
    process.env.LISTENBRAINZ_USERNAME = 'edwelker';
    delete process.env.LISTENBRAINZ_TOKEN;
    process.env.FLICKR_API_KEY = 'key';
    process.env.FLICKR_USER_ID = 'id';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.argv[1] = originalArgv1;
  });

  it('should run cycling ETL and execute its fetcher', async () => {
    await runCycling();
    expect(runETL).toHaveBeenCalledWith(expect.objectContaining({ name: 'Intervals (Cycling)' }));
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('intervals.icu'),
      expect.anything()
    );
  });

  it('should run music ETL and execute its fetcher', async () => {
    const result = await runMusic();
    expect(result).toMatchObject({ name: 'Music', ok: true });
    expect(runETL).toHaveBeenCalledWith(expect.objectContaining({ name: 'Music' }));
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('api.listenbrainz.org/1/user/edwelker/'),
      expect.anything()
    );
  });

  it('should run flickr ETL and execute its fetcher', async () => {
    await runFlickr();
    expect(runETL).toHaveBeenCalledWith(expect.objectContaining({ name: 'Flickr' }));
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('flickr.com'),
      expect.anything()
    );
  });

  it('runIfMain invokes callback only when argv[1] matches the module path', () => {
    const fn = vi.fn();
    const fakePath = '/tmp/example-runner.mjs';
    const fakeUrl = pathToFileURL(fakePath).href;

    process.argv[1] = '/tmp/other-runner.mjs';
    runIfMain(fakeUrl, fn);
    expect(fn).not.toHaveBeenCalled();

    process.argv[1] = fakePath;
    runIfMain(fakeUrl, fn);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
