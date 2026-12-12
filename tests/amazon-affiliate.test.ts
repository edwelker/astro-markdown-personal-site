import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  hasAmazonLink,
  isAmazonHost,
  tagAmazonUrl,
  addRelTokens,
  createAmazonAffiliatePlugin,
} from '../src/lib/amazon-affiliate.mjs';
import { SITE } from '../src/consts';

function getMarkdownFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...getMarkdownFiles(fullPath));
    } else if (entry.name.endsWith('.md') || entry.name.endsWith('.mdx')) {
      results.push(fullPath);
    }
  }
  return results;
}

describe('hasAmazonLink', () => {
  it('matches amazon.com and subdomains in markdown/text', () => {
    expect(hasAmazonLink('Check [this book](https://www.amazon.com/dp/0596101996)')).toBe(true);
    expect(hasAmazonLink('https://amazon.com/dp/0596101996')).toBe(true);
    expect(hasAmazonLink('https://smile.amazon.com/dp/0596101996')).toBe(true);
  });

  it('rejects non-Amazon URLs and empty or non-string values', () => {
    expect(hasAmazonLink('https://notamazon.com/dp/0596101996')).toBe(false);
    expect(hasAmazonLink('https://example.com/amazon.com')).toBe(false);
    expect(hasAmazonLink('')).toBe(false);
    expect(hasAmazonLink(null)).toBe(false);
    expect(hasAmazonLink(undefined)).toBe(false);
  });
});

describe('isAmazonHost', () => {
  it('matches amazon.com and subdomains', () => {
    expect(isAmazonHost('amazon.com')).toBe(true);
    expect(isAmazonHost('www.amazon.com')).toBe(true);
    expect(isAmazonHost('smile.amazon.com')).toBe(true);
  });

  it('rejects lookalike and non-Amazon domains', () => {
    expect(isAmazonHost('notamazon.com')).toBe(false);
    expect(isAmazonHost('amazon.com.evil.com')).toBe(false);
    expect(isAmazonHost('example.com')).toBe(false);
  });
});

describe('tagAmazonUrl', () => {
  it('appends tag to bare amazon.com URLs', () => {
    expect(tagAmazonUrl('https://www.amazon.com/dp/0596101996', 'eddwelsblo-20')).toBe(
      'https://www.amazon.com/dp/0596101996?tag=eddwelsblo-20'
    );
    expect(tagAmazonUrl('https://amazon.com/dp/0596101996', 'eddwelsblo-20')).toBe(
      'https://amazon.com/dp/0596101996?tag=eddwelsblo-20'
    );
  });

  it('overwrites an existing third-party tag and preserves other params and hash', () => {
    expect(
      tagAmazonUrl(
        'https://www.amazon.com/dp/0596101996?tag=davidflanagancom&foo=1#customerReviews',
        'eddwelsblo-20'
      )
    ).toBe('https://www.amazon.com/dp/0596101996?tag=eddwelsblo-20&foo=1#customerReviews');
  });

  it('is idempotent when the target tag is already set', () => {
    const tagged = 'https://www.amazon.com/dp/0596101996?tag=eddwelsblo-20';
    expect(tagAmazonUrl(tagged, 'eddwelsblo-20')).toBe(tagged);
  });

  it('leaves non-Amazon, lookalike, relative, mailto, and invalid URLs untouched', () => {
    expect(tagAmazonUrl('https://example.com/book', 'eddwelsblo-20')).toBe(
      'https://example.com/book'
    );
    expect(tagAmazonUrl('https://notamazon.com/dp/123', 'eddwelsblo-20')).toBe(
      'https://notamazon.com/dp/123'
    );
    expect(tagAmazonUrl('/blog/2008/post/', 'eddwelsblo-20')).toBe('/blog/2008/post/');
    expect(tagAmazonUrl('mailto:test@example.com', 'eddwelsblo-20')).toBe(
      'mailto:test@example.com'
    );
    expect(tagAmazonUrl('not a valid url', 'eddwelsblo-20')).toBe('not a valid url');
  });

  it('returns href unchanged when tag is missing or href is non-string', () => {
    expect(tagAmazonUrl('https://www.amazon.com/dp/0596101996', '')).toBe(
      'https://www.amazon.com/dp/0596101996'
    );
    expect(tagAmazonUrl('https://www.amazon.com/dp/0596101996', undefined)).toBe(
      'https://www.amazon.com/dp/0596101996'
    );
    expect(tagAmazonUrl(null, 'eddwelsblo-20')).toBeNull();
  });
});

