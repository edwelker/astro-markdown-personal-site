import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createSatteriMarkdownProcessor } from '@astrojs/markdown-satteri';
import { createAmazonAffiliatePlugin } from '../src/lib/amazon-affiliate.mjs';
import {
  slugifyHeading,
  createHeadingSlugger,
  isExternalHref,
  createExternalLinksPlugin,
  createHeadingAnchorsPlugin,
} from '../src/lib/markdown-plugins.mjs';
import { SITE } from '../src/consts';

describe('slugifyHeading and createHeadingSlugger', () => {
  /**
   * Guards against: heading slugs diverging from Astro/GitHub slug conventions or colliding on duplicate headings.
   */
  it('slugifies headings and disambiguates duplicates within a document', () => {
    expect(slugifyHeading("What's next?")).toBe('whats-next');
    expect(slugifyHeading('Step 1: Prep & Cook')).toBe('step-1-prep--cook');
    expect(slugifyHeading('Crème brûlée')).toBe('crème-brûlée');
    expect(slugifyHeading('')).toBe('');
    expect(slugifyHeading(null as unknown as string)).toBe('');

    const slugger = createHeadingSlugger();
    expect(slugger.slug('Notes')).toBe('notes');
    expect(slugger.slug('Notes')).toBe('notes-1');
    expect(slugger.slug('Notes')).toBe('notes-2');
    expect(slugger.markUsed('custom-id')).toBe('custom-id');
    expect(slugger.slug('Custom ID')).toBe('custom-id-1');
  });
});

describe('isExternalHref', () => {
  /**
   * Guards against: opening internal, relative, anchor, or mailto links in a new tab.
   */
  it('distinguishes external HTTP(S) URLs from internal and non-HTTP links', () => {
    expect(isExternalHref('https://example.com/page')).toBe(true);
    expect(isExternalHref('http://indieblog.page/')).toBe(true);
    expect(isExternalHref('https://www.amazon.com/dp/0596101996')).toBe(true);

    expect(isExternalHref('https://eddiewelker.com/about/')).toBe(false);
    expect(isExternalHref('https://www.eddiewelker.com/recipes/')).toBe(false);
    expect(isExternalHref('/blog/2026/11/28/bassi_rachel/')).toBe(false);
    expect(isExternalHref('#ingredients')).toBe(false);
    expect(isExternalHref('mailto:test@example.com')).toBe(false);
    expect(isExternalHref('tel:555-1234')).toBe(false);
    expect(isExternalHref('')).toBe(false);
    expect(isExternalHref(undefined as unknown as string)).toBe(false);
  });
});

describe('Direct plugin HAST node behavior', () => {
  /**
   * Guards against: clobbering an existing target set by an earlier HAST plugin while still enforcing safe rel tokens.
   */
  it('preserves an existing target attribute on external anchor elements', () => {
    const plugin = createExternalLinksPlugin({ siteHost: 'eddiewelker.com' });
    const node: any = {
      type: 'element',
      tagName: 'a',
      properties: { href: 'https://example.com', target: '_self', rel: 'external' },
    };
    const ctx = {
      setProperty(targetNode: any, key: string, value: unknown) {
        targetNode.properties[key] = value;
      },
    };

    plugin.element.visit(node, ctx);
    expect(node.properties.target).toBe('_self');
    expect(node.properties.rel).toBe('external noopener noreferrer');
  });

  /**
   * Guards against: overwriting a pre-existing heading id or colliding a later heading with it.
   */
  it('honors a pre-existing heading id and avoids duplicate slugs for subsequent headings', () => {
    const instance = createHeadingAnchorsPlugin()();
    const h2Custom: any = {
      type: 'element',
      tagName: 'h2',
      properties: { id: 'custom-section' },
      children: [{ type: 'text', value: 'Custom Section' }],
    };
    const h2Duplicate: any = {
      type: 'element',
      tagName: 'h2',
      properties: {},
      children: [{ type: 'text', value: 'Custom Section' }],
    };
    const ctx = {
      textContent(node: any) {
        return node.children.map((c: any) => c.value ?? '').join('');
      },
      setProperty(targetNode: any, key: string, value: unknown) {
        targetNode.properties[key] = value;
      },
      appendChild(targetNode: any, child: any) {
        targetNode.children.push(child);
      },
    };

    instance.element.visit(h2Custom, ctx);
    instance.element.visit(h2Duplicate, ctx);

    expect(h2Custom.properties.id).toBe('custom-section');
    expect(h2Custom.children.at(-1).properties.href).toBe('#custom-section');
    expect(h2Duplicate.properties.id).toBe('custom-section-1');
    expect(h2Duplicate.children.at(-1).properties.href).toBe('#custom-section-1');
  });
});

