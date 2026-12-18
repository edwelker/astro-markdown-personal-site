import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { z } from 'astro/zod';
import { getPostHref } from '../src/lib/blog';

vi.mock('astro:content', () => ({
  defineCollection: (config: any) => config,
  z,
}));

vi.mock('astro/loaders', () => ({
  glob: (opts: any) => ({ name: 'glob-loader', ...opts }),
}));

import { collections } from '../src/content.config';

const PUBLIC_PATH = path.resolve(process.cwd(), 'public');

function getFilesRecursively(dir: string, baseDir: string = dir): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...getFilesRecursively(fullPath, baseDir));
    } else if (entry.name.endsWith('.md') || entry.name.endsWith('.mdx')) {
      results.push(path.relative(baseDir, fullPath));
    }
  }
  return results.sort();
}

describe('Astro Master Route Manifest', () => {
  it('verifies unique, clean, collision-free routes across every configured collection', () => {
    // Guards against: duplicate routes, illegal uppercase/whitespace slugs, or public/ folder collisions
    // across both blog and recipe collections.
    const seenRoutes = new Set<string>();
    let totalVerified = 0;

    for (const [name, col] of Object.entries(collections) as [string, any][]) {
      const baseDir = path.resolve(process.cwd(), col.loader.base);
      const files = getFilesRecursively(baseDir);

      for (const file of files) {
        const { data } = matter(fs.readFileSync(path.join(baseDir, file), 'utf-8'));
        if (data.draft) continue;

        const id = col.loader.generateId
          ? col.loader.generateId({ entry: file, data })
          : file.replace(/\.(md|mdx)$/i, '');
        const fullPath = name === 'blog' ? getPostHref({ id, data }) : `/${name}/${id}/`;
        const routeParam = fullPath.replace(new RegExp(`^/${name}/`), '').replace(/\/$/, '');

        expect(
          seenRoutes.has(fullPath),
          `Duplicate Route: ${fullPath} (from ${name}/${file})`
        ).toBe(false);
        seenRoutes.add(fullPath);

        expect(routeParam, `Whitespace in route ${fullPath}`).not.toMatch(/\s/);
        expect(routeParam, `Uppercase in route ${fullPath}`).not.toMatch(/[A-Z]/);

        const publicConflictPath = path.join(PUBLIC_PATH, fullPath);
        expect(
          fs.existsSync(publicConflictPath),
          `Route Collision: Route ${fullPath} shadows a physical folder in public/`
        ).toBe(false);

        totalVerified++;
      }
    }

    expect(totalVerified).toBeGreaterThan(0);
  });
});
