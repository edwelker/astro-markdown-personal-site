import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import {
  parseArgs,
  matchesArtist,
  requestJson,
  scanMatchingListens,
  scanExportListens,
  summarizeMatches,
  formatReport,
  deleteListens,
} from '../ops/music/delete-listens.mjs';

function mockResponse(status, body, headers = {}) {
  const map = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: { get: (name) => map.get(name.toLowerCase()) ?? null },
    json: async () => body,
  };
}

describe('ops/music/delete-listens', () => {
  it('parses CLI flags with dry-run default', () => {
    const opts = parseArgs([
      '--artist',
      'Taylor Swift',
      '--artist',
      'Olivia Rodrigo',
      '--exact',
      '--since',
      '2024-01-01',
      '--until',
      '2024-12-31',
      '--out',
      '/tmp/out.json',
    ]);

    expect(opts.artists).toEqual(['Taylor Swift', 'Olivia Rodrigo']);
    expect(opts.exact).toBe(true);
    expect(opts.execute).toBe(false);
    expect(opts.sinceTs).toBe(Date.parse('2024-01-01T00:00:00Z') / 1000);
    expect(opts.untilTs).toBe(Date.parse('2024-12-31T23:59:59Z') / 1000);
    expect(opts.outFile).toBe('/tmp/out.json');
  });

  it('rejects unknown options and malformed dates', () => {
    expect(() => parseArgs(['--bogus'])).toThrow(/Unknown option/);
    expect(() => parseArgs(['--since', '01/01/2024'])).toThrow(/Expected YYYY-MM-DD/);
    expect(() => parseArgs(['--artist'])).toThrow(/Missing value/);
  });

  it('matches artists by substring by default and supports exact mode', () => {
    expect(matchesArtist('Taylor Swift', ['taylor swift'])).toBe(true);
    expect(matchesArtist('Taylor Swift feat. Bon Iver', ['taylor swift'])).toBe(true);
    expect(matchesArtist('Taylor Swift feat. Bon Iver', ['taylor swift'], { exact: true })).toBe(
      false
    );
    expect(matchesArtist('Taylor Swift', ['taylor swift'], { exact: true })).toBe(true);
    expect(matchesArtist('Soundgarden', ['taylor swift'])).toBe(false);
    expect(matchesArtist('', ['taylor swift'])).toBe(false);
  });

  it('retries on 429 and pauses when rate limit remaining hits 1', async () => {
    const sleepFn = vi.fn().mockResolvedValue();
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(mockResponse(429, {}, { 'x-ratelimit-reset-in': '2' }))
      .mockResolvedValueOnce(
        mockResponse(
          200,
          { ok: true },
          { 'x-ratelimit-remaining': '1', 'x-ratelimit-reset-in': '3' }
        )
      );

    const data = await requestJson('https://api.listenbrainz.org/1/test', {
      token: 'secret-token',
      fetchFn,
      sleepFn,
    });

    expect(data).toEqual({ ok: true });
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(sleepFn).toHaveBeenNthCalledWith(1, 2500);
    expect(sleepFn).toHaveBeenNthCalledWith(2, 3200);
  });

  it('scans paginated listens, filters by artist and date window, and deduplicates', async () => {
    const page1 = Array.from({ length: 1000 }, (_, i) => ({
      listened_at: 2000000000 - i,
      recording_msid: `msid-${i}`,
      track_metadata: {
        artist_name: i === 0 ? 'Taylor Swift' : 'Soundgarden',
        track_name: i === 0 ? 'Anti-Hero' : 'Fell on Black Days',
        release_name: i === 0 ? 'Midnights' : 'Superunknown',
      },
    }));
    const page2 = [
      {
        listened_at: 2000000000,
        recording_msid: 'msid-0',
        track_metadata: { artist_name: 'Taylor Swift', track_name: 'Anti-Hero' },
      },
      {
        listened_at: 1999998000,
        recording_msid: 'msid-old',
        track_metadata: {
          artist_name: 'The National feat. Taylor Swift',
          track_name: 'The Alcott',
        },
      },
      {
        listened_at: 1999990000,
        recording_msid: 'msid-too-old',
        track_metadata: { artist_name: 'Taylor Swift', track_name: 'Love Story' },
      },
    ];

    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(mockResponse(200, { payload: { listens: page1 } }))
      .mockResolvedValueOnce(mockResponse(200, { payload: { listens: page2 } }));

    const result = await scanMatchingListens({
      username: 'edwelker',
      artists: ['Taylor Swift'],
      sinceTs: 1999995000,
      token: 'tok',
      fetchFn,
      sleepFn: vi.fn(),
    });

    expect(result.pages).toBe(2);
    expect(result.scanned).toBe(1003);
    expect(result.matches).toHaveLength(2);
    expect(result.matches.map((m) => m.recording_msid)).toEqual(['msid-0', 'msid-old']);
    expect(fetchFn.mock.calls[1][0]).toContain('max_ts=1999999001');
  });

  it('summarizes and formats a readable dry-run report', () => {
    const matches = [
      {
        listened_at: 1700000000,
        recording_msid: 'm1',
        artist_name: 'Taylor Swift',
        track_name: 'Cruel Summer',
        release_name: 'Lover',
      },
      {
        listened_at: 1735700000,
        recording_msid: null,
        artist_name: 'Taylor Swift feat. Bon Iver',
        track_name: 'exile',
        release_name: 'folklore',
      },
    ];

    const summary = summarizeMatches(matches);
    expect(summary.total).toBe(2);
    expect(summary.missingMsid).toBe(1);
    expect(summary.byYear).toEqual([
      ['2023', 1],
      ['2025', 1],
    ]);

    const report = formatReport(summary, {
      scanned: 100,
      pages: 1,
      earliestScanned: 1700000000,
      latestScanned: 1735700000,
    });
    expect(report).toContain('Matched 2 listens.');
    expect(report).toContain('missing recording_msid');
    expect(report).toContain('Taylor Swift feat. Bon Iver');
  });

  it('posts listened_at and recording_msid to /1/delete-listen and skips missing msids', async () => {
    const fetchFn = vi.fn().mockResolvedValue(mockResponse(200, { status: 'ok' }));
    const result = await deleteListens(
      [
        { listened_at: 1700000000, recording_msid: 'abc-123' },
        { listened_at: 1700000001, recording_msid: null },
      ],
      { token: 'my-token', fetchFn, sleepFn: vi.fn() }
    );

    expect(result).toEqual({ deleted: 1, skipped: 1 });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('https://api.listenbrainz.org/1/delete-listen');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Token my-token');
    expect(JSON.parse(init.body)).toEqual({
      listened_at: 1700000000,
      recording_msid: 'abc-123',
    });
  });

  it('requires a token before calling deleteListens', async () => {
    await expect(
      deleteListens([{ listened_at: 1700000000, recording_msid: 'abc-123' }], { token: '' })
    ).rejects.toThrow(/LISTENBRAINZ_TOKEN is required/);
  });

  it('throws a clear anti-bot hint when ListenBrainz returns HTML instead of JSON', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(mockResponse(200, {}, { 'content-type': 'text/html; charset=utf-8' }));

    await expect(
      requestJson('https://api.listenbrainz.org/1/user/edwelker/listens', {
        token: 'tok',
        fetchFn,
        sleepFn: vi.fn(),
      })
    ).rejects.toThrow(/--from-export/);
  });

  it('scans a ListenBrainz JSONL export directory locally with date and artist filters', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lb-export-'));
    try {
      const subDir = path.join(tmpDir, 'listens', '2025');
      await fs.mkdir(subDir, { recursive: true });
      const lines = [
        JSON.stringify({
          listened_at: 1740000000,
          recording_msid: 'msid-1',
          track_metadata: { artist_name: 'Taylor Swift', track_name: 'Anti-Hero' },
        }),
        JSON.stringify({
          listened_at: 1740000000,
          recording_msid: 'msid-1',
          track_metadata: { artist_name: 'Taylor Swift', track_name: 'Anti-Hero' },
        }),
        JSON.stringify({
          listened_at: 1740000100,
          recording_msid: 'msid-2',
          track_metadata: { artist_name: 'Soundgarden', track_name: 'Spoonman' },
        }),
        JSON.stringify({
          listened_at: 1700000000,
          recording_msid: 'msid-old',
          track_metadata: { artist_name: 'Taylor Swift', track_name: 'Love Story' },
        }),
      ];
      await fs.writeFile(path.join(subDir, '02.jsonl'), lines.join('\n') + '\n', 'utf8');

      const result = await scanExportListens({
        exportPath: tmpDir,
        artists: ['Taylor Swift'],
        sinceTs: 1735689600,
      });

      expect(result.scanned).toBe(4);
      expect(result.matches).toHaveLength(1);
      expect(result.matches[0].recording_msid).toBe('msid-1');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
