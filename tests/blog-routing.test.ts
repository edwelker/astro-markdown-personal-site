import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { getPostHref } from '../src/lib/blog';

const BLOG_PATH = path.resolve(process.cwd(), 'src/content/blog');

function getBlogFiles(dir: string, baseDir: string = dir): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...getBlogFiles(fullPath, baseDir));
    } else if (entry.name.endsWith('.md') || entry.name.endsWith('.mdx')) {
      results.push(path.relative(baseDir, fullPath));
    }
  }
  return results.sort();
}

describe('Blog Routing Engine', () => {
  it('generates valid /blog/YYYY/MM/DD/slug/ URLs for every blog post', () => {
    // Guards against: any blog post lacking a valid dated slug or getPostHref() producing malformed URLs.
    const files = getBlogFiles(BLOG_PATH);
    expect(files.length).toBeGreaterThan(0);

    const seen = new Set<string>();
    for (const file of files) {
      const raw = fs.readFileSync(path.join(BLOG_PATH, file), 'utf-8');
      const { data } = matter(raw);
      const id = file.replace(/\.(md|mdx)$/i, '');
      const href = getPostHref({ id, data });

      expect(href, `Unexpected href for ${file}`).toBe(`/blog/${data.slug || id}/`);
      expect(href, `Invalid dated route for ${file}`).toMatch(
        /^\/blog\/\d{4}\/\d{2}\/\d{2}\/.+\/$/
      );
      expect(seen.has(href), `Duplicate blog route: ${href}`).toBe(false);
      seen.add(href);
    }
  });
});