describe('Satteri markdown pipeline integration', () => {
  const buildProcessor = () =>
    createSatteriMarkdownProcessor({
      hastPlugins: [
        createAmazonAffiliatePlugin({ tag: SITE.AMAZON_ASSOCIATES_TAG }),
        createExternalLinksPlugin({ siteHost: SITE.TITLE }),
        createHeadingAnchorsPlugin(),
      ],
    });

  /**
   * Guards against: external links missing target="_blank" or rel="noopener noreferrer",
   * Amazon affiliate rel="sponsored" being clobbered, or internal links opening in a new tab.
   */
  it('decorates external links, composes with Amazon affiliate tagging, and skips internal links', async () => {
    const processor = await buildProcessor();
    const md = [
      'Check [Example](https://example.com/docs),',
      '[Book](https://www.amazon.com/dp/0596101996),',
      '[About](/about/),',
      '[Recipes](https://eddiewelker.com/recipes/),',
      '[Section](#notes), and',
      '[Mail](mailto:test@example.com).',
    ].join(' ');

    const { code } = await processor.render(md);

    expect(code).toMatch(
      /<a href="https:\/\/example\.com\/docs"[^>]*target="_blank"[^>]*rel="noopener noreferrer"|<a href="https:\/\/example\.com\/docs"[^>]*rel="noopener noreferrer"[^>]*target="_blank"/
    );
    expect(code).toContain('href="https://www.amazon.com/dp/0596101996?tag=eddwelsblo-20"');
    expect(code).toMatch(
      /href="https:\/\/www\.amazon\.com\/dp\/0596101996\?tag=eddwelsblo-20"[^>]*rel="sponsored noopener noreferrer"[^>]*target="_blank"|href="https:\/\/www\.amazon\.com\/dp\/0596101996\?tag=eddwelsblo-20"[^>]*target="_blank"[^>]*rel="sponsored noopener noreferrer"/
    );

    expect(code).toContain('<a href="/about/">About</a>');
    expect(code).toContain('<a href="https://eddiewelker.com/recipes/">Recipes</a>');
    expect(code).toContain('<a href="#notes">Section</a>');
    expect(code).toContain('<a href="mailto:test@example.com">Mail</a>');
  });

  /**
   * Guards against: broken heading anchor serialization, missing aria-label, nested <a> tags
   * when a heading contains a link, polluted astro.headings TOC text, or cross-document state leaks.
   */
  it('adds accessible heading anchors to h2-h6 without polluting astro.headings or leaking state', async () => {
    const processor = await buildProcessor();
    const md = [
      '# Page Title',
      '',
      '## Ingredients',
      '',
      '### Prep Notes',
      '',
      '## Ingredients',
      '',
      '## [Tool Link](https://example.com/tool)',
    ].join('\n');

    const first = await processor.render(md);
    const second = await processor.render(md);

    expect(first.code).toContain('<h1 id="page-title">Page Title</h1>');
    expect(first.code).not.toContain('href="#page-title"');

    expect(first.code).toContain(
      '<h2 id="ingredients">Ingredients<a class="heading-anchor" href="#ingredients" aria-label="Link to Ingredients"></a></h2>'
    );
    expect(first.code).toContain(
      '<h3 id="prep-notes">Prep Notes<a class="heading-anchor" href="#prep-notes" aria-label="Link to Prep Notes"></a></h3>'
    );
    expect(first.code).toContain(
      '<h2 id="ingredients-1">Ingredients<a class="heading-anchor" href="#ingredients-1" aria-label="Link to Ingredients"></a></h2>'
    );
    expect(first.code).toContain(
      'Tool Link</a><a class="heading-anchor" href="#tool-link" aria-label="Link to Tool Link"></a></h2>'
    );

    expect(first.metadata.headings).toEqual([
      { depth: 1, slug: 'page-title', text: 'Page Title' },
      { depth: 2, slug: 'ingredients', text: 'Ingredients' },
      { depth: 3, slug: 'prep-notes', text: 'Prep Notes' },
      { depth: 2, slug: 'ingredients-1', text: 'Ingredients' },
      { depth: 2, slug: 'tool-link', text: 'Tool Link' },
    ]);

    expect(second.code).toBe(first.code);
    expect(second.metadata.headings).toEqual(first.metadata.headings);
  });

  it('registers all markdown HAST plugins in astro.config.mjs', () => {
    // Guards against: testing markdown plugins in isolation while forgetting to register one in astro.config.mjs.
    const astroConfig = fs.readFileSync(path.resolve(process.cwd(), 'astro.config.mjs'), 'utf-8');
    expect(astroConfig).toContain('createAmazonAffiliatePlugin');
    expect(astroConfig).toContain('createExternalLinksPlugin');
    expect(astroConfig).toContain('createHeadingAnchorsPlugin');
  });
});
