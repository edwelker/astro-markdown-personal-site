import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { SITE } from '../../src/consts';
import { hasAmazonLink } from '../../src/lib/amazon-affiliate.mjs';

const clientDist = path.join(process.cwd(), 'dist', 'client');
const distPath = fs.existsSync(clientDist) ? clientDist : path.join(process.cwd(), 'dist');
const blogDistPath = path.join(distPath, 'blog');
const distExists = fs.existsSync(blogDistPath);

function getHtmlFiles(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...getHtmlFiles(fullPath));
    } else if (entry.name.endsWith('.html')) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function countSourceBlogPostsWithAmazonLinks(): number {
  const blogSrcDir = path.join(process.cwd(), 'src', 'content', 'blog');
  const walk = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else if (entry.name.endsWith('.md') || entry.name.endsWith('.mdx')) out.push(full);
    }
    return out;
  };
  return walk(blogSrcDir).filter((file) => {
    const { content } = matter(fs.readFileSync(file, 'utf-8'));
    return hasAmazonLink(content);
  }).length;
}

function extractSection(html: string, tagName: string): string {
  const match = html.match(new RegExp(`<${tagName}\\b[^>]*>[\\s\\S]*?</${tagName}>`, 'i'));
  return match ? match[0] : '';
}

describe.skipIf(!distExists)('Built Amazon Affiliate Artifacts', () => {
  const allHtml = distExists ? getHtmlFiles(distPath) : [];
  const allBlogHtml = distExists
    ? getHtmlFiles(blogDistPath).filter(
        (file) => path.relative(blogDistPath, file) !== 'index.html'
      )
    : [];
  const disclosureText = 'As an Amazon Associate I earn from qualifying purchases.';

  it('tags every Amazon link in built blog posts and matches source post count with per-page disclosure', () => {
    // Guards against: untagged Amazon links, missing rel=sponsored/noopener, footer disclosure leaks,
    // or disclosure count drifting from actual Amazon-linked Markdown posts.
    const expectedCount = countSourceBlogPostsWithAmazonLinks();
    expect(expectedCount).toBeGreaterThan(0);

    let postsWithAmazonLinks = 0;

    for (const file of allBlogHtml) {
      const html = fs.readFileSync(file, 'utf-8');
      const relPath = path.relative(distPath, file);
      const anchorMatches = [
        ...html.matchAll(/<a\b[^>]*href=["']([^"']*amazon\.com[^"']*)["'][^>]*>/gi),
      ];
      const mainHtml = extractSection(html, 'main');
      const footerHtml = extractSection(html, 'footer');

      expect(footerHtml, `Unexpected disclosure in <footer> of ${relPath}`).not.toContain(
        disclosureText
      );

      if (anchorMatches.length > 0) {
        postsWithAmazonLinks += 1;
        for (const match of anchorMatches) {
          const fullTag = match[0];
          const href = match[1];
          expect(href, `Missing tag in ${relPath}`).toContain(`tag=${SITE.AMAZON_ASSOCIATES_TAG}`);
          expect(href, `Unexpected third-party tag in ${relPath}`).not.toContain(
            'davidflanagancom'
          );
          expect(fullTag, `Missing rel="sponsored" in ${relPath}`).toMatch(
            /\brel=["'][^"']*\bsponsored\b/i
          );
          expect(fullTag, `Missing rel="noopener" in ${relPath}`).toMatch(
            /\brel=["'][^"']*\bnoopener\b/i
          );
        }
        expect(mainHtml, `Missing per-page disclosure in <main> of ${relPath}`).toContain(
          disclosureText
        );
      } else {
        expect(mainHtml, `Unexpected disclosure in <main> of ${relPath}`).not.toContain(
          disclosureText
        );
      }
    }

    expect(postsWithAmazonLinks).toBe(expectedCount);
  });

  it('never leaks Amazon Associates disclosure onto non-blog pages without Amazon links', () => {
    // Guards against: global layout or footer accidentally rendering the Amazon disclosure on every page.
    const blogSet = new Set(allBlogHtml);
    const leaks: string[] = [];

    for (const file of allHtml) {
      if (blogSet.has(file)) continue;
      const html = fs.readFileSync(file, 'utf-8');
      const relPath = path.relative(distPath, file);
      const hasAmazonAnchor = /<a\b[^>]*href=["'][^"']*amazon\.com[^"']*["'][^>]*>/i.test(html);

      if (extractSection(html, 'footer').includes(disclosureText)) {
        leaks.push(`${relPath}: footer contains disclosure`);
      }
      if (!hasAmazonAnchor && extractSection(html, 'main').includes(disclosureText)) {
        leaks.push(`${relPath}: main contains disclosure without Amazon links`);
      }
    }

    expect(leaks).toEqual([]);
  });
});
