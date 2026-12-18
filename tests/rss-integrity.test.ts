import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { z } from 'zod';
import { getPostHref } from '../src/lib/blog';

function getContentFiles(dir: string, baseDir: string = dir): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...getContentFiles(fullPath, baseDir));
    } else if (entry.name.endsWith('.md') || entry.name.endsWith('.mdx')) {
      results.push(path.relative(baseDir, fullPath));
    }
  }
  return results.sort();
}

vi.mock('astro/loaders', () => ({
  glob: (opts: {
    base: string;
    generateId?: (args: { entry: string; data: Record<string, unknown> }) => string;
  }) => ({
    name: 'glob-loader',
    ...opts,
  }),
}));

vi.mock('astro:content', () => {
  return {
    defineCollection: (config: Record<string, unknown>) => config,
    z,
    getCollection: async (
      name: string,
      filter?: (entry: { id: string; data: Record<string, unknown> }) => boolean
    ) => {
      const { collections } = await import('../src/content.config');
      const col = (collections as Record<string, any>)[name];
      if (!col) throw new Error(`Unknown collection: ${name}`);
      const baseDir = path.resolve(process.cwd(), col.loader.base);
      const files = getContentFiles(baseDir);

      const schema =
        typeof col.schema === 'function' ? col.schema({ image: () => z.any() }) : col.schema;
      const entries = files.map((file) => {
        const { data } = matter(fs.readFileSync(path.join(baseDir, file), 'utf-8'));
        const parsed = schema.parse(data);
        const id = col.loader.generateId
          ? col.loader.generateId({ entry: file, data: parsed })
          : file.replace(/\.(md|mdx)$/i, '');
        return { id, data: parsed };
      });

      return filter ? entries.filter(filter) : entries;
    },
  };
});

import { collections } from '../src/content.config';
import { GET as getRss } from '../src/pages/rss.xml';

describe('RSS Feed Content Integrity', () => {
  it('generates valid RSS links for every published entry across all configured collections', async () => {
    // Guards against: RSS link format drifting from real routes (e.g. missing /blog/ prefix),
    // drafts leaking into rss.xml, or dead/hardcoded collection directories.
    const collectionNames = Object.keys(collections);
    expect(collectionNames.length).toBeGreaterThan(0);

    const response = await getRss({ site: new URL('https://eddiewelker.com') });
    expect(response.status).toBe(200);
    const xml = await response.text();

    const links = [...xml.matchAll(/<link>(.*?)<\/link>/g)]
      .map((m) => m[1])
      .filter((href) => href !== 'https://eddiewelker.com/' && href !== 'https://eddiewelker.com');

    let expectedPublishedCount = 0;
    const draftUrls: string[] = [];

    for (const name of collectionNames) {
      const col = (collections as Record<string, any>)[name];
      const baseDir = path.resolve(process.cwd(), col.loader.base);
      expect(fs.existsSync(baseDir), `Collection base dir missing: ${baseDir}`).toBe(true);

      const files = getContentFiles(baseDir);
      expect(files.length, `Collection ${name} should have content files`).toBeGreaterThan(0);

      for (const file of files) {
        const { data } = matter(fs.readFileSync(path.join(baseDir, file), 'utf-8'));
        const id = col.loader.generateId
          ? col.loader.generateId({ entry: file, data })
          : file.replace(/\.(md|mdx)$/i, '');
        const expectedPath = name === 'blog' ? getPostHref({ id, data }) : `/${name}/${id}/`;
        const expectedUrl = `https://eddiewelker.com${expectedPath}`;

        if (data.draft) {
          draftUrls.push(expectedUrl);
          continue;
        }

        expectedPublishedCount++;
        if (name === 'blog') {
          expect(expectedPath).toMatch(/^\/blog\/\d{4}\/\d{2}\/\d{2}\//);
        } else {
          expect(expectedPath).toMatch(new RegExp(`^/${name}/[a-zA-Z0-9._\\-/]+/$`));
        }
        expect(links, `Missing published ${name} item in RSS: ${expectedUrl}`).toContain(
          expectedUrl
        );
      }
    }

    expect(links.length).toBe(expectedPublishedCount);
    for (const draftUrl of draftUrls) {
      expect(links, `Draft leaked into RSS: ${draftUrl}`).not.toContain(draftUrl);
    }
  });
});
