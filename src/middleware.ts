import { defineMiddleware } from 'astro:middleware';
import { handleSportsEdgeCache, type EdgeCacheStorage } from './lib/sports/edge-cache';

function getEdgeCache(): EdgeCacheStorage | undefined {
  const cfCaches = (globalThis as { caches?: { default?: EdgeCacheStorage } }).caches;
  return cfCaches?.default;
}

export const onRequest = defineMiddleware((context, next) => {
  return handleSportsEdgeCache(context.request, context.url, next, getEdgeCache());
});
