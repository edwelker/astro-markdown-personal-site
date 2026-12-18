import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  INDEXNOW_BATCH_SIZE,
  INDEXNOW_ENDPOINT,
  buildIndexNowPayload,
  loadIndexNowKey,
  parseSitemapUrls,
  resolveChangedUrls,
  submitIndexNow,
} from '../scripts/indexnow-logic.mjs';
import { getGitChangedFiles, parseArgs, run } from '../scripts/indexnow-submit.mjs';

const SAMPLE_SITEMAP_URLS = [
  'https://eddiewelker.com/',
  'https://eddiewelker.com/about/',
  'https://eddiewelker.com/blog/',
  'https://eddiewelker.com/blog/2026/03/01/my-post/',
  'https://eddiewelker.com/blog/2026/04/10/nested-post/',
  'https://eddiewelker.com/recipes/',
  'https://eddiewelker.com/recipes/lasagna/',
  'https://eddiewelker.com/gas/',
  'https://eddiewelker.com/gas/baltimore/',
  'https://eddiewelker.com/media/',
  'https://eddiewelker.com/media/2020s/',
  'https://eddiewelker.com/sports/',
  'https://eddiewelker.com/music/',
  'https://eddiewelker.com/highlights/',
];

const tempDirs = [];

function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'indexnow-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  process.exitCode = undefined;
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe('loadIndexNowKey', () => {
  it('loads the real verification key file from public/', () => {
    const key = loadIndexNowKey(path.resolve('public'));
    expect(key).toMatch(/^[a-f0-9]{64}$/);
  });

  it('throws when no key file exists in the directory', () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'robots.txt'), 'User-agent: *\n');
    expect(() => loadIndexNowKey(dir)).toThrow(/Expected exactly 1 IndexNow key file.*found 0/);
  });

  it('throws when multiple key files exist in the directory', () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'aaaaaaaa.txt'), 'aaaaaaaa');
    fs.writeFileSync(path.join(dir, 'bbbbbbbb.txt'), 'bbbbbbbb');
    expect(() => loadIndexNowKey(dir)).toThrow(/Expected exactly 1 IndexNow key file.*found 2/);
  });

  it('throws when the key file content does not match its filename', () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'deadbeef1234.txt'), 'wrong-content\n');
    expect(() => loadIndexNowKey(dir)).toThrow(/content does not match filename/);
  });
});

