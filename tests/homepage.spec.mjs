import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import matter from 'gray-matter';
import { highlights } from '../src/data/highlights';

test.describe('Content Integrity', () => {
  test('Blog count matches non-draft files', async ({ page }) => {
    const blogDir = path.resolve('src/content/blog');
    function getFiles(dir) {
      let res = [];
      for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, f.name);
        if (f.isDirectory()) res.push(...getFiles(p));
        else if (f.name.endsWith('.md') || f.name.endsWith('.mdx')) res.push(p);
      }
      return res;
    }
    const files = getFiles(blogDir);

    const nonDrafts = files.filter((file) => {
      const { data } = matter(fs.readFileSync(file, 'utf-8'));
      return !data.draft;
    });

    await page.goto('/blog');
    const renderedPosts = page.locator('main ul li a, aside ul li a');
    await expect(renderedPosts).toHaveCount(nonDrafts.length);
  });

  test('Highlights full count matches highlights data', async ({ page }) => {
    await page.goto('/highlights');
    const renderedHighlights = page.locator(
      '[data-testid="highlights-section"] .highlights-grid > div'
    );
    await expect(renderedHighlights).toHaveCount(highlights.length);
  });

  test('Media teaser count on home', async ({ page }) => {
    await page.goto('/');
    const mediaSection = page.locator('[data-testid="media-section"]');
    const mediaItems = mediaSection.locator('a[target="_blank"]');
    await expect(mediaItems).toHaveCount(8);
  });

  test('Flickr widget renders photos or empty marker on home', async ({ page }) => {
    await page.goto('/');
    const flickr = page.locator('[data-testid="flickr-section"], [data-flickr-empty]');
    await expect(flickr.first()).toBeAttached();
  });
});
