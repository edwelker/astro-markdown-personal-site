import fs from 'node:fs';
import path from 'node:path';

export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
export const INDEXNOW_BATCH_SIZE = 10_000;

const GLOBAL_PREFIXES = ['src/layouts/', 'src/styles/'];
const GLOBAL_FILES = new Set([
  'src/consts.ts',
  'src/lib/nav-links.ts',
  'src/lib/schema.ts',
  'src/lib/amazon-affiliate.mjs',
  'src/lib/markdown-plugins.mjs',
  'src/components/Head.astro',
  'src/components/Header.astro',
  'src/components/Footer.astro',
  'src/components/SEOMetadata.astro',
  'src/components/Analytics.astro',
  'src/components/NavigationMenu.astro',
  'src/components/PageFind.astro',
  'src/components/SiteLinks.astro',
  'src/components/Link.astro',
  'src/components/Icon.astro',
  'src/components/Container.astro',
]);

/**
 * Find the single IndexNow verification key file (`public/<hex>.txt`) and return its key.
 */
export function loadIndexNowKey(publicDir = path.resolve('public')) {
  const entries = fs.readdirSync(publicDir, { withFileTypes: true });
  const keyFiles = entries
    .filter((entry) => entry.isFile() && /^[a-f0-9]{8,128}\.txt$/i.test(entry.name))
    .map((entry) => entry.name);

  if (keyFiles.length !== 1) {
    throw new Error(
      `Expected exactly 1 IndexNow key file in ${publicDir}, found ${keyFiles.length}: ${keyFiles.join(', ')}`
    );
  }

  const filename = keyFiles[0];
  const expectedKey = filename.replace(/\.txt$/i, '');
  const content = fs.readFileSync(path.join(publicDir, filename), 'utf-8').trim();

  if (content !== expectedKey) {
    throw new Error(`IndexNow key file ${filename} content does not match filename`);
  }

  return expectedKey;
}

/**
 * Parse canonical `<loc>` URLs from a sitemap XML string, preserving trailing slashes.
 */
export function parseSitemapUrls(xml) {
  const urls = [];
  const seen = new Set();
  for (const match of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const url = match[1].trim();
    if (url && !seen.has(url)) {
      seen.add(url);
      urls.push(url);
    }
  }
  return urls;
}

function getPathname(url) {
  return new URL(url).pathname;
}

function addExactPath(targetPath, byPath, out) {
  const url = byPath.get(targetPath);
  if (url) out.add(url);
}

function addPrefixPaths(prefix, sitemapUrls, out) {
  for (const url of sitemapUrls) {
    const pathname = getPathname(url);
    if (pathname === prefix || pathname.startsWith(prefix)) {
      out.add(url);
    }
  }
}

function extractSlugFromContentPath(filePath, collection) {
  const prefix = `src/content/${collection}/`;
  if (!filePath.startsWith(prefix)) return null;
  const rel = filePath.slice(prefix.length);
  const parts = rel.split('/');
  if (parts.length === 1) {
    if (!/\.(md|mdx)$/i.test(parts[0])) return null;
    return parts[0].replace(/\.(md|mdx)$/i, '');
  }
  return parts[0];
}

/**
 * Map a list of git-changed repository file paths to the canonical URLs in `sitemapUrls`
 * that were actually affected. Drafts, private routes (/dash/, /drafts/), and non-content
 * files (tests/, scripts/, ops/, workflows) are excluded automatically.
 */