describe('parseSitemapUrls', () => {
  it('extracts canonical URLs preserving trailing slashes and deduplicating', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <url><loc>https://eddiewelker.com/</loc></url>
        <url><loc> https://eddiewelker.com/about/ </loc></url>
        <url><loc>https://eddiewelker.com/about/</loc></url>
        <url><loc>   </loc></url>
        <url><loc>https://eddiewelker.com/blog/2026/03/01/my-post/</loc></url>
      </urlset>`;

    expect(parseSitemapUrls(xml)).toEqual([
      'https://eddiewelker.com/',
      'https://eddiewelker.com/about/',
      'https://eddiewelker.com/blog/2026/03/01/my-post/',
    ]);
  });
});

describe('resolveChangedUrls', () => {
  it('returns empty list when changed files or sitemap URLs are empty', () => {
    expect(resolveChangedUrls([], SAMPLE_SITEMAP_URLS)).toEqual([]);
    expect(resolveChangedUrls(['src/pages/about.astro'], [])).toEqual([]);
  });

  it('maps a flat published blog post to the post, /blog/, and /', () => {
    expect(resolveChangedUrls(['src/content/blog/my-post.md'], SAMPLE_SITEMAP_URLS)).toEqual([
      'https://eddiewelker.com/',
      'https://eddiewelker.com/blog/',
      'https://eddiewelker.com/blog/2026/03/01/my-post/',
    ]);
  });

  it('maps a nested blog post and its co-located assets to the post, /blog/, and /', () => {
    expect(
      resolveChangedUrls(['src/content/blog/nested-post/photo.jpg'], SAMPLE_SITEMAP_URLS)
    ).toEqual([
      'https://eddiewelker.com/',
      'https://eddiewelker.com/blog/',
      'https://eddiewelker.com/blog/2026/04/10/nested-post/',
    ]);
  });

  it('ignores draft blog posts and non-markdown flat files in src/content/blog/', () => {
    expect(
      resolveChangedUrls(
        ['src/content/blog/unpublished-draft.md', 'src/content/blog/notes.txt'],
        SAMPLE_SITEMAP_URLS
      )
    ).toEqual([]);
  });

  it('maps a published recipe to the recipe, /recipes/, and / while ignoring drafts', () => {
    expect(resolveChangedUrls(['src/content/recipes/lasagna.md'], SAMPLE_SITEMAP_URLS)).toEqual([
      'https://eddiewelker.com/',
      'https://eddiewelker.com/recipes/',
      'https://eddiewelker.com/recipes/lasagna/',
    ]);
    expect(
      resolveChangedUrls(['src/content/recipes/secret-draft.md'], SAMPLE_SITEMAP_URLS)
    ).toEqual([]);
  });

  it('maps direct static pages and skips private routes not in the sitemap', () => {
    expect(
      resolveChangedUrls(
        [
          'src/pages/about.astro',
          'src/pages/blog/index.astro',
          'src/pages/index.astro',
          'src/pages/dash.astro',
          'src/pages/drafts.astro',
        ],
        SAMPLE_SITEMAP_URLS
      )
    ).toEqual([
      'https://eddiewelker.com/',
      'https://eddiewelker.com/about/',
      'https://eddiewelker.com/blog/',
    ]);
  });

  it('maps section templates, components, and data caches to their affected routes', () => {
    expect(resolveChangedUrls(['src/templates/BlogPostItem.astro'], SAMPLE_SITEMAP_URLS)).toEqual([
      'https://eddiewelker.com/',
      'https://eddiewelker.com/blog/',
      'https://eddiewelker.com/blog/2026/03/01/my-post/',
      'https://eddiewelker.com/blog/2026/04/10/nested-post/',
    ]);

    expect(resolveChangedUrls(['src/templates/RecipeItem.astro'], SAMPLE_SITEMAP_URLS)).toEqual([
      'https://eddiewelker.com/',
      'https://eddiewelker.com/recipes/',
      'https://eddiewelker.com/recipes/lasagna/',
    ]);

    expect(resolveChangedUrls(['src/data/cache/gas.json'], SAMPLE_SITEMAP_URLS)).toEqual([
      'https://eddiewelker.com/gas/',
      'https://eddiewelker.com/gas/baltimore/',
    ]);

    expect(resolveChangedUrls(['src/data/cache/plex.json'], SAMPLE_SITEMAP_URLS)).toEqual([
      'https://eddiewelker.com/',
      'https://eddiewelker.com/media/',
      'https://eddiewelker.com/media/2020s/',
    ]);

    expect(
      resolveChangedUrls(['src/components/sports/SportsNewsArticle.astro'], SAMPLE_SITEMAP_URLS)
    ).toEqual(['https://eddiewelker.com/sports/']);

    expect(resolveChangedUrls(['src/data/cache/music.json'], SAMPLE_SITEMAP_URLS)).toEqual([
      'https://eddiewelker.com/',
      'https://eddiewelker.com/music/',
    ]);

    expect(resolveChangedUrls(['src/data/highlights.ts'], SAMPLE_SITEMAP_URLS)).toEqual([
      'https://eddiewelker.com/',
      'https://eddiewelker.com/highlights/',
    ]);

    expect(
      resolveChangedUrls(['src/components/BlogFeaturedImage.astro'], SAMPLE_SITEMAP_URLS)
    ).toEqual([
      'https://eddiewelker.com/',
      'https://eddiewelker.com/blog/',
      'https://eddiewelker.com/blog/2026/03/01/my-post/',
      'https://eddiewelker.com/blog/2026/04/10/nested-post/',
    ]);

    expect(resolveChangedUrls(['src/data/cache/cycling.json'], SAMPLE_SITEMAP_URLS)).toEqual([
      'https://eddiewelker.com/',
    ]);
  });

  it('returns all sitemap URLs when a global layout, style, or shared chrome file changes', () => {
    expect(resolveChangedUrls(['src/layouts/Layout.astro'], SAMPLE_SITEMAP_URLS)).toEqual(
      SAMPLE_SITEMAP_URLS
    );
    expect(resolveChangedUrls(['src/styles/base.css'], SAMPLE_SITEMAP_URLS)).toEqual(
      SAMPLE_SITEMAP_URLS
    );
    expect(resolveChangedUrls(['src/components/Head.astro'], SAMPLE_SITEMAP_URLS)).toEqual(
      SAMPLE_SITEMAP_URLS
    );
  });

  it('returns empty list for tests, scripts, ops, docs, and workflow changes', () => {
    expect(
      resolveChangedUrls(
        [
          'tests/indexnow.test.mjs',
          'scripts/indexnow-submit.mjs',
          'ops/ideas/ideas.mjs',
          'todos.md',
          '.github/workflows/ci.yml',
        ],
        SAMPLE_SITEMAP_URLS
      )
    ).toEqual([]);
  });
});

describe('buildIndexNowPayload', () => {
  it('builds a valid payload preserving trailing slashes', () => {
    const payload = buildIndexNowPayload({
      siteUrl: 'https://eddiewelker.com',
      key: 'abc12345',
      urls: ['https://eddiewelker.com/', 'https://eddiewelker.com/about/'],
    });

    expect(payload).toEqual({
      host: 'eddiewelker.com',
      key: 'abc12345',
      keyLocation: 'https://eddiewelker.com/abc12345.txt',
      urlList: ['https://eddiewelker.com/', 'https://eddiewelker.com/about/'],
    });
  });

  it('throws on missing key or mismatched host', () => {
    expect(() =>
      buildIndexNowPayload({
        siteUrl: 'https://eddiewelker.com',
        key: '',
        urls: ['https://eddiewelker.com/'],
      })
    ).toThrow(/Missing IndexNow key/);

    expect(() =>
      buildIndexNowPayload({
        siteUrl: 'https://eddiewelker.com',
        key: 'abc12345',
        urls: ['https://example.com/about/'],
      })
    ).toThrow(/URL host mismatch/);
  });
});

describe('submitIndexNow', () => {
  it('skips cleanly when given no URLs', async () => {
    const fetchImpl = vi.fn();
    const res = await submitIndexNow({
      siteUrl: 'https://eddiewelker.com',
      key: 'abc12345',
      urls: [],
      fetchImpl,
    });
    expect(res).toEqual({ ok: true, skipped: true, submittedCount: 0, batches: [] });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('splits submissions into batches and sends canonical JSON payloads', async () => {
    expect(INDEXNOW_ENDPOINT).toBe('https://api.indexnow.org/indexnow');
    expect(INDEXNOW_BATCH_SIZE).toBe(10_000);

    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    const res = await submitIndexNow({
      siteUrl: 'https://eddiewelker.com',
      key: 'abc12345',
      urls: [
        'https://eddiewelker.com/',
        'https://eddiewelker.com/about/',
        'https://eddiewelker.com/blog/',
      ],
      batchSize: 2,
      fetchImpl,
    });

    expect(res.ok).toBe(true);
    expect(res.submittedCount).toBe(3);
    expect(res.batches).toEqual([
      { batch: 1, count: 2, status: 200, ok: true },
      { batch: 2, count: 1, status: 200, ok: true },
    ]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const firstBody = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(firstBody.urlList).toEqual([
      'https://eddiewelker.com/',
      'https://eddiewelker.com/about/',
    ]);
  });

  it('retries on 429 and 5xx with exponential backoff, and stops immediately on 403', async () => {
    const sleepImpl = vi.fn().mockResolvedValue(undefined);
    const logger = { warn: vi.fn() };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 429 })
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true, status: 202 });

    const okRes = await submitIndexNow({
      siteUrl: 'https://eddiewelker.com',
      key: 'abc12345',
      urls: ['https://eddiewelker.com/about/'],
      retryAttempts: 3,
      retryBaseDelayMs: 10,
      fetchImpl,
      sleepImpl,
      logger,
    });

    expect(okRes.ok).toBe(true);
    expect(okRes.batches[0].status).toBe(202);
    expect(sleepImpl).toHaveBeenNthCalledWith(1, 10);
    expect(sleepImpl).toHaveBeenNthCalledWith(2, 20);

    const forbiddenFetch = vi.fn().mockResolvedValue({ ok: false, status: 403 });
    const failRes = await submitIndexNow({
      siteUrl: 'https://eddiewelker.com',
      key: 'abc12345',
      urls: ['https://eddiewelker.com/about/'],
      retryAttempts: 3,
      fetchImpl: forbiddenFetch,
      sleepImpl,
      logger,
    });

    expect(failRes.ok).toBe(false);
    expect(failRes.submittedCount).toBe(0);
    expect(forbiddenFetch).toHaveBeenCalledTimes(1);
  });

  it('retries on network errors and reports failure when attempts are exhausted', async () => {
    const sleepImpl = vi.fn().mockResolvedValue(undefined);
    const logger = { warn: vi.fn() };
    const fetchImpl = vi.fn().mockRejectedValue(new Error('ECONNRESET'));

    const res = await submitIndexNow({
      siteUrl: 'https://eddiewelker.com',
      key: 'abc12345',
      urls: ['https://eddiewelker.com/about/'],
      retryAttempts: 2,
      retryBaseDelayMs: 5,
      fetchImpl,
      sleepImpl,
      logger,
    });

    expect(res.ok).toBe(false);
    expect(res.batches[0]).toMatchObject({ ok: false, status: 0, error: 'ECONNRESET' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(sleepImpl).toHaveBeenCalledTimes(1);
  });
});

describe('indexnow-submit CLI helpers', () => {
  it('parses CLI flags and defaults', () => {
    const defaults = parseArgs([]);
    expect(defaults.all).toBe(false);
    expect(defaults.dryRun).toBe(false);
    expect(defaults.strict).toBe(false);
    expect(defaults.from).toBe('');
    expect(defaults.to).toBe('HEAD');

    const parsed = parseArgs([
      '--all',
      '--dry-run',
      '--strict',
      '--from',
      'abc123',
      '--to',
      'def456',
      '--sitemap',
      'custom/sitemap.xml',
    ]);
    expect(parsed).toEqual({
      all: true,
      dryRun: true,
      strict: true,
      from: 'abc123',
      to: 'def456',
      sitemap: path.resolve('custom/sitemap.xml'),
    });
  });

  it('invokes git diff with base SHA or fallback to <toSha>~1 on empty/zero SHA', () => {
    const execMock = vi.fn().mockReturnValue('src/pages/about.astro\n\nREADME.md\n');
    expect(getGitChangedFiles('1111111', '2222222', execMock)).toEqual([
      'src/pages/about.astro',
      'README.md',
    ]);
    expect(execMock).toHaveBeenCalledWith('git', ['diff', '--name-only', '1111111', '2222222'], {
      encoding: 'utf-8',
    });

    getGitChangedFiles('0000000000000000000000000000000000000000', 'HEAD', execMock);
    expect(execMock).toHaveBeenLastCalledWith('git', ['diff', '--name-only', 'HEAD~1', 'HEAD'], {
      encoding: 'utf-8',
    });
  });

  it('runs dry-run, no-op, success, missing-sitemap, and strict failure paths', async () => {
    const dir = makeTempDir();
    const publicDir = path.join(dir, 'public');
    fs.mkdirSync(publicDir);
    fs.writeFileSync(path.join(publicDir, 'abcdef01.txt'), 'abcdef01\n');

    const sitemapPath = path.join(dir, 'sitemap-0.xml');
    fs.writeFileSync(
      sitemapPath,
      `<urlset>
        <url><loc>https://eddiewelker.com/</loc></url>
        <url><loc>https://eddiewelker.com/about/</loc></url>
      </urlset>`
    );

    const logger = { log: vi.fn(), warn: vi.fn() };

    await expect(
      run(['--sitemap', path.join(dir, 'missing.xml')], { publicDir, logger })
    ).rejects.toThrow(/Sitemap not found/);

    const noopRes = await run(['--sitemap', sitemapPath], {
      publicDir,
      logger,
      getChangedFiles: () => ['tests/foo.test.ts'],
    });
    expect(noopRes.skipped).toBe(true);

    const drySubmit = vi.fn();
    const dryRes = await run(['--sitemap', sitemapPath, '--all', '--dry-run'], {
      publicDir,
      logger,
      submit: drySubmit,
    });
    expect(dryRes.skipped).toBe(true);
    expect(drySubmit).not.toHaveBeenCalled();

    const okSubmit = vi.fn().mockResolvedValue({
      ok: true,
      skipped: false,
      submittedCount: 1,
      batches: [{ batch: 1, count: 1, status: 200, ok: true }],
    });
    const okRes = await run(['--sitemap', sitemapPath], {
      publicDir,
      logger,
      getChangedFiles: () => ['src/pages/about.astro'],
      submit: okSubmit,
    });
    expect(okRes.ok).toBe(true);
    expect(okSubmit).toHaveBeenCalledWith({
      siteUrl: 'https://eddiewelker.com',
      key: 'abcdef01',
      urls: ['https://eddiewelker.com/about/'],
    });

    const failSubmit = vi.fn().mockResolvedValue({
      ok: false,
      skipped: false,
      submittedCount: 0,
      batches: [{ batch: 1, count: 1, status: 500, ok: false, error: 'boom' }],
    });
    await run(['--sitemap', sitemapPath, '--all', '--strict'], {
      publicDir,
      logger,
      submit: failSubmit,
    });
    expect(process.exitCode).toBe(1);
  });
});
