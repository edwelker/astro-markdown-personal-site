import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { getOgImagePath } from '../../src/lib/og';
import { FILES as GAS_FILES } from '../../scripts/gas-fetch.mjs';

const clientDist = path.join(process.cwd(), 'dist', 'client');
const distPath = fs.existsSync(clientDist) ? clientDist : path.join(process.cwd(), 'dist');
const distExists = fs.existsSync(distPath);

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

function getCollectionEntries(collection: 'blog' | 'recipes') {
  const baseDir = path.join(process.cwd(), 'src', 'content', collection);
  return walkFiles(baseDir, (name) => name.endsWith('.md') || name.endsWith('.mdx')).map(
    (fullPath) => {
      const rel = path.relative(baseDir, fullPath);
      const { data } = matter(fs.readFileSync(fullPath, 'utf-8'));
      const slug =
        typeof data.slug === 'string' && data.slug.trim()
          ? data.slug.trim()
          : rel.replace(/\.(md|mdx)$/i, '');
      return { collection, rel, slug, data };
    }
  );
}

// Only run these tests if the build output exists
describe.skipIf(!distExists)('Build Artifact Integrity', () => {
  const allBuiltHtml = distExists ? walkFiles(distPath, (name) => name.endsWith('.html')) : [];

  describe('Core SEO & Static Config Artifacts', () => {
    it('should have generated a valid RSS feed', () => {
      const rssPath = path.join(distPath, 'rss.xml');
      expect(fs.existsSync(rssPath)).toBe(true);

      const content = fs.readFileSync(rssPath, 'utf-8');
      expect(content.trim().startsWith('<?xml')).toBe(true);
      expect(content).toContain('<rss');
      expect(content).toContain('<channel>');
    });

    it('should have generated the Sitemap index', () => {
      expect(fs.existsSync(path.join(distPath, 'sitemap-index.xml'))).toBe(true);
    });

    it.each(['robots.txt', '_headers'])(
      'copies public/%s verbatim into dist/client/',
      (filename) => {
        // Guards against: Cloudflare static config files being dropped or corrupted during build.
        const source = fs.readFileSync(path.join(process.cwd(), 'public', filename), 'utf-8');
        const builtPath = path.join(distPath, filename);
        expect(fs.existsSync(builtPath), `Missing built ${filename}`).toBe(true);
        expect(fs.readFileSync(builtPath, 'utf-8')).toBe(source);
      }
    );

    it('preserves all public/_redirects rules in dist/client/_redirects', () => {
      // Guards against: Cloudflare _redirects losing manual rules when Astro appends config redirects.
      const source = fs.readFileSync(path.join(process.cwd(), 'public', '_redirects'), 'utf-8');
      const builtPath = path.join(distPath, '_redirects');
      expect(fs.existsSync(builtPath), 'Missing built _redirects').toBe(true);
      const built = fs.readFileSync(builtPath, 'utf-8');
      expect(built.startsWith(source.trimEnd())).toBe(true);
    });

    it('should have expected robots.txt rules and safe _headers rules', () => {
      const robots = fs.readFileSync(path.join(distPath, 'robots.txt'), 'utf-8');
      expect(robots).toContain('Sitemap: https://eddiewelker.com/sitemap-index.xml');
      expect(robots).toContain('Disallow: /drafts/');
      expect(robots).toContain('Disallow: /dash/');

      const headers = fs.readFileSync(path.join(distPath, '_headers'), 'utf-8');
      expect(headers).not.toMatch(/X-Robots-Tag:\s*index/i);
      const astroBlock = headers.match(/^\/_astro\/\*\r?\n((?:[ \t]+\S.*\r?\n?)*)/m);
      expect(astroBlock?.[1]).toMatch(/^\s+Access-Control-Allow-Origin:\s*\*\s*$/m);
    });

    it('verifies every non-splat redirect target in _redirects resolves to a built file', () => {
      // Guards against: stale 301 redirect rules pointing to deleted or renamed pages.
      const lines = fs
        .readFileSync(path.join(distPath, '_redirects'), 'utf-8')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#'));

      const brokenTargets: string[] = [];
      for (const line of lines) {
        const parts = line.split(/\s+/);
        if (parts.length < 2) continue;
        const target = parts[1];
        if (!target.startsWith('/') || target.includes(':splat') || target.includes('*')) continue;

        const clean = target.replace(/^\/+/, '');
        const candidates = clean
          ? [path.join(distPath, clean), path.join(distPath, clean, 'index.html')]
          : [path.join(distPath, 'index.html')];
        if (!candidates.some((p) => fs.existsSync(p) && fs.statSync(p).isFile())) {
          brokenTargets.push(`${parts[0]} -> ${target}`);
        }
      }

      expect(brokenTargets, 'Found _redirects rules pointing to missing targets').toEqual([]);
    });

    it('redirects hyphenated slugs for every underscored /gas/ region page', () => {
      // Guards against: non-canonical hyphenated /gas/ URLs (e.g. /gas/western-ma/) returning 404 instead of 301.
      const gasDir = path.join(distPath, 'gas');
      const underscoredRegions = fs
        .readdirSync(gasDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && d.name.includes('_'))
        .map((d) => d.name)
        .sort();
      expect(underscoredRegions.length).toBeGreaterThan(0);

      const redirects = fs.readFileSync(path.join(distPath, '_redirects'), 'utf-8');
      const missing: string[] = [];
      for (const region of underscoredRegions) {
        const hyphenated = region.replaceAll('_', '-');
        const rulePattern = new RegExp(`^/gas/${hyphenated}\\s+/gas/${region}/\\s+301\\s*$`, 'm');
        if (!rulePattern.test(redirects)) {
          missing.push(`/gas/${hyphenated} -> /gas/${region}/`);
        }
      }

      expect(missing, 'Missing hyphenated /gas/ 301 redirects').toEqual([]);
    });

    it('marks the built 404 page as noindex', () => {
      // Guards against: /404/ being indexable when served directly.
      const notFoundPath = path.join(distPath, '404.html');
      expect(fs.existsSync(notFoundPath), 'Missing built 404.html').toBe(true);
      const html = fs.readFileSync(notFoundPath, 'utf-8');
      expect(html).toMatch(/<meta\s+name="robots"\s+content="noindex\b/i);
    });

    it('should have valid web manifest and every declared icon present on disk', () => {
      const manifestPath = path.join(distPath, 'site.webmanifest');
      expect(fs.existsSync(manifestPath)).toBe(true);
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
      expect(manifest.name).toBe('Eddie Welker');
      expect(manifest.short_name).not.toBe('MySite');

      for (const icon of manifest.icons || []) {
        const iconPath = path.join(distPath, icon.src.replace(/^\/+/, ''));
        expect(fs.existsSync(iconPath), `Missing manifest icon: ${icon.src}`).toBe(true);
      }
    });

    it('should have valid entity-clean JSON-LD and discovery links on every built HTML page', () => {
      // Guards against: malformed JSON-LD, escaped &apos;/&quot; breaking structured data,
      // or missing manifest/RSS discovery links on any page.
      expect(allBuiltHtml.length).toBeGreaterThan(0);

      const failures: string[] = [];
      for (const file of allBuiltHtml) {
        const html = fs.readFileSync(file, 'utf-8');
        if (/<meta\s+http-equiv=["']refresh["']/i.test(html)) continue;
        const rel = path.relative(distPath, file);

        if (!html.includes('rel="manifest" href="/site.webmanifest"')) {
          failures.push(`${rel}: missing manifest discovery link`);
        }
        if (!html.includes('type="application/rss+xml"') || !html.includes('href="/rss.xml"')) {
          failures.push(`${rel}: missing RSS discovery link`);
        }

        const ldBlocks = [
          ...html.matchAll(
            /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
          ),
        ];
        if (rel === 'index.html' && ldBlocks.length < 2) {
          failures.push(`${rel}: expected >= 2 JSON-LD blocks`);
        }
        for (const match of ldBlocks) {
          try {
            JSON.parse(match[1]);
          } catch {
            failures.push(`${rel}: invalid JSON-LD`);
          }
          if (match[1].includes('&apos;') || match[1].includes('&quot;')) {
            failures.push(`${rel}: escaped entities inside JSON-LD`);
          }
        }
      }

      expect(failures).toEqual([]);
    });

    it('should include ClientRouter and Analytics soft-nav tracking on every built HTML page', () => {
      // Guards against: any rendered static route missing <ClientRouter /> or Analytics.astro astro:page-load tracking.
      expect(allBuiltHtml.length).toBeGreaterThan(0);

      const failures: string[] = [];
      for (const file of allBuiltHtml) {
        const html = fs.readFileSync(file, 'utf-8');
        // Skip Astro-generated meta-refresh redirect stubs (e.g. /dashboard -> /dash/)
        if (/<meta\s+http-equiv=["']refresh["']/i.test(html)) continue;
        const rel = path.relative(distPath, file);
        if (!html.includes('name="astro-view-transitions-enabled"')) {
          failures.push(`${rel}: missing astro-view-transitions-enabled meta tag`);
        }
        if (!html.includes('G-19CWWGK0FL') || !html.includes('astro:page-load')) {
          failures.push(`${rel}: missing Analytics.astro soft-nav page_view tracker`);
        }
      }

      expect(failures).toEqual([]);
    });
  });

  describe('Data Routes & API Artifacts', () => {
    it('serves every endpoint advertised on /api/ as a valid built artifact', () => {
      // Guards against: /api/ listing a dead or unbuilt data/feed endpoint.
      const apiHtmlPath = path.join(distPath, 'api', 'index.html');
      expect(fs.existsSync(apiHtmlPath)).toBe(true);

      const apiHtml = fs.readFileSync(apiHtmlPath, 'utf-8');
      const cardHrefs = [
        ...apiHtml.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*class=["'][^"']*\bapi-card\b/gi),
      ].map((m) => m[1]);
      expect(cardHrefs.length).toBeGreaterThan(0);

      for (const href of cardHrefs) {
        const filePath = path.join(distPath, href.replace(/^\/+/, ''));
        expect(fs.existsSync(filePath), `Missing endpoint file for ${href}`).toBe(true);
        const content = fs.readFileSync(filePath, 'utf-8');
        if (href.endsWith('.json')) {
          expect(() => JSON.parse(content), `Invalid JSON at ${href}`).not.toThrow();
        } else if (href.endsWith('.xml')) {
          expect(content.trim().startsWith('<?xml'), `Invalid XML at ${href}`).toBe(true);
        }
      }
    });
  });

  describe('OpenGraph Social Cards & Cover Images', () => {
    const allEntries = [...getCollectionEntries('blog'), ...getCollectionEntries('recipes')];

    it('uses optimized cover photos for entries with covers, PNG OG cards for the rest, and none for drafts', () => {
      // Guards against: text-only OG cards overriding real cover photos, missing OG cards, or draft OG leaks.
      const failures: string[] = [];

      for (const entry of allEntries) {
        const ogPath = getOgImagePath(entry.collection, entry.slug);
        const pngFile = path.join(distPath, ogPath.replace(/^\/+/, ''));
        const cover = entry.data.coverImage || entry.data.coverPhoto;

        if (entry.data.draft === true) {
          if (fs.existsSync(pngFile)) {
            failures.push(`Draft emitted OG PNG: ${ogPath}`);
          }
          continue;
        }

        const htmlFile = path.join(distPath, entry.collection, entry.slug, 'index.html');
        if (!fs.existsSync(htmlFile)) {
          failures.push(`Missing built HTML: /${entry.collection}/${entry.slug}/`);
          continue;
        }
        const html = fs.readFileSync(htmlFile, 'utf-8');
        const ogImageMatch = html.match(/<meta\s+property="og:image"\s+content="([^"]+)"/i);
        const twitterImageMatch = html.match(/<meta\s+name="twitter:image"\s+content="([^"]+)"/i);

        if (cover) {
          if (fs.existsSync(pngFile)) {
            failures.push(`Unused text OG PNG emitted despite cover photo: ${ogPath}`);
          }
          if (!ogImageMatch) {
            failures.push(`Missing og:image for /${entry.collection}/${entry.slug}/`);
            continue;
          }
          const ogUrl = ogImageMatch[1];
          if (!twitterImageMatch || twitterImageMatch[1] !== ogUrl) {
            failures.push(`twitter:image mismatch for /${entry.collection}/${entry.slug}/`);
          }
          if (ogUrl.includes('/open-graph/')) {
            failures.push(
              `Cover-photo entry still uses text OG card (${ogUrl}): /${entry.collection}/${entry.slug}/`
            );
          }
          if (ogUrl.startsWith('https://eddiewelker.com/')) {
            const localPath = path.join(distPath, new URL(ogUrl).pathname.replace(/^\/+/, ''));
            if (!fs.existsSync(localPath)) {
              failures.push(
                `og:image asset missing on disk (${ogUrl}) for /${entry.collection}/${entry.slug}/`
              );
            } else if (fs.statSync(localPath).size <= 5000) {
              failures.push(`og:image asset suspiciously small (<= 5KB): ${ogUrl}`);
            }
          }
          if (
            typeof cover === 'string' &&
            cover.startsWith('https://live.staticflickr.com/') &&
            (!ogUrl.startsWith('https://eddiewelker.com/_astro/') ||
              !html.includes('<meta property="og:image:type" content="image/jpeg"') ||
              !/<meta\s+property="og:image:width"\s+content="\d+"/i.test(html) ||
              !/<meta\s+property="og:image:height"\s+content="\d+"/i.test(html))
          ) {
            failures.push(
              `Flickr cover entry missing first-party JPEG OG metadata: /${entry.collection}/${entry.slug}/`
            );
          }
        } else {
          if (!fs.existsSync(pngFile)) {
            failures.push(`Missing OG PNG: ${ogPath}`);
          } else if (fs.statSync(pngFile).size <= 5000) {
            failures.push(`OG PNG suspiciously small (<= 5KB): ${ogPath}`);
          }

          const expectedOgUrl = `https://eddiewelker.com${ogPath}`;
          if (ogImageMatch?.[1] !== expectedOgUrl) {
            failures.push(`Missing or unexpected og:image for /${entry.collection}/${entry.slug}/`);
          }
          if (twitterImageMatch?.[1] !== expectedOgUrl) {
            failures.push(
              `Missing or unexpected twitter:image for /${entry.collection}/${entry.slug}/`
            );
          }
        }
      }

      expect(failures).toEqual([]);
    });

    it('emits og:type=article metadata on blog posts and max-image-preview:large on all indexable pages', () => {
      // Guards against: blog posts losing article OG metadata, duplicate robots meta tags, or missing large image preview directives.
      const failures: string[] = [];

      for (const entry of getCollectionEntries('blog')) {
        if (entry.data.draft === true) continue;
        const htmlFile = path.join(distPath, 'blog', entry.slug, 'index.html');
        const html = fs.readFileSync(htmlFile, 'utf-8');

        if (!html.includes('<meta property="og:type" content="article"')) {
          failures.push(`Missing og:type=article on /blog/${entry.slug}/`);
        }
        if (!/<meta\s+property="article:published_time"\s+content="[^"]+"/i.test(html)) {
          failures.push(`Missing article:published_time on /blog/${entry.slug}/`);
        }
        if (!/<meta\s+property="article:modified_time"\s+content="[^"]+"/i.test(html)) {
          failures.push(`Missing article:modified_time on /blog/${entry.slug}/`);
        }
      }

      const walkHtml = (dir: string): string[] => {
        const out: string[] = [];
        for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, item.name);
          if (item.isDirectory()) out.push(...walkHtml(full));
          else if (item.name.endsWith('.html')) out.push(full);
        }
        return out;
      };

      for (const file of walkHtml(distPath)) {
        const rel = path.relative(distPath, file);
        const html = fs.readFileSync(file, 'utf-8');
        const robotsMatches = [...html.matchAll(/<meta\s+name="robots"\s+content="([^"]+)"/gi)];
        if (robotsMatches.length !== 1) {
          failures.push(
            `Expected exactly 1 robots meta tag on ${rel}, found ${robotsMatches.length}`
          );
          continue;
        }
        const content = robotsMatches[0][1];
        if (content.startsWith('noindex')) {
          if (content.includes('max-image-preview')) {
            failures.push(`Noindex page ${rel} should not emit max-image-preview (${content})`);
          }
        } else if (!content.includes('max-image-preview:large')) {
          failures.push(`Indexable page ${rel} missing max-image-preview:large (${content})`);
        }
      }

      expect(failures).toEqual([]);
    });

    it('renders valid built cover images for every published post or recipe with coverImage/coverPhoto', () => {
      // Guards against: broken cover images or missing optimized local image assets on any blog post or recipe.
      const failures: string[] = [];

      for (const entry of allEntries) {
        if (entry.data.draft === true) continue;
        const cover = entry.data.coverImage || entry.data.coverPhoto;
        if (!cover) continue;

        const htmlFile = path.join(distPath, entry.collection, entry.slug, 'index.html');
        const html = fs.readFileSync(htmlFile, 'utf-8');
        const imgSrcs = [...html.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)].map(
          (m) => m[1]
        );
        if (imgSrcs.length === 0) {
          failures.push(`No <img> rendered for /${entry.collection}/${entry.slug}/`);
          continue;
        }

        for (const src of imgSrcs) {
          if (src.startsWith('/') && !src.startsWith('//')) {
            const assetPath = path.join(distPath, src.split('?')[0].replace(/^\/+/, ''));
            if (!fs.existsSync(assetPath)) {
              failures.push(`Broken local <img> ${src} on /${entry.collection}/${entry.slug}/`);
            }
          }
        }
      }

      expect(failures).toEqual([]);
    });
  });

  describe('JSON Data Integrity', () => {
    it('should have valid music.json', () => {
      const filePath = path.join(distPath, 'data', 'music.json');
      expect(fs.existsSync(filePath)).toBe(true);

      const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      expect(data).toHaveProperty('user');
      expect(data).toHaveProperty('week');
      expect(Object.keys(data).length).toBeGreaterThan(0);
    });

    it('should have valid plex.json', () => {
      const filePath = path.join(distPath, 'data', 'plex.json');
      expect(fs.existsSync(filePath)).toBe(true);

      const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      expect(data).toHaveProperty('username');
      expect(data).toHaveProperty('allRatings');
      expect(Array.isArray(data.allRatings)).toBe(true);
      expect(data.allRatings.length).toBeGreaterThan(0);
    });

    it('should have valid cycling.json', () => {
      const filePath = path.join(distPath, 'data', 'cycling.json');
      expect(fs.existsSync(filePath)).toBe(true);

      const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      expect(data).toHaveProperty('year');
      expect(data).toHaveProperty('recent');
      expect(Array.isArray(data.recent)).toBe(true);
      expect(data.recent.length).toBeGreaterThan(0);
      for (const ride of data.recent) {
        expect(ride.url).toMatch(/^https:\/\/www\.strava\.com\/activities\/\d+$/);
      }
    });

    it('should link homepage recent rides to individual Strava activities', () => {
      const html = fs.readFileSync(path.join(distPath, 'index.html'), 'utf-8');
      const rideAnchors = html.match(/<a\b[^>]*\bcycling-ride__link\b[^>]*>/g) || [];
      expect(rideAnchors.length).toBeGreaterThan(0);
      for (const anchor of rideAnchors) {
        const hrefMatch = anchor.match(/\bhref="([^"]+)"/);
        expect(hrefMatch?.[1]).toMatch(/^https:\/\/www\.strava\.com\/activities\/\d+$/);
      }
    });

    it('should have valid flickr-photos.json', () => {
      const filePath = path.join(distPath, 'data', 'flickr-photos.json');
      expect(fs.existsSync(filePath)).toBe(true);

      const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      expect(Array.isArray(data)).toBe(true);
      expect(data.length).toBeGreaterThan(0);
    });

    it('should have valid gas.json covering every region from scripts/gas-fetch.mjs', () => {
      // Guards against: adding a gas region in gas-fetch.mjs without shipping it in dist/client/data/gas.json.
      const filePath = path.join(distPath, 'data', 'gas.json');
      expect(fs.existsSync(filePath)).toBe(true);

      const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      expect(typeof data.lastUpdated).toBe('string');
      for (const region of Object.keys(GAS_FILES)) {
        expect(data, `gas.json missing region "${region}"`).toHaveProperty(region);
        expect(Array.isArray(data[region]), `gas.json "${region}" must be an array`).toBe(true);
      }
    });
  });
});
