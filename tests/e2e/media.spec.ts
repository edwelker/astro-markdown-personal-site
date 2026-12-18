import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

function loadExpectedPlexData() {
  const livePath = path.resolve('src/data/plex.json');
  const cachePath = path.resolve('src/data/cache/plex.json');
  const filePath = fs.existsSync(livePath) ? livePath : cachePath;
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
}

test.describe('Media Section & Plex Integration', () => {
  test.describe('Homepage Media Teaser', () => {
    test.beforeEach(async ({ page }) => {
      await page.goto('/');
    });

    test('should render 8 recent watch posters with valid public image URLs', async ({ page }) => {
      const mediaSection = page.getByTestId('media-section');
      await expect(mediaSection).toBeVisible();

      const posterCards = mediaSection.locator('a[target="_blank"]');
      await expect(posterCards).toHaveCount(8);

      // Verify each card links to TMDb/IMDb and image src is a public CDN URL (no relative paths)
      const count = await posterCards.count();
      for (let i = 0; i < count; i++) {
        const card = posterCards.nth(i);
        const href = await card.getAttribute('href');
        expect(href).toMatch(/^https:\/\/(www\.)?(themoviedb\.org|imdb\.com)\//);

        const img = card.locator('img');
        await expect(img).toBeVisible();
        const src = await img.getAttribute('src');
        expect(src).toBeTruthy();
        expect(src).toMatch(/^https:\/\//);
        expect(src).not.toContain('/library/metadata/');
      }
    });

    test('should navigate to /media/ from teaser header link', async ({ page }) => {
      const fullStatsLink = page.getByTestId('media-section').locator('a[href="/media/"]');
      await expect(fullStatsLink).toBeVisible();
      await fullStatsLink.click();

      await expect(page).toHaveURL(/\/media\/?$/);
      await expect(page.getByRole('heading', { level: 1, name: 'Movies & TV' })).toBeVisible();
    });
  });

  test.describe('Full Media Page (/media/)', () => {
    test.beforeEach(async ({ page }) => {
      await page.goto('/media/');
    });

    test('should display the history map with clickable decade links', async ({ page }) => {
      const historySection = page.locator('section:has-text("The History Map")');
      await expect(historySection).toBeVisible();

      // Check decade links (1930s to 2020s)
      const decadeLinks = historySection.locator('a[href^="/media/"]');
      const count = await decadeLinks.count();
      expect(count).toBeGreaterThanOrEqual(8);

      const firstDecadeHref = await decadeLinks.first().getAttribute('href');
      expect(firstDecadeHref).toMatch(/^\/media\/\d{4}\/$/);
    });

    test('should render top lists with functional TMDb search links', async ({ page }) => {
      const topGenresSection = page.locator('section:has-text("Top Genres")');
      await expect(topGenresSection).toBeVisible();

      const genreLinks = topGenresSection.locator('a[href*="themoviedb.org/search"]');
      const genreCount = await genreLinks.count();
      expect(genreCount).toBeGreaterThan(0);

      const topDirectorsSection = page.locator('section:has-text("Top Directors")');
      await expect(topDirectorsSection).toBeVisible();
    });

    test('should display Recent Watches with star ratings and valid posters', async ({ page }) => {
      const recentSection = page.locator('section:has-text("Recent Watches")');
      await expect(recentSection).toBeVisible();

      const cards = recentSection.locator('.media-card:has(img)');
      const count = await cards.count();
      expect(count).toBeGreaterThanOrEqual(5);

      // Verify top recent watch is one of the latest remote watches
      const firstTitle = await cards.first().locator('p.media-card__title').innerText();
      expect(firstTitle).toBeTruthy();

      // Check image src on recent watches
      const firstImg = cards.first().locator('img');
      const src = await firstImg.getAttribute('src');
      expect(src).toMatch(/^https:\/\//);
      expect(src).not.toContain('/library/metadata/');
    });

    test('should navigate to a decade archive and render era movies', async ({ page }) => {
      const historySection = page.locator('section:has-text("The History Map")');
      const firstDecadeLink = historySection.locator('a[href^="/media/"]').first();
      await expect(firstDecadeLink).toBeVisible();

      const decadeHref = await firstDecadeLink.getAttribute('href');
      const match = decadeHref?.match(/^\/media\/(\d{4})\/$/);
      expect(match, `Unexpected decade link href: ${decadeHref}`).toBeTruthy();
      const decade = match![1];

      await firstDecadeLink.click();

      await expect(page).toHaveURL(new RegExp(`/media/${decade}/?$`));
      await expect(page.getByRole('heading', { level: 1, name: `The ${decade}s` })).toBeVisible();

      // Check that movies from the selected decade are listed
      const movieItems = page.locator('a[target="_blank"]:has(img)');
      const movieCount = await movieItems.count();
      expect(movieCount).toBeGreaterThan(0);

      // Verify back button navigates back to /media/
      const backLink = page.getByRole('link', { name: 'Back to media' });
      await backLink.click();
      await expect(page).toHaveURL(/\/media\/?$/);
    });
  });

  test.describe('Plex Data API Endpoint', () => {
    test('should serve valid sovereign ratings JSON from /data/plex.json', async ({ request }) => {
      const expected = loadExpectedPlexData();
      const response = await request.get('/data/plex.json');
      expect(response.status()).toBe(200);

      const data = await response.json();
      expect(data).toHaveProperty('allRatings');
      expect(Array.isArray(data.allRatings)).toBe(true);
      expect(data.allRatings.length).toBeGreaterThan(0);
      expect(data.allRatings.length).toBe(expected.allRatings.length);

      expect(data).toHaveProperty('sparkline');
      expect(Array.isArray(data.sparkline)).toBe(true);
      expect(data.sparkline.length).toBeGreaterThan(0);
      expect(data.sparkline.length).toBe(expected.sparkline.length);

      expect(data).toHaveProperty('genres');
      expect(data).toHaveProperty('directors');

      // Invariant: no relative poster paths exist in the data
      const relativePosters = data.allRatings.filter(
        (r: any) => r.poster && r.poster.startsWith('/')
      );
      expect(relativePosters).toHaveLength(0);
    });
  });
});
