import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const astroConfig = fs.readFileSync(path.resolve('astro.config.mjs'), 'utf-8');
const injectedPrefixes = [...astroConfig.matchAll(/pattern:\s*'(\/[^/']+)\/\[/g)].map((m) => m[1]);

const missingRoutes = [
  '/this-page-does-not-exist-at-all',
  ...injectedPrefixes.map((prefix) => `${prefix}/this-route-does-not-exist-at-all/`),
];

test.describe('404 Page Integrity', () => {
  for (const route of missingRoutes) {
    test(`should show custom 404 page for ${route}`, async ({ page }) => {
      const response = await page.goto(route);
      expect(response?.status(), `${route} should return HTTP 404`).toBe(404);

      const heading = page.locator('h4').filter({ hasText: /404/ });
      await expect(heading).toBeVisible();

      const homeButton = page.getByRole('link', { name: 'Go to home page' });
      await expect(homeButton).toBeVisible();
      await expect(homeButton).toHaveAttribute('href', '/');
    });
  }
});
