import fs from 'node:fs';
import { chromium, defineConfig, devices } from '@playwright/test';

const useSystemChrome = !process.env.CI && !fs.existsSync(chromium.executablePath());

export default defineConfig({
  testDir: './tests',
  testMatch: [
    '**/error-pages.spec.ts',
    '**/homepage.spec.mjs',
    '**/e2e/gas.spec.ts',
    '**/e2e/media.spec.ts',
    '**/e2e/recipe-print.spec.ts',
  ],
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:4321' },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(useSystemChrome ? { channel: 'chrome' } : {}),
      },
    },
  ],
  webServer: {
    command: 'npx astro preview --ignore-lock --host 127.0.0.1 --port 4321',
    url: 'http://127.0.0.1:4321',
    reuseExistingServer: !process.env.CI,
  },
});
