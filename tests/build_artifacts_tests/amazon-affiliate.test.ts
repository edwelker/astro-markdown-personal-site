import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { SITE } from '../../src/consts';

const clientDist = path.join(process.cwd(), 'dist', 'client');
const distPath = fs.existsSync(clientDist) ? clientDist : path.join(process.cwd(), 'dist');
const blogDistPath = path.join(distPath, 'blog');
const distExists = fs.existsSync(blogDistPath);

function getHtmlFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...getHtmlFiles(fullPath));
    } else if (entry.name === 'index.html') {
      results.push(fullPath);
    }
  }
  return results;
}

describe.skipIf(!distExists)('Built Blog Amazon Affiliate Artifacts', () => {
  const allBlogHtml = getHtmlFiles(blogDistPath).filter(
    (file) => path.relative(blogDistPath, file) !== 'index.html'
  );
  const disclosureText = 'As an Amazon Associate I earn from qualifying purchases.';

  it('tags every Amazon link in built blog posts and omits the italic disclosure', () => {
    let postsWithAmazonLinks = 0;

    for (const file of allBlogHtml) {
      const html = fs.readFileSync(file, 'utf-8');
      const relPath = path.relative(distPath, file);
      const anchorMatches = [...html.matchAll(/<a\b[^>]*href=["']([^"']*amazon\.com[^"']*)["'][^>]*>/gi)];

      if (anchorMatches.length > 0) {
        postsWithAmazonLinks += 1;
        for (const match of anchorMatches) {
          const fullTag = match[0];
          const href = match[1];
          expect(href, `Missing tag in ${relPath}`).toContain(`tag=${SITE.AMAZON_ASSOCIATES_TAG}`);
          expect(href, `Unexpected third-party tag in ${relPath}`).not.toContain('davidflanagancom');
          expect(fullTag, `Missing rel="sponsored" in ${relPath}`).toMatch(/\brel=["'][^"']*\bsponsored\b/i);
          expect(fullTag, `Missing rel="noopener" in ${relPath}`).toMatch(/\brel=["'][^"']*\bnoopener\b/i);
        }
      }

      expect(html, `Unexpected disclosure in ${relPath}`).not.toContain(disclosureText);
    }

    expect(postsWithAmazonLinks).toBeGreaterThanOrEqual(15);
  });

  it('rewrote David Flanagan book link to eddwelsblo-20', () => {
    const file = path.join(
      blogDistPath,
      '2008',
      '05',
      '23',
      'getting-a-button-elements-value-attribute-not-innerhtml-in-ie',
      'index.html'
    );
    expect(fs.existsSync(file)).toBe(true);
    const html = fs.readFileSync(file, 'utf-8');
    expect(html).toContain(`https://www.amazon.com/dp/0596101996?tag=${SITE.AMAZON_ASSOCIATES_TAG}`);
    expect(html).not.toContain('davidflanagancom');
    expect(html).not.toContain(disclosureText);
  });

  it('built bassi_rachel draft without Amazon disclosure and with RoadLink + ZFC updates', () => {
    const file = path.join(blogDistPath, '2026', '11', '28', 'bassi_rachel', 'index.html');
    expect(fs.existsSync(file)).toBe(true);
    const html = fs.readFileSync(file, 'utf-8');
    expect(html).not.toContain(disclosureText);
    expect(html).toContain('unlikely to go with the RoadLink');
    expect(html).toContain(
      'https://zerofrictioncycling.com.au/chain-efficiency-wear-life-data-consolidated/'
    );
  });
});
