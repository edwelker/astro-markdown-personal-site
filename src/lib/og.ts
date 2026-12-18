import type { OGImageOptions } from 'astro-og-canvas';

export const OG_CACHE_DIR = './node_modules/.astro/astro-og-canvas';
export const OG_FONT_PATH = './public/fonts/InterVariable.ttf';
export const OG_FONT_FAMILY = 'Inter Variable';
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;

type OgCollection = 'blog' | 'recipes';

interface OgPageEntry {
  collection: OgCollection;
  slug: string;
  title: string;
  description: string;
  metaLabel: string;
}

interface OgSourceItem {
  id: string;
  body?: string;
  data: {
    title: string;
    description?: string;
    draft?: boolean;
    date?: Date;
    recipeCategory?: string;
    coverImage?: unknown;
    coverPhoto?: string;
  };
}

interface OptimizedImageResult {
  src: string;
  attributes?: {
    width?: number | string;
    height?: number | string;
  };
}

type CoverImageOptimizer = (options: {
  src: any;
  inferSize?: boolean;
  format?: 'jpeg' | 'webp';
}) => Promise<OptimizedImageResult>;

interface ResolvedEntryMedia {
  ogImage?: string;
  ogImageWidth?: number;
  ogImageHeight?: number;
  ogImageType?: string;
  schemaImage?: string;
}

const FLICKR_IMAGE_PREFIX = 'https://live.staticflickr.com/';

function isImageMetadata(
  value: unknown
): value is { src: string; width?: number; height?: number } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'src' in value &&
    typeof (value as { src?: unknown }).src === 'string'
  );
}

export function isOptimizableCoverImage(cover: unknown): boolean {
  if (typeof cover === 'string') {
    return cover.startsWith(FLICKR_IMAGE_PREFIX);
  }
  return isImageMetadata(cover);
}

function parsePositiveInt(value: unknown): number | undefined {
  const num = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(num) && num > 0 ? Math.round(num) : undefined;
}

export async function resolveEntryMedia({
  collection,
  slug,
  isDraft,
  cover,
  optimize,
}: {
  collection: OgCollection;
  slug: string;
  isDraft: boolean;
  cover?: unknown;
  optimize: CoverImageOptimizer;
}): Promise<ResolvedEntryMedia> {
  if (cover) {
    if (isOptimizableCoverImage(cover)) {
      const isRemoteString = typeof cover === 'string';
      const baseOptions = isRemoteString ? { src: cover, inferSize: true } : { src: cover };
      const hero = await optimize(baseOptions);

      if (isDraft) {
        return { schemaImage: hero.src };
      }

      const social = await optimize({ ...baseOptions, format: 'jpeg' });
      const fallbackWidth = isImageMetadata(cover) ? cover.width : undefined;
      const fallbackHeight = isImageMetadata(cover) ? cover.height : undefined;

      return {
        ogImage: social.src,
        ogImageWidth: parsePositiveInt(social.attributes?.width) ?? parsePositiveInt(fallbackWidth),
        ogImageHeight:
          parsePositiveInt(social.attributes?.height) ?? parsePositiveInt(fallbackHeight),
        ogImageType: 'image/jpeg',
        schemaImage: hero.src,
      };
    }

    if (typeof cover === 'string') {
      return isDraft ? { schemaImage: cover } : { ogImage: cover, schemaImage: cover };
    }
  }

  if (isDraft) {
    return {};
  }

  const fallback = getOgImagePath(collection, slug);
  return {
    ogImage: fallback,
    ogImageWidth: OG_IMAGE_WIDTH,
    ogImageHeight: OG_IMAGE_HEIGHT,
    ogImageType: 'image/png',
    schemaImage: fallback,
  };
}

const SECTION_LABELS: Record<OgCollection, string> = {
  blog: 'Blog',
  recipes: 'Recipes',
};

export function extractSeoDescription(
  description?: string,
  body?: string,
  maxLength = 155
): string {
  const trimmed = description?.trim();
  if (trimmed) return trimmed;
  if (!body) return '';

  const plain = body
    .replace(/[#*`\[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain) return '';
  return plain.length > maxLength ? `${plain.slice(0, maxLength)}...` : plain;
}

export function truncateOgText(text: string, maxLength = 175): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized || normalized.length <= maxLength) return normalized;

  const sliced = normalized.slice(0, maxLength - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  const cutoff = lastSpace > maxLength * 0.6 ? sliced.slice(0, lastSpace) : sliced;
  return `${cutoff.trimEnd()}…`;
}

export function getOgRouteKey(collection: OgCollection, slug: string): string {
  const cleanSlug = slug.replace(/^\/+|\/+$/g, '');
  return `${collection}/${cleanSlug}`;
}

export function getOgImagePath(collection: OgCollection, slug: string): string {
  return `/open-graph/${getOgRouteKey(collection, slug)}.png`;
}

function formatMetaLabel(collection: OgCollection, item: OgSourceItem): string {
  const section = SECTION_LABELS[collection];
  const dateLabel =
    item.data.date instanceof Date && !Number.isNaN(item.data.date.valueOf())
      ? item.data.date.toLocaleDateString('en-US', {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
          timeZone: 'UTC',
        })
      : '';

  return ['eddiewelker.com', section, dateLabel].filter(Boolean).join('  ·  ');
}

export function buildOgPages(
  blogPosts: OgSourceItem[],
  recipes: OgSourceItem[]
): Record<string, OgPageEntry> {
  const pages: Record<string, OgPageEntry> = {};

  const collections: Array<[OgCollection, OgSourceItem[]]> = [
    ['blog', blogPosts],
    ['recipes', recipes],
  ];

  for (const [collection, items] of collections) {
    for (const item of items) {
      if (item.data.draft === true) continue;
      if (item.data.coverImage || item.data.coverPhoto) continue;
      const key = getOgRouteKey(collection, item.id);
      pages[key] = {
        collection,
        slug: item.id,
        title: item.data.title,
        description: extractSeoDescription(item.data.description, item.body, 175),
        metaLabel: formatMetaLabel(collection, item),
      };
    }
  }

  return pages;
}

export function buildOgImageOptions(entry: OgPageEntry): OGImageOptions {
  const summary = truncateOgText(entry.description, 175);
  const cardDescription = summary ? `${summary}\n\n${entry.metaLabel}` : entry.metaLabel;

  return {
    cacheDir: OG_CACHE_DIR,
    title: entry.title,
    description: cardDescription,
    bgGradient: [
      [23, 23, 23],
      [12, 12, 12],
    ],
    border: {
      color: [251, 146, 60],
      width: 14,
      side: 'inline-start',
    },
    padding: 84,
    fonts: [OG_FONT_PATH],
    font: {
      title: {
        color: [250, 250, 250],
        size: entry.title.length > 48 ? 54 : 62,
        lineHeight: 1.15,
        weight: 'Bold',
        families: [OG_FONT_FAMILY],
      },
      description: {
        color: [163, 163, 163],
        size: 32,
        lineHeight: 1.4,
        weight: 'Normal',
        families: [OG_FONT_FAMILY],
      },
    },
  };
}