export function resolveChangedUrls(changedFiles, sitemapUrls) {
  if (!changedFiles.length || !sitemapUrls.length) return [];

  const byPath = new Map(sitemapUrls.map((url) => [getPathname(url), url]));
  const matched = new Set();

  for (const rawFile of changedFiles) {
    const file = rawFile.replace(/\\/g, '/').replace(/^\.\//, '');

    if (GLOBAL_FILES.has(file) || GLOBAL_PREFIXES.some((prefix) => file.startsWith(prefix))) {
      return [...sitemapUrls];
    }

    // Blog content (flat or nested directory, including co-located images)
    if (file.startsWith('src/content/blog/')) {
      const slug = extractSlugFromContentPath(file, 'blog');
      if (slug) {
        const suffix = `/${slug}/`;
        let matchedPost = false;
        for (const url of sitemapUrls) {
          const pathname = getPathname(url);
          if (pathname.startsWith('/blog/') && pathname.endsWith(suffix)) {
            matched.add(url);
            matchedPost = true;
          }
        }
        if (matchedPost) {
          addExactPath('/blog/', byPath, matched);
          addExactPath('/', byPath, matched);
        }
      }
      continue;
    }

    // Recipe content (flat or nested directory)
    if (file.startsWith('src/content/recipes/')) {
      const slug = extractSlugFromContentPath(file, 'recipes');
      if (slug) {
        const target = `/recipes/${slug}/`;
        if (byPath.has(target)) {
          addExactPath(target, byPath, matched);
          addExactPath('/recipes/', byPath, matched);
          addExactPath('/', byPath, matched);
        }
      }
      continue;
    }

    // Direct page routes in src/pages/
    if (file.startsWith('src/pages/') && /\.(astro|md|mdx)$/i.test(file)) {
      const rel = file
        .slice('src/pages/'.length)
        .replace(/\.(astro|md|mdx)$/i, '')
        .replace(/(^|\/)index$/, '');
      const routePath = rel ? `/${rel}/` : '/';
      addExactPath(routePath, byPath, matched);
      continue;
    }

    // Section templates
    if (file === 'src/templates/BlogPostItem.astro' || file === 'src/lib/blog.ts') {
      addPrefixPaths('/blog/', sitemapUrls, matched);
      addExactPath('/', byPath, matched);
      continue;
    }
    if (
      file === 'src/templates/RecipeItem.astro' ||
      file === 'src/lib/recipe.ts' ||
      file.startsWith('src/components/Recipe')
    ) {
      addPrefixPaths('/recipes/', sitemapUrls, matched);
      addExactPath('/', byPath, matched);
      continue;
    }
    if (
      file === 'src/templates/GasRegionItem.astro' ||
      file.startsWith('src/lib/gas-') ||
      file === 'src/data/cache/gas.json'
    ) {
      addPrefixPaths('/gas/', sitemapUrls, matched);
      continue;
    }
    if (
      file === 'src/templates/MediaDecadeItem.astro' ||
      file.startsWith('src/components/media/') ||
      file === 'src/components/Plex.astro' ||
      file === 'src/lib/media-logic.ts' ||
      file === 'src/data/cache/plex.json'
    ) {
      addPrefixPaths('/media/', sitemapUrls, matched);
      addExactPath('/', byPath, matched);
      continue;
    }
    if (file.startsWith('src/components/sports/') || file.startsWith('src/lib/sports/')) {
      addExactPath('/sports/', byPath, matched);
      continue;
    }
    if (
      file === 'src/lib/music-stats.ts' ||
      file === 'src/components/MusicList.astro' ||
      file === 'src/components/MusicStats.astro' ||
      file === 'src/components/AlbumGrid.astro' ||
      file === 'src/data/cache/music.json'
    ) {
      addExactPath('/music/', byPath, matched);
      addExactPath('/', byPath, matched);
      continue;
    }
    if (
      file === 'src/data/highlights.ts' ||
      file === 'src/lib/highlights.ts' ||
      file.startsWith('src/components/Highlight')
    ) {
      addExactPath('/highlights/', byPath, matched);
      addExactPath('/', byPath, matched);
      continue;
    }
    if (
      file.startsWith('src/components/Blog') ||
      file === 'src/components/PostNavigation.astro' ||
      file === 'src/components/TableOfContents.astro' ||
      file === 'src/components/TableOfContentsHeading.astro'
    ) {
      addPrefixPaths('/blog/', sitemapUrls, matched);
      addExactPath('/', byPath, matched);
      continue;
    }
    if (
      file === 'src/components/CyclingStats.astro' ||
      file === 'src/components/ActivitySparkline.astro' ||
      file === 'src/components/Flickr.astro' ||
      file === 'src/components/MediaTeaser.astro' ||
      file === 'src/components/TeaserBlogList.astro' ||
      file === 'src/lib/activity.ts' ||
      file === 'src/lib/activity-sparkline.ts' ||
      file === 'src/data/cache/cycling.json' ||
      file === 'src/data/cache/flickr-photos.json'
    ) {
      addExactPath('/', byPath, matched);
      continue;
    }
  }

  return sitemapUrls.filter((url) => matched.has(url));
}

/**
 * Build an IndexNow JSON payload, verifying every URL belongs to `siteUrl`'s host.
 */
export function buildIndexNowPayload({ siteUrl, key, urls }) {
  if (!key) throw new Error('Missing IndexNow key');
  const parsedSite = new URL(siteUrl);
  const origin = parsedSite.origin;

  const urlList = urls.map((raw) => {
    const parsed = new URL(raw);
    if (parsed.host !== parsedSite.host) {
      throw new Error(`URL host mismatch: ${raw} does not match ${parsedSite.host}`);
    }
    return parsed.toString();
  });

  return {
    host: parsedSite.host,
    key,
    keyLocation: `${origin}/${key}.txt`,
    urlList,
  };
}

function chunkArray(items, size) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/**
 * Submit canonical URLs to IndexNow in batches with retry on 429 and 5xx responses.
 */
export async function submitIndexNow({
  siteUrl,
  key,
  urls,
  endpoint = INDEXNOW_ENDPOINT,
  batchSize = INDEXNOW_BATCH_SIZE,
  retryAttempts = 3,
  retryBaseDelayMs = 1000,
  fetchImpl = globalThis.fetch,
  sleepImpl = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  logger = console,
}) {
  if (!urls.length) {
    return { ok: true, skipped: true, submittedCount: 0, batches: [] };
  }

  const batches = chunkArray(urls, batchSize);
  const results = [];

  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i];
    const payload = buildIndexNowPayload({ siteUrl, key, urls: batch });
    let lastStatus = 0;
    let lastError = null;
    let succeeded = false;

    for (let attempt = 1; attempt <= retryAttempts; attempt++) {
      try {
        const res = await fetchImpl(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
          body: JSON.stringify(payload),
        });
        lastStatus = res.status;

        if (res.ok) {
          succeeded = true;
          break;
        }

        const retryable = res.status === 429 || (res.status >= 500 && res.status < 600);
        if (!retryable || attempt === retryAttempts) {
          break;
        }

        const delay = retryBaseDelayMs * 2 ** (attempt - 1);
        logger.warn(
          `[indexnow] batch ${i + 1}/${batches.length} returned ${res.status}, retrying in ${delay}ms`
        );
        await sleepImpl(delay);
      } catch (err) {
        lastError = err;
        if (attempt === retryAttempts) break;
        const delay = retryBaseDelayMs * 2 ** (attempt - 1);
        logger.warn(
          `[indexnow] batch ${i + 1}/${batches.length} network error, retrying in ${delay}ms`
        );
        await sleepImpl(delay);
      }
    }

    results.push({
      batch: i + 1,
      count: batch.length,
      status: lastStatus,
      ok: succeeded,
      ...(lastError ? { error: lastError.message } : {}),
    });
  }

  const ok = results.every((r) => r.ok);
  const submittedCount = results.filter((r) => r.ok).reduce((sum, r) => sum + r.count, 0);
  return { ok, skipped: false, submittedCount, batches: results };
}
