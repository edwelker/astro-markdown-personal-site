export interface EdgeCacheStorage {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

/**
 * Caches GET /sports responses in Cloudflare's edge Cache API (`caches.default`)
 * so repeated requests within the 15-minute TTL don't re-run the Worker.
 */
export async function handleSportsEdgeCache(
  request: Request,
  url: URL,
  next: () => Promise<Response>,
  edgeCache?: EdgeCacheStorage
): Promise<Response> {
  const isSportsRoute =
    request.method === 'GET' && (url.pathname === '/sports' || url.pathname === '/sports/');

  if (!isSportsRoute || !edgeCache) {
    return next();
  }

  const cacheKey = new Request(new URL('/sports', url.origin).toString(), { method: 'GET' });
  const cached = await edgeCache.match(cacheKey);
  if (cached) {
    return cached;
  }

  const response = await next();
  if (response.status === 200) {
    await edgeCache.put(cacheKey, response.clone());
  }

  return response;
}
