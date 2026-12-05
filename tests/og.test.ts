import { describe, it, expect } from 'vitest';
import { generateOpenGraphImage } from 'astro-og-canvas';
import {
  OG_CACHE_DIR,
  OG_FONT_FAMILY,
  OG_FONT_PATH,
  buildOgImageOptions,
  buildOgPages,
  extractSeoDescription,
  getOgImagePath,
  getOgRouteKey,
  truncateOgText,
} from '../src/lib/og';

describe('OpenGraph card helpers', () => {
  it('builds consistent route keys and image URLs for blog posts and recipes', () => {
    expect(getOgRouteKey('blog', '2026/01/06/wordpress-to-hugo-to-astro')).toBe(
      'blog/2026/01/06/wordpress-to-hugo-to-astro'
    );
    expect(getOgImagePath('blog', '/2026/01/06/wordpress-to-hugo-to-astro/')).toBe(
      '/open-graph/blog/2026/01/06/wordpress-to-hugo-to-astro.png'
    );
    expect(getOgImagePath('recipes', 'instant_pot_chili')).toBe(
      '/open-graph/recipes/instant_pot_chili.png'
    );
  });

  it('extracts SEO description from frontmatter or plain-text body fallback', () => {
    expect(extractSeoDescription('  Custom summary  ', '# Ignored body')).toBe('Custom summary');
    expect(
      extractSeoDescription(undefined, '# Heading\n\nSome **bold** [text](https://example.com).')
    ).toBe('Heading Some bold text(https://example.com).');
    expect(extractSeoDescription(undefined, '')).toBe('');
  });

  it('truncates long text cleanly at word boundaries', () => {
    const long =
      'This is a long description for an article that keeps going past the maximum allowed character threshold so it has to be trimmed cleanly.';
    const truncated = truncateOgText(long, 60);
    expect(truncated.length).toBeLessThanOrEqual(60);
    expect(truncated.endsWith('…')).toBe(true);
    expect(truncated).not.toMatch(/\s…$/);
  });

  it('excludes draft entries and maps published blog posts and recipes', () => {
    const pages = buildOgPages(
      [
        {
          id: '2026/01/06/published-post',
          body: 'Body text used as fallback description.',
          data: {
            title: 'Published Post',
            date: new Date('2026-01-06T00:00:00Z'),
            draft: false,
          },
        },
        {
          id: '2026/01/07/draft-post',
          body: 'Should not appear',
          data: {
            title: 'Draft Post',
            description: 'Secret draft',
            date: new Date('2026-01-07T00:00:00Z'),
            draft: true,
          },
        },
      ],
      [
        {
          id: 'instant_pot_chili',
          data: {
            title: 'Instant Pot Chili',
            description: 'Weeknight chili with dried beans.',
            date: new Date('2025-11-10T00:00:00Z'),
            draft: false,
          },
        },
        {
          id: 'secret_recipe',
          data: {
            title: 'Secret Recipe',
            description: 'Still testing.',
            date: new Date('2025-11-11T00:00:00Z'),
            draft: true,
          },
        },
      ]
    );

    expect(Object.keys(pages)).toEqual([
      'blog/2026/01/06/published-post',
      'recipes/instant_pot_chili',
    ]);
    expect(pages['blog/2026/01/06/published-post']).toMatchObject({
      collection: 'blog',
      title: 'Published Post',
      description: 'Body text used as fallback description.',
      metaLabel: 'eddiewelker.com  ·  Blog  ·  Jan 6, 2026',
    });
    expect(pages['recipes/instant_pot_chili']).toMatchObject({
      collection: 'recipes',
      title: 'Instant Pot Chili',
      description: 'Weeknight chili with dried beans.',
      metaLabel: 'eddiewelker.com  ·  Recipes  ·  Nov 10, 2025',
    });
  });

  it('configures astro-og-canvas options with cacheDir, local Inter font, and responsive title size', () => {
    const shortOpts = buildOgImageOptions({
      collection: 'recipes',
      slug: 'instant_pot_chili',
      title: 'Instant Pot Chili',
      description: 'Weeknight chili.',
      metaLabel: 'eddiewelker.com  ·  Recipes  ·  Nov 10, 2025',
    });

    expect(shortOpts.cacheDir).toBe(OG_CACHE_DIR);
    expect(shortOpts.fonts).toEqual([OG_FONT_PATH]);
    expect(shortOpts.font?.title?.families).toEqual([OG_FONT_FAMILY]);
    expect(shortOpts.font?.title?.size).toBe(62);
    expect(shortOpts.description).toBe(
      'Weeknight chili.\n\neddiewelker.com  ·  Recipes  ·  Nov 10, 2025'
    );

    const longOpts = buildOgImageOptions({
      collection: 'blog',
      slug: 'long-title',
      title: 'A Very Long Blog Post Title That Exceeds Forty Eight Characters Easily',
      description: '',
      metaLabel: 'eddiewelker.com  ·  Blog',
    });

    expect(longOpts.font?.title?.size).toBe(54);
    expect(longOpts.description).toBe('eddiewelker.com  ·  Blog');
  });

  it('renders a valid PNG buffer via astro-og-canvas', async () => {
    const options = buildOgImageOptions({
      collection: 'blog',
      slug: 'sample',
      title: 'Sample OG Card',
      description: 'Verifying CanvasKit PNG output.',
      metaLabel: 'eddiewelker.com  ·  Blog  ·  Dec 5, 2026',
    });

    const png = await generateOpenGraphImage({ ...options, cacheDir: false });
    expect(Buffer.isBuffer(png)).toBe(true);
    expect(png.byteLength).toBeGreaterThan(5000);
    // PNG magic header: 89 50 4E 47 0D 0A 1A 0A
    expect(png.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    );
  });
});
