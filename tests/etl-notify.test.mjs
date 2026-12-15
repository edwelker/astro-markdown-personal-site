import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  formatDiscordAlert,
  parseCliArgs,
  postDiscordAlert,
  runNotify,
  selectAlerts,
  updateFailureState,
} from '../scripts/etl-notify.mjs';

describe('ETL failure state and Discord alerting', () => {
  describe('updateFailureState', () => {
    it('increments streak on failures, preserves firstFailedAt, and clears recovered ETLs', () => {
      const prev = {
        Plex: {
          streak: 2,
          firstFailedAt: '2026-12-10T00:00:00.000Z',
          lastFailedAt: '2026-12-10T06:00:00.000Z',
          kind: 'auth',
          status: 401,
          message: 'old',
        },
        Flickr: {
          streak: 3,
          firstFailedAt: '2026-12-09T00:00:00.000Z',
          lastFailedAt: '2026-12-10T06:00:00.000Z',
          kind: 'upstream',
          status: 500,
          message: 'boom',
        },
        Cycling: {
          streak: 1,
          firstFailedAt: '2026-12-10T06:00:00.000Z',
          lastFailedAt: '2026-12-10T06:00:00.000Z',
          kind: 'upstream',
          status: 503,
          message: 'unchanged',
        },
      };

      const next = updateFailureState(prev, {
        ranAt: '2026-12-10T12:00:00.000Z',
        results: [
          {
            name: 'Plex',
            ok: false,
            error: { kind: 'auth', status: 401, message: 'Unauthorized' },
          },
          { name: 'Flickr', ok: true, error: null },
          {
            name: 'Music',
            ok: false,
            error: { kind: 'rate-limit', status: 429, message: 'Too Many Requests' },
          },
        ],
      });

      expect(next.Plex).toEqual({
        streak: 3,
        firstFailedAt: '2026-12-10T00:00:00.000Z',
        lastFailedAt: '2026-12-10T12:00:00.000Z',
        kind: 'auth',
        status: 401,
        message: 'Unauthorized',
      });
      expect(next.Flickr).toBeUndefined();
      expect(next.Music).toEqual({
        streak: 1,
        firstFailedAt: '2026-12-10T12:00:00.000Z',
        lastFailedAt: '2026-12-10T12:00:00.000Z',
        kind: 'rate-limit',
        status: 429,
        message: 'Too Many Requests',
      });
      // Untouched key is preserved
      expect(next.Cycling).toEqual(prev.Cycling);
    });
  });

  describe('selectAlerts', () => {
    it('stays silent below threshold, alerts at threshold, and repeats every N failures', () => {
      const check = (streak) =>
        selectAlerts({ Music: { streak } }, { threshold: 5, repeatEvery: 4 });

      for (const s of [1, 2, 3, 4]) {
        expect(check(s).failing).toHaveLength(0);
        expect(check(s).toNotify).toHaveLength(0);
      }

      // Streak 5: fail and notify
      expect(check(5).failing).toHaveLength(1);
      expect(check(5).toNotify).toHaveLength(1);

      // Streaks 6, 7, 8: still failing, no repeat Discord ping
      for (const s of [6, 7, 8]) {
        expect(check(s).failing).toHaveLength(1);
        expect(check(s).toNotify).toHaveLength(0);
      }

      // Streak 9: repeat alert
      expect(check(9).failing).toHaveLength(1);
      expect(check(9).toNotify).toHaveLength(1);
    });
  });

  describe('formatDiscordAlert', () => {
    it('includes auth hint, HTTP status, truncated error, and run URL', () => {
      const longMsg = 'x'.repeat(250);
      const payload = formatDiscordAlert(
        [
          ['Plex', { streak: 5, kind: 'auth', status: 401, message: 'Token expired' }],
          ['Music', { streak: 9, kind: 'upstream', status: null, message: longMsg }],
        ],
        { runUrl: 'https://github.com/edwelker/eddiewelker.com/actions/runs/123' }
      );

      expect(payload.content).toContain('**ETL failure alert (eddiewelker.com)**');
      expect(payload.content).toContain(
        '- **Plex**: 5 consecutive failures [auth HTTP 401] (check token / API key): Token expired'
      );
      expect(payload.content).toContain('- **Music**: 9 consecutive failures [upstream]: ');
      expect(payload.content).toContain('...');
      expect(payload.content).toContain(
        'Run: https://github.com/edwelker/eddiewelker.com/actions/runs/123'
      );
    });
  });

  describe('postDiscordAlert', () => {
    it('posts JSON payload and throws without leaking webhook URL on failure', async () => {
      const okFetch = vi.fn().mockResolvedValueOnce({ ok: true, status: 204 });
      await postDiscordAlert(
        'https://discord.com/api/webhooks/123/secret',
        { content: 'hi' },
        okFetch
      );
      expect(okFetch).toHaveBeenCalledWith(
        'https://discord.com/api/webhooks/123/secret',
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: 'hi' }),
        })
      );

      const badFetch = vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 404,
        statusText: 'Not Found',
      });
      try {
        await postDiscordAlert(
          'https://discord.com/api/webhooks/123/secret',
          { content: 'hi' },
          badFetch
        );
        expect.unreachable('should have thrown');
      } catch (err) {
        expect(err.message).toBe('Discord webhook failed: 404 Not Found');
        expect(err.message).not.toContain('secret');
      }
    });
  });

  describe('parseCliArgs', () => {
    it('parses all supported flags with defaults', () => {
      expect(parseCliArgs([])).toEqual({
        reportPath: null,
        statePath: 'src/data/cache/etl-status.json',
        threshold: 5,
        repeatEvery: 4,
        updateOnly: false,
        notify: false,
      });

      expect(
        parseCliArgs([
          '--report',
          '/tmp/r.json',
          '--state',
          '/tmp/s.json',
          '--threshold',
          '3',
          '--repeat-every',
          '2',
          '--update-only',
          '--notify',
        ])
      ).toEqual({
        reportPath: '/tmp/r.json',
        statePath: '/tmp/s.json',
        threshold: 3,
        repeatEvery: 2,
        updateOnly: true,
        notify: true,
      });
    });
  });

  describe('runNotify', () => {
    let tmpDir;
    let statePath;
    let reportPath;

    beforeEach(async () => {
      tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'etl-notify-test-'));
      statePath = path.join(tmpDir, 'etl-status.json');
      reportPath = path.join(tmpDir, 'report.json');
    });

    afterEach(async () => {
      await fs.rm(tmpDir, { recursive: true, force: true });
      vi.restoreAllMocks();
    });

    it('throws when --report is missing in update mode', async () => {
      await expect(runNotify({ statePath, updateOnly: true })).rejects.toThrow(
        'Missing --report <path> argument'
      );
    });

    it('updates state file in updateOnly mode and skips write when unchanged', async () => {
      await fs.writeFile(
        reportPath,
        JSON.stringify({
          ranAt: '2026-12-10T00:00:00.000Z',
          results: [{ name: 'Music', ok: true, error: null }],
        })
      );

      // Initial state is {} and result is ok -> unchanged, file not created
      const res1 = await runNotify({ reportPath, statePath, updateOnly: true });
      expect(res1.state).toEqual({});
      expect(res1.shouldFail).toBe(false);
      await expect(fs.access(statePath)).rejects.toThrow();

      // Now fail Music once -> writes state file
      await fs.writeFile(
        reportPath,
        JSON.stringify({
          ranAt: '2026-12-10T06:00:00.000Z',
          results: [
            {
              name: 'Music',
              ok: false,
              error: { kind: 'upstream', status: 503, message: 'Down' },
            },
          ],
        })
      );
      const res2 = await runNotify({ reportPath, statePath, updateOnly: true });
      expect(res2.state.Music.streak).toBe(1);
      expect(res2.shouldFail).toBe(false);
      const saved = JSON.parse(await fs.readFile(statePath, 'utf-8'));
      expect(saved.Music.streak).toBe(1);
    });

    it('sends Discord alert in notify mode when threshold reached and flags shouldFail', async () => {
      await fs.writeFile(
        statePath,
        JSON.stringify({
          Plex: {
            streak: 5,
            firstFailedAt: '2026-12-09T00:00:00.000Z',
            lastFailedAt: '2026-12-10T00:00:00.000Z',
            kind: 'auth',
            status: 401,
            message: 'Unauthorized',
          },
        })
      );

      const fetchFn = vi.fn().mockResolvedValueOnce({ ok: true, status: 204 });
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      const res = await runNotify({
        statePath,
        notify: true,
        threshold: 5,
        webhookUrl: 'https://discord.com/api/webhooks/1/tok',
        runUrl: 'https://github.com/run/1',
        fetchFn,
      });

      expect(res.notified).toBe(true);
      expect(res.shouldFail).toBe(true);
      expect(fetchFn).toHaveBeenCalledTimes(1);
      expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('Plex'));
    });

    it('warns without throwing when DISCORD_WEBHOOK_URL is missing in notify mode', async () => {
      await fs.writeFile(
        statePath,
        JSON.stringify({
          Flickr: { streak: 5, kind: 'auth', status: 100, message: 'Invalid API Key' },
        })
      );
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const res = await runNotify({
        statePath,
        notify: true,
        threshold: 5,
        webhookUrl: '',
      });

      expect(res.notified).toBe(false);
      expect(res.shouldFail).toBe(true);
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('DISCORD_WEBHOOK_URL not set'));
    });
  });
});
