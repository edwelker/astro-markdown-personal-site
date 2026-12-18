import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { run as runCycling } from '../scripts/cycling-fetch.mjs';
import { run as runMusic } from '../scripts/music-fetch.mjs';
import { run as runFlickr } from '../scripts/flickr-fetch.mjs';
import { run as runGas, FILES as GAS_FILES } from '../scripts/gas-fetch.mjs';
import { run as runPlex } from '../scripts/plex-fetch.mjs';
import { runETL } from '../scripts/lib-etl.mjs';
import { runIfMain } from '../scripts/lib-utils.mjs';

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    default: {
      ...actual.default,
      writeFile: vi.fn().mockResolvedValue(undefined),
    },
    writeFile: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('../scripts/lib-etl.mjs', () => ({
  runETL: vi.fn(),
  mapConcurrent: vi.fn().mockResolvedValue([]),
  writeFile: vi.fn(),
}));

const RUNNER_CASES = [
  {
    script: 'cycling-fetch.mjs',
    run: runCycling,
    expectedName: 'Intervals (Cycling)',
    expectedOutFile: 'src/data/cycling.json',
    expectedUrlSubstr: 'intervals.icu',
  },
  {
    script: 'flickr-fetch.mjs',
    run: runFlickr,
    expectedName: 'Flickr',
    expectedOutFile: 'src/data/flickr-photos.json',
    expectedUrlSubstr: 'flickr.com',
  },
  {
    script: 'gas-fetch.mjs',
    run: runGas,
    expectedName: 'Gas Prices',
    expectedOutFile: 'src/data/gas.json',
    expectedUrlSubstr: 'find_cheap_local_gas',
  },
  {
    script: 'music-fetch.mjs',
    run: runMusic,
    expectedName: 'Music',
    expectedOutFile: 'src/data/music.json',
    expectedUrlSubstr: 'api.listenbrainz.org/1/user/edwelker/',
  },
  {
    script: 'plex-fetch.mjs',
    run: runPlex,
    expectedName: 'Plex',
    expectedOutFile: 'src/data/plex.json',
    expectedUrlSubstr: 'plex.tv/api/v2/user',
  },
];

describe('ETL Runners', () => {
  const originalArgv1 = process.argv[1];

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url) => ({
        ok: true,
        text: async () => 'Station,Price\nShell,3.50',
        json: async () =>
          String(url).includes('intervals.icu')
            ? []
            : {
                uuid: 'test-uuid',
                username: 'edwelker',
                data: { user: { ratingsV2: { pageInfo: { hasNextPage: false }, nodes: [] } } },
              },
      }))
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
    process.env.PLEX_TOKEN = 'plex-test-token';
    delete process.env.PLEX_SERVER_URL;
    delete process.env.PLEX_URL;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.argv[1] = originalArgv1;
  });

  it('covers every *-fetch.mjs script in scripts/', () => {
    // Guards against: adding a new ETL fetch script without wiring runner test coverage.
    const discovered = fs
      .readdirSync(path.join(process.cwd(), 'scripts'))
      .filter((f) => f.endsWith('-fetch.mjs'))
      .sort();
    expect(RUNNER_CASES.map((c) => c.script).sort()).toEqual(discovered);
  });

  it.each(RUNNER_CASES)(
    'runs $script through runETL and invokes its fetcher',
    async ({ run, expectedName, expectedOutFile, expectedUrlSubstr }) => {
      const result = await run();
      expect(result).toMatchObject({ name: expectedName, outFile: expectedOutFile, ok: true });
      expect(runETL).toHaveBeenCalledWith(
        expect.objectContaining({
          name: expectedName,
          outFile: expectedOutFile,
          fetcher: expect.any(Function),
          transform: expect.any(Function),
        })
      );
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining(expectedUrlSubstr),
        expect.anything()
      );
    }
  );

  it('includes every region from FILES in gas-fetch defaultData', async () => {
    await runGas();
    const config = runETL.mock.calls[0][0];
    for (const region of Object.keys(GAS_FILES)) {
      expect(config.defaultData).toHaveProperty(region);
      expect(Array.isArray(config.defaultData[region])).toBe(true);
    }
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