describe('addRelTokens', () => {
  it('handles undefined, string, and array rel values without duplicates', () => {
    expect(addRelTokens(undefined, ['sponsored', 'noopener'])).toEqual(['sponsored', 'noopener']);
    expect(addRelTokens('external', ['sponsored', 'noopener'])).toEqual([
      'external',
      'sponsored',
      'noopener',
    ]);
    expect(addRelTokens(['noopener', 'external'], ['sponsored', 'noopener'])).toEqual([
      'noopener',
      'external',
      'sponsored',
    ]);
  });
});

describe('createAmazonAffiliatePlugin', () => {
  const makeMockCtx = () => ({
    setProperty(node, key, value) {
      node.properties = node.properties || {};
      node.properties[key] = value;
    },
  });

  it('rewrites Amazon anchor elements via ctx.setProperty and preserves existing rel tokens', () => {
    const plugin = createAmazonAffiliatePlugin({ tag: 'eddwelsblo-20' });
    const ctx = makeMockCtx();

    expect(plugin.name).toBe('amazon-affiliate');
    expect(plugin.element.filter).toEqual(['a']);

    const amazonNode = {
      type: 'element',
      tagName: 'a',
      properties: { href: 'https://www.amazon.com/dp/0596101996', rel: ['noopener'] },
    };
    const stringRelNode = {
      type: 'element',
      tagName: 'a',
      properties: { href: 'https://www.amazon.com/dp/1847194141', rel: 'external' },
    };
    const nonAmazonNode = {
      type: 'element',
      tagName: 'a',
      properties: { href: 'https://davidflanagan.com/' },
    };

    plugin.element.visit(amazonNode, ctx);
    plugin.element.visit(stringRelNode, ctx);
    plugin.element.visit(nonAmazonNode, ctx);

    expect(amazonNode.properties.href).toBe(
      'https://www.amazon.com/dp/0596101996?tag=eddwelsblo-20'
    );
    expect(amazonNode.properties.rel).toBe('noopener sponsored');

    expect(stringRelNode.properties.href).toBe(
      'https://www.amazon.com/dp/1847194141?tag=eddwelsblo-20'
    );
    expect(stringRelNode.properties.rel).toBe('external sponsored noopener');

    expect(nonAmazonNode.properties.href).toBe('https://davidflanagan.com/');
    expect(nonAmazonNode.properties.rel).toBeUndefined();
  });

  it('is a no-op when tag is omitted', () => {
    const plugin = createAmazonAffiliatePlugin({});
    const ctx = makeMockCtx();
    const node = {
      type: 'element',
      tagName: 'a',
      properties: { href: 'https://www.amazon.com/dp/0596101996' },
    };

    plugin.element.visit(node, ctx);
    expect(node.properties.href).toBe('https://www.amazon.com/dp/0596101996');
    expect(node.properties.rel).toBeUndefined();
  });
});

describe('Blog Amazon link consistency', () => {
  const blogDir = path.join(process.cwd(), 'src', 'content', 'blog');
  const blogFiles = getMarkdownFiles(blogDir);

  it('configures SITE.AMAZON_ASSOCIATES_TAG globally', () => {
    expect(SITE.AMAZON_ASSOCIATES_TAG).toBe('eddwelsblo-20');
  });

  it('uses clean canonical /dp/<ASIN> Amazon URLs without hardcoded tags or legacy params', () => {
    const amazonUrls = [];
    for (const file of blogFiles) {
      const content = fs.readFileSync(file, 'utf-8');
      const matches = content.match(/https?:\/\/(?:[\w-]+\.)?amazon\.com[^\s)"'>]+/gi) || [];
      for (const url of matches) {
        amazonUrls.push({ file: path.relative(process.cwd(), file), url });
      }
    }

    expect(amazonUrls.length).toBeGreaterThan(20);

    for (const { file, url } of amazonUrls) {
      expect(url, `Expected canonical /dp/<ASIN> URL in ${file}`).toMatch(
        /^https:\/\/www\.amazon\.com\/dp\/[A-Z0-9]{10}$/
      );
      expect(url, `Unexpected hardcoded tag in ${file}`).not.toContain('tag=');
      expect(url, `Unexpected legacy /gp/product/ in ${file}`).not.toContain('/gp/product/');
      expect(url, `Unexpected davidflanagancom tag in ${file}`).not.toContain('davidflanagancom');
    }
  });

  it('does not contain duplicate manual Amazon Associate disclosures in blog Markdown', () => {
    for (const file of blogFiles) {
      const content = fs.readFileSync(file, 'utf-8');
      expect(
        content,
        `Remove manual disclosure in ${path.relative(process.cwd(), file)}; BlogPostItem.astro renders it`
      ).not.toContain('As an Amazon Associate I earn from qualifying purchases.');
    }
  });
});
