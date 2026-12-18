import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';

function collectMarkdownFiles(dir: string, baseDir: string = dir): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectMarkdownFiles(fullPath, baseDir));
    } else if (entry.name.endsWith('.md') || entry.name.endsWith('.mdx')) {
      results.push(path.relative(baseDir, fullPath));
    }
  }
  return results.sort();
}

describe('Recipe Routing', () => {
  const recipesDir = path.join(process.cwd(), 'src/content/recipes');
  const files = collectMarkdownFiles(recipesDir);

  it('generates valid unique /recipes/<slug>/ URLs and sortable dates for every recipe file', () => {
    // Guards against: malformed recipe slugs, duplicate routes, or invalid sorting dates in any .md/.mdx recipe.
    expect(files.length).toBeGreaterThan(0);

    const seenSlugs = new Set<string>();
    let publishedCount = 0;

    for (const file of files) {
      const content = fs.readFileSync(path.join(recipesDir, file), 'utf-8');
      const { data } = matter(content);
      const slug =
        typeof data.slug === 'string' && data.slug.trim()
          ? data.slug.trim()
          : file.replace(/\.(md|mdx)$/i, '');

      expect(seenSlugs.has(slug), `Duplicate recipe slug: ${slug} (${file})`).toBe(false);
      seenSlugs.add(slug);

      const url = `/recipes/${slug}/`;
      expect(url, `Invalid recipe URL for ${file}`).toMatch(/^\/recipes\/[a-z0-9._\-/]+\/$/);

      const date = new Date(data.date);
      expect(date, `Invalid date for ${file}`).toBeInstanceOf(Date);
      expect(Number.isNaN(date.valueOf()), `NaN date for ${file}`).toBe(false);

      if (!data.draft) publishedCount++;
    }

    expect(publishedCount).toBeGreaterThan(0);
  });
});
