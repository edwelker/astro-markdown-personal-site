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

const allEntries = (Object.entries(collections) as [string, any][]).flatMap(([name, col]) => {
  const baseDir = path.resolve(process.cwd(), col.loader.base);
  return getFilesRecursively(baseDir).map((file) => ({
    label: `${name}/${file}`,
    fullPath: path.join(baseDir, file),
  }));
});

describe('SEO Metadata Readiness', () => {
  it.each(allEntries)('checking metadata for: $label', ({ label, fullPath }) => {
    const { data, content } = matter(fs.readFileSync(fullPath, 'utf-8'));

    // Fallback Logic: Frontmatter description OR first 160 chars of body
    const description =
      data.description ||
      content
        .replace(/[#*`\[\]]/g, '')
        .trim()
        .slice(0, 160);

    expect(description, `File ${label} has no description and no body content.`).toBeDefined();
    expect(description.length).toBeGreaterThan(10);
  });
});
