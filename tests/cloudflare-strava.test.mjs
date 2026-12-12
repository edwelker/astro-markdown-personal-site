import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../workers/cloudflare_strava.js';

const BASE_ENV = {
  STRAVA_VERIFY_TOKEN: 'secret-verify-token',
  STRAVA_SUBSCRIPTION_ID: '123456',
  STRAVA_OWNER_ID: '43444098',
  DEPLOY_HOOK_URL: 'https://api.cloudflare.com/deploy-hook',
  DISCORD_WEBHOOK_URL: 'https://discord.com/api/webhooks/test',
};

describe('Strava webhook bridge Worker', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('validates Strava GET challenge only with matching verify token', async () => {
    const okReq = new Request(
      'https://strava.example.com/?hub.mode=subscribe&hub.verify_token=secret-verify-token&hub.challenge=abc123'
    );
    const okRes = await worker.fetch(okReq, BASE_ENV);
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({ 'hub.challenge': 'abc123' });

    const badReq = new Request(
      'https://strava.example.com/?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=abc123'
    );
    const badRes = await worker.fetch(badReq, BASE_ENV);
    expect(badRes.status).toBe(403);
  });

  it('fails closed on POST when subscription/owner verification env vars are missing', async () => {
    const req = new Request('https://strava.example.com/', {
      method: 'POST',
      body: JSON.stringify({ object_type: 'activity', aspect_type: 'create', object_id: 999 }),
    });
    const res = await worker.fetch(req, { DEPLOY_HOOK_URL: BASE_ENV.DEPLOY_HOOK_URL });
    expect(res.status).toBe(500);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects POST with wrong subscription_id or owner_id', async () => {
    const req = new Request('https://strava.example.com/', {
      method: 'POST',
      body: JSON.stringify({
        subscription_id: 999999,
        owner_id: 43444098,
        object_type: 'activity',
        aspect_type: 'create',
        object_id: 12345,
      }),
    });
    const res = await worker.fetch(req, BASE_ENV);
    expect(res.status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects non-numeric object_id to prevent Discord content injection', async () => {
    const req = new Request('https://strava.example.com/', {
      method: 'POST',
      body: JSON.stringify({
        subscription_id: 123456,
        owner_id: 43444098,
        object_type: 'activity',
        aspect_type: 'create',
        object_id: '12345 @everyone https://evil.test',
      }),
    });
    const res = await worker.fetch(req, BASE_ENV);
    expect(res.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('triggers rebuild and Discord alert for verified activity create events', async () => {
    const req = new Request('https://strava.example.com/', {
      method: 'POST',
      body: JSON.stringify({
        subscription_id: 123456,
        owner_id: 43444098,
        object_type: 'activity',
        aspect_type: 'create',
        object_id: 9876543210,
      }),
    });
    const res = await worker.fetch(req, BASE_ENV);
    expect(res.status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledWith(BASE_ENV.DEPLOY_HOOK_URL, { method: 'POST' });
    expect(fetch).toHaveBeenCalledWith(
      BASE_ENV.DISCORD_WEBHOOK_URL,
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('https://www.strava.com/activities/9876543210'),
      })
    );
  });
});
