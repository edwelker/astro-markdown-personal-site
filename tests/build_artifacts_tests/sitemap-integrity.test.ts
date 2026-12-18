import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const clientDist = path.join(process.cwd(), 'dist', 'client');
const distDir = fs.existsSync(clientDist) ? clientDist : path.join(process.cwd(), 'dist');
const distExists = fs.existsSync(distDir);

function walkFiles(dir: string, predicate: (name: string) => boolean): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, predicate));
    } else if (predicate(entry.name)) {
      results.push(full);
    }
  }
  return results.sort();
}

function discoverSsrRoutes(): Set<string> {
  const pagesDir = path.join(process.cwd(), 'src', 'pages');
  const ssrRoutes = new Set<string>();
  const pageFiles = walkFiles(pagesDir, (name) => name.endsWith('.astro'));

  for (const file of pageFiles) {
    const content = fs.readFileSync(file, 'utf-8');
    if (!/export\s+const\s+prerender\s*=\s*false\b/.test(content)) continue;
    const rel = path.relative(pagesDir, file).split(path.sep).join('/');
    const route =
      rel === 'index.astro'
        ? '/'
        : `/${rel.replace(/\/index\.astro$/, '').replace(/\.astro$/, '')}`;
    ssrRoutes.add(route);
    ssrRoutes.add(route.endsWith('/') ? route : `${route}/`);
  }
  return ssrRoutes;
}

function htmlFileToPathname(file: string): string {
  const rel = path.relative(distDir, file).split(path.sep).join('/');
  if (rel === 'index.html') return '/';
  if (rel.endsWith('/index.html')) return `/${rel.slice(0, -'index.html'.length)}`;
  return `/${rel}`;
}

describe.skipIf(!distExists)('Sitemap & Page Integrity', () => {
  const getSitemapUrls = () => {
    let sitemapFiles = fs
      .readdirSync(distDir)
      .filter((f) => f.startsWith('sitemap-') && f.endsWith('.xml') && f !== 'sitemap-index.xml')
      .map((f) => path.join(distDir, f));

    if (sitemapFiles.length === 0 && fs.existsSync(path.join(distDir, 'sitemap.xml'))) {
      sitemapFiles.push(path.join(distDir, 'sitemap.xml'));
    }

    expect(sitemapFiles.length, 'No sitemap files found in dist').toBeGreaterThan(0);

    const urls: string[] = [];
    for (const file of sitemapFiles) {
      const content = fs.readFileSync(file, 'utf-8');
      const matches = content.match(/<loc>(.*?)<\/loc>/g);
      if (matches) {
        urls.push(...matches.map((m) => m.replace(/<\/?loc>/g, '')));
      }
    }
    expect(urls.length, 'Sitemap should contain URLs').toBeGreaterThan(0);
    return urls;
  };

  it('verifies bidirectional parity between sitemap URLs and indexable built HTML pages', () => {
    // Guards against: broken sitemap links, hardcoded SSR route lists, indexable pages silently
    // omitted from the sitemap, or noindex/draft/dash pages leaking into the sitemap.
    const urls = getSitemapUrls();
    const ssrRoutes = discoverSsrRoutes();
    const sitemapPathnames = new Set<string>();

    // Forward check: every sitemap URL exists as a valid indexable HTML file (or SSR route)
    for (const url of urls) {
      const pathname = decodeURIComponent(new URL(url).pathname);
      sitemapPathnames.add(pathname);

      expect(pathname, `Disallowed /dash route in sitemap: ${pathname}`).not.toContain('/dash');
      expect(pathname, `Disallowed /drafts route in sitemap: ${pathname}`).not.toContain('/drafts');

      if (ssrRoutes.has(pathname)) continue;

      const possiblePaths =
        pathname === '/' || pathname === ''
          ? [path.join(distDir, 'index.html')]
          : pathname.endsWith('/')
            ? [path.join(distDir, pathname, 'index.html')]
            : path.extname(pathname)
              ? [path.join(distDir, pathname)]
              : [
                  path.join(distDir, pathname, 'index.html'),
                  path.join(distDir, `${pathname}.html`),
                ];

      const actualPath = possiblePaths.find((p) => fs.existsSync(p));
      expect(actualPath, `Route ${pathname} (from ${url}) should exist on disk.`).toBeDefined();

      if (actualPath && actualPath.endsWith('.html')) {
        const stats = fs.statSync(actualPath);
        const content = fs.readFileSync(actualPath, 'utf-8');
        expect(
          stats.size,
          `Page ${pathname} is suspiciously small (${stats.size} bytes)`
        ).toBeGreaterThan(500);
        expect(content, `Page ${pathname} is missing doctype`).toContain('<!DOCTYPE html>');
        expect(content, `noindex page leaked into sitemap: ${pathname}`).not.toMatch(
          /<meta[^>]*name=["']robots["'][^>]*content=["'][^"']*noindex/i
        );
      }
    }

    // Reverse check: every indexable static HTML page in dist/client/ is listed in the sitemap
    const htmlFiles = walkFiles(distDir, (name) => name.endsWith('.html'));
    const missingFromSitemap: string[] = [];

    for (const file of htmlFiles) {
      const pathname = htmlFileToPathname(file);
      if (pathname === '/404.html' || pathname === '/404/') continue;
      if (pathname.startsWith('/dash') || pathname.startsWith('/drafts')) continue;

      const content = fs.readFileSync(file, 'utf-8');
      if (/<meta\s+http-equiv=["']refresh["']/i.test(content)) continue;
      if (/<meta[^>]*name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(content)) continue;

      const altPathname = pathname.endsWith('/') ? pathname.slice(0, -1) || '/' : `${pathname}/`;
      if (!sitemapPathnames.has(pathname) && !sitemapPathnames.has(altPathname)) {
        missingFromSitemap.push(pathname);
      }
    }

    expect(missingFromSitemap, 'Indexable built HTML pages missing from sitemap').toEqual([]);
  });
});
