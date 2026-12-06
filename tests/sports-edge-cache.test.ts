import { describe, it, expect, vi } from 'vitest';
import { handleSportsEdgeCache, type EdgeCacheStorage } from '../src/lib/sports/edge-cache';

function createMemoryCache(): EdgeCacheStorage & { store: Map<string, Response> } {
  const store = new Map<string, Response>();
  return {
    store,
    async match(req: Request) {
      return store.get(req.url)?.clone();
    },
    async put(req: Request, res: Response) {
      store.set(req.url, res);
    },
  };
}

describe('handleSportsEdgeCache', () => {
  it('passes through non-sports routes without touching cache', async () => {
    const cache = createMemoryCache();
    const next = vi.fn(async () => new Response('ok', { status: 200 }));
    const req = new Request('https://eddiewelker.com/api/matrix', { method: 'POST' });

    const res = await handleSportsEdgeCache(req, new URL(req.url), next, cache);
    expect(await res.text()).toBe('ok');
    expect(next).toHaveBeenCalledTimes(1);
    expect(cache.store.size).toBe(0);
  });

  it('passes through when edgeCache is unavailable (local Node/dev)', async () => {
    const next = vi.fn(async () => new Response('live', { status: 200 }));
    const req = new Request('https://eddiewelker.com/sports', { method: 'GET' });

    const res = await handleSportsEdgeCache(req, new URL(req.url), next, undefined);
    expect(await res.text()).toBe('live');
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('caches 200 GET /sports responses and serves subsequent hits from cache', async () => {
    const cache = createMemoryCache();
    const next = vi.fn(
      async () =>
        new Response('<html>sports</html>', {
          status: 200,
          headers: { 'Cache-Control': 'public, max-age=900, s-maxage=900' },
        })
    );

    const firstReq = new Request('https://eddiewelker.com/sports?notrack=1', { method: 'GET' });
    const firstRes = await handleSportsEdgeCache(firstReq, new URL(firstReq.url), next, cache);
    expect(await firstRes.text()).toBe('<html>sports</html>');
    expect(next).toHaveBeenCalledTimes(1);

    const secondReq = new Request('https://eddiewelker.com/sports/', { method: 'GET' });
    const secondRes = await handleSportsEdgeCache(secondReq, new URL(secondReq.url), next, cache);
    expect(await secondRes.text()).toBe('<html>sports</html>');
    expect(next).toHaveBeenCalledTimes(1);
    expect(cache.store.has('https://eddiewelker.com/sports')).toBe(true);
  });

  it('does not cache non-200 responses', async () => {
    const cache = createMemoryCache();
    const next = vi.fn(async () => new Response('error', { status: 500 }));
    const req = new Request('https://eddiewelker.com/sports', { method: 'GET' });

    const res = await handleSportsEdgeCache(req, new URL(req.url), next, cache);
    expect(res.status).toBe(500);
    expect(cache.store.size).toBe(0);
  });
});
