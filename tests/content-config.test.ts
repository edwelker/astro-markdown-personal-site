import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

// Mock astro:content
vi.mock('astro:content', () => ({
  defineCollection: (config: any) => ({ ...config, _mocked: true }),
  z: z,
}));

vi.mock('astro/loaders', () => ({
  glob: (opts: any) => ({ name: 'glob-loader', ...opts }),
}));

import { collections } from '../src/content.config';

describe('Content Configuration', () => {
  it('registers every directory in src/content/ with a loader, schema, and existing base path', () => {
    // Guards against: adding a new src/content/<dir> without wiring it in src/content.config.ts,
    // or leaving a stale collection entry pointing to a nonexistent directory.
    const contentDirs = fs
      .readdirSync(path.resolve(process.cwd(), 'src/content'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();

    const configuredNames = Object.keys(collections).sort();
    expect(configuredNames).toEqual(contentDirs);

    for (const name of configuredNames) {
      const col = (collections as Record<string, any>)[name];
      expect(col.loader, `${name} missing loader`).toBeDefined();
      expect(col.schema, `${name} missing schema`).toBeDefined();
      expect(
        fs.existsSync(path.resolve(process.cwd(), col.loader.base)),
        `${name} loader.base missing: ${col.loader.base}`
      ).toBe(true);
    }
  });
});
