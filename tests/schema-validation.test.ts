import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { z } from 'astro/zod';

vi.mock('astro:content', () => ({
  defineCollection: (config: any) => config,
  z,
}));

vi.mock('astro/loaders', () => ({
  glob: (opts: any) => ({ name: 'glob-loader', ...opts }),
}));

import { collections } from '../src/content.config';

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

const mockImage = () => z.any();

describe('Content Collection Schema Audit', () => {
  for (const [name, col] of Object.entries(collections) as [string, any][]) {
    const baseDir = path.resolve(process.cwd(), col.loader.base);
    const files = getFilesRecursively(baseDir);
    const schema = typeof col.schema === 'function' ? col.schema({ image: mockImage }) : col.schema;

    describe(`Collection: ${name}`, () => {
      it('has content files to audit', () => {
        expect(files.length).toBeGreaterThan(0);
      });

      it.each(files)('validates schema for %s', (file) => {
        const { data } = matter(fs.readFileSync(path.join(baseDir, file), 'utf-8'));
        schema.parse(data);
      });
    });
  }
});
