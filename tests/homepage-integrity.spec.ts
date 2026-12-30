import { test, expect } from '@playwright/test';
import { SITE } from '../src/consts';

test.describe('Homepage Component & Data Integrity', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test.afterEach(async ({}, testInfo) => {
    if (testInfo.status !== testInfo.expectedStatus) {
      console.error('\n\x1b[31m%s\x1b[0m', '--------------------------------------------------');
      console.error('\x1b[33m%s\x1b[0m', '🚨 HOMEPAGE INTEGRITY FAILURE');
      console.error('\x1b[32m%s\x1b[0m', 'If YES, update baseline: npm run test:update');
      console.error('\x1b[31m%s\x1b[0m', '--------------------------------------------------\n');
    }
  });

  test('visual and count integrity check', async ({ page }) => {
    // 1. Blog Posts (from SITE.NUM_POSTS_ON_HOMEPAGE)
    await expect(page.locator('[data-testid="posts-section"] li')).toHaveCount(
      SITE.NUM_POSTS_ON_HOMEPAGE
    );

    // 1b. Recipes (from SITE.NUM_RECIPES_ON_HOMEPAGE)
    await expect(page.locator('[data-testid="recipes-section"] .recipe-tile')).toHaveCount(
      SITE.NUM_RECIPES_ON_HOMEPAGE
    );

    // 2. Flickr Photos (10)
    await expect(page.locator('[data-testid="flickr-section"] img')).toHaveCount(10);

    // 3. Media Teaser (Specifically target items inside the grid div)
    // This avoids picking up the "See All" link if it has a .group class
    const mediaItems = page.locator('[data-testid="media-section"] .media-teaser__grid a');
    await expect(mediaItems).toHaveCount(8);

    // 4. Visual Screenshot
    await expect(page).toHaveScreenshot({
      fullPage: true,
      maxDiffPixelRatio: 0.1,
      timeout: 15000,
    });
  });
});
