import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const clientDist = path.join(process.cwd(), 'dist', 'client');
const distPath = fs.existsSync(clientDist) ? clientDist : path.join(process.cwd(), 'dist');
const distExists = fs.existsSync(distPath);

// Only run these tests if the build output exists
describe.skipIf(!distExists)('Build Artifact Integrity', () => {
  describe('Core SEO Artifacts', () => {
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

    it('should have generated robots.txt with expected rules', () => {
      const robotsPath = path.join(distPath, 'robots.txt');
      expect(fs.existsSync(robotsPath)).toBe(true);
      const content = fs.readFileSync(robotsPath, 'utf-8');
      expect(content).toContain('Sitemap: https://eddiewelker.com/sitemap-index.xml');
      expect(content).toContain('Disallow: /drafts/');
      expect(content).toContain('Disallow: /dash/');
    });

    it('should not emit global X-Robots-Tag index header in _headers', () => {
      const headersPath = path.join(distPath, '_headers');
      expect(fs.existsSync(headersPath)).toBe(true);
      const content = fs.readFileSync(headersPath, 'utf-8');
      expect(content).not.toMatch(/X-Robots-Tag:\s*index/i);
    });

    it('should allow cross-origin access to hashed /_astro/* assets in _headers', () => {
      const headersPath = path.join(distPath, '_headers');
      expect(fs.existsSync(headersPath)).toBe(true);
      const content = fs.readFileSync(headersPath, 'utf-8');
      const astroBlock = content.match(/^\/_astro\/\*\r?\n((?:[ \t]+\S.*\r?\n?)*)/m);
      expect(astroBlock?.[1]).toMatch(/^\s+Access-Control-Allow-Origin:\s*\*\s*$/m);
    });

    it('should have valid web manifest without placeholder names', () => {
      const manifestPath = path.join(distPath, 'site.webmanifest');
      expect(fs.existsSync(manifestPath)).toBe(true);
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
      expect(manifest.name).toBe('Eddie Welker');
      expect(manifest.short_name).not.toBe('MySite');
    });

    it('should have valid JSON-LD and discovery links on homepage', () => {
      const html = fs.readFileSync(path.join(distPath, 'index.html'), 'utf-8');
      expect(html).toContain('rel="manifest" href="/site.webmanifest"');
      expect(html).toContain('type="application/rss+xml"');
      expect(html).toContain('href="/rss.xml"');

      const ldBlocks = [
        ...html.matchAll(
          /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
        ),
      ];
      expect(ldBlocks.length).toBeGreaterThanOrEqual(2);
      for (const match of ldBlocks) {
        expect(() => JSON.parse(match[1])).not.toThrow();
        expect(match[1]).not.toContain('&apos;');
        expect(match[1]).not.toContain('&quot;');
      }
    });

    it('should include ClientRouter and Analytics soft-nav tracking on every built HTML page', () => {
      // Guards against: any rendered static route missing <ClientRouter /> or Analytics.astro astro:page-load tracking.
      const htmlFiles: string[] = [];
      const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walk(full);
          } else if (entry.name.endsWith('.html')) {
            htmlFiles.push(full);
          }
        }
      };
      walk(distPath);
      expect(htmlFiles.length).toBeGreaterThan(0);

      const failures: string[] = [];
      for (const file of htmlFiles.sort()) {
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
    it('should have generated highlights.json', () => {
      const filePath = path.join(distPath, 'data', 'highlights.json');
      expect(fs.existsSync(filePath)).toBe(true);
      const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      expect(Array.isArray(data)).toBe(true);
    });

    it('should have generated highlights.xml', () => {
      const filePath = path.join(distPath, 'highlights.xml');
      expect(fs.existsSync(filePath)).toBe(true);
      const content = fs.readFileSync(filePath, 'utf-8');
      expect(content).toContain('<item'); // RSS items
    });

    it('should have generated the API documentation page', () => {
      const filePath = path.join(distPath, 'api', 'index.html');
      expect(fs.existsSync(filePath)).toBe(true);
    });
  });

  describe('OpenGraph Social Cards', () => {
    it('should generate PNG OG cards and reference them in blog and recipe HTML', () => {
      const blogSlug = '2026/01/06/wordpress-to-hugo-to-astro';
      const blogPng = path.join(distPath, 'open-graph', 'blog', `${blogSlug}.png`);
      const blogHtmlPath = path.join(distPath, 'blog', blogSlug, 'index.html');
      expect(fs.existsSync(blogPng)).toBe(true);
      expect(fs.statSync(blogPng).size).toBeGreaterThan(5000);
      const blogHtml = fs.readFileSync(blogHtmlPath, 'utf-8');
      const expectedBlogOgUrl = `https://eddiewelker.com/open-graph/blog/${blogSlug}.png`;
      expect(blogHtml).toContain(`<meta property="og:image" content="${expectedBlogOgUrl}"`);
      expect(blogHtml).toContain(`<meta name="twitter:image" content="${expectedBlogOgUrl}"`);

      const recipeSlug = 'instant_pot_chili';
      const recipePng = path.join(distPath, 'open-graph', 'recipes', `${recipeSlug}.png`);
      const recipeHtmlPath = path.join(distPath, 'recipes', recipeSlug, 'index.html');
      expect(fs.existsSync(recipePng)).toBe(true);
      expect(fs.statSync(recipePng).size).toBeGreaterThan(5000);
      const recipeHtml = fs.readFileSync(recipeHtmlPath, 'utf-8');
      const expectedRecipeOgUrl = `https://eddiewelker.com/open-graph/recipes/${recipeSlug}.png`;
      expect(recipeHtml).toContain(`<meta property="og:image" content="${expectedRecipeOgUrl}"`);
      expect(recipeHtml).toContain(`<meta name="twitter:image" content="${expectedRecipeOgUrl}"`);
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
    });

    it('should have valid gas.json', () => {
      const filePath = path.join(distPath, 'data', 'gas.json');
      expect(fs.existsSync(filePath)).toBe(true);

      const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      expect(data).toHaveProperty('md');
      expect(data).toHaveProperty('ny');
      expect(data).toHaveProperty('ma');
      expect(Array.isArray(data.md)).toBe(true);
      expect(Array.isArray(data.ny)).toBe(true);
      expect(Array.isArray(data.ma)).toBe(true);
    });
  });
});
