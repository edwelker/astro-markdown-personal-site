import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

function collectAstroFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectAstroFiles(fullPath));
    } else if (entry.name.endsWith('.astro')) {
      results.push(fullPath);
    }
  }
  return results;
}

describe('BlogItem Usage Consistency', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');
  const astroFiles = [
    ...collectAstroFiles(path.join(srcRoot, 'pages')),
    ...collectAstroFiles(path.join(srcRoot, 'components')),
    ...collectAstroFiles(path.join(srcRoot, 'templates')),
  ].sort();

  const importRegex =
    /import\s+BlogItem\s+from\s+["'](?:@components\/|\.\.?\/.*)BlogItem\.astro["']/;
  const usageRegex = /<BlogItem\b/;

  it('discovers all callers of BlogItem and keeps imports and template usages in sync', () => {
    // Guards against: orphaned BlogItem imports, missing imports where <BlogItem /> is rendered,
    // or hardcoded caller lists silently drifting when pages are added or removed.
    const filesImporting = [];
    const filesRendering = [];

    for (const fullPath of astroFiles) {
      const relPath = path.relative(process.cwd(), fullPath);
      const content = fs.readFileSync(fullPath, 'utf-8');
      const hasImport = importRegex.test(content);
      const hasUsage = usageRegex.test(content);

      if (hasImport) filesImporting.push(relPath);
      if (hasUsage) filesRendering.push(relPath);
    }

    expect(filesImporting.length).toBeGreaterThan(0);
    expect(filesImporting).toEqual(filesRendering);
    expect(filesRendering).toContain('src/pages/blog/index.astro');
    expect(filesRendering).toContain('src/pages/drafts.astro');
    expect(filesRendering).toContain('src/components/TeaserBlogList.astro');
  });
});
