import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

function collectAstroFiles(dir) {
  const results = [];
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

describe('Sports Page Link Integrity', () => {
  it('should not use decodeHtmlEntities inside href attributes in any Astro template', () => {
    // Guards against: passing URLs through decodeHtmlEntities() in href={...} across any page or component,
    // which corrupts query strings / entity-like substrings in external feed URLs.
    const srcRoot = path.resolve(process.cwd(), 'src');
    const astroFiles = collectAstroFiles(srcRoot);
    expect(astroFiles.length).toBeGreaterThan(0);

    const badHrefRegex = /href\s*=\s*\{[^}]*decodeHtmlEntities\s*\(/g;
    const violations = [];

    for (const filePath of astroFiles) {
      const content = fs.readFileSync(filePath, 'utf-8');
      if (badHrefRegex.test(content)) {
        violations.push(path.relative(process.cwd(), filePath));
      }
      badHrefRegex.lastIndex = 0;
    }

    expect(
      violations,
      'Found decodeHtmlEntities(...) inside an href attribute. Pass the raw URL directly.'
    ).toEqual([]);
  });
});
