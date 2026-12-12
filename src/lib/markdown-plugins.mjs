import { addRelTokens } from './amazon-affiliate.mjs';

const HEADING_TAGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];
const DEFAULT_ANCHOR_LEVELS = ['h2', 'h3', 'h4', 'h5', 'h6'];

/**
 * Normalize heading text into a GitHub/Astro-compatible URL slug.
 * @param {string} text
 * @returns {string}
 */
export function slugifyHeading(text) {
  if (typeof text !== 'string') return '';
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N} _-]/gu, '')
    .replace(/ /g, '-');
}

/**
 * Create a per-document slugger that disambiguates duplicate headings with -1, -2, ...
 * @returns {{ slug: (text: string) => string; markUsed: (id: string) => string }}
 */
export function createHeadingSlugger() {
  /** @type {Record<string, number>} */
  const counts = Object.create(null);
  return {
    slug(text) {
      const base = slugifyHeading(text);
      if (!base) return '';
      let candidate = base;
      while (Object.hasOwn(counts, candidate)) {
        counts[base] = (counts[base] ?? 0) + 1;
        candidate = `${base}-${counts[base]}`;
      }
      counts[candidate] = 0;
      return candidate;
    },
    markUsed(id) {
      if (id && !Object.hasOwn(counts, id)) {
        counts[id] = 0;
      }
      return id;
    },
  };
}

/**
 * Check whether an href points to an external HTTP(S) host.
 */
export function isExternalHref(href, siteHost = 'eddiewelker.com') {
  if (typeof href !== 'string') return false;
  let url;
  try {
    url = new URL(href);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  const normalizedSite = siteHost.toLowerCase().replace(/^www\./, '');
  return host !== normalizedSite && host !== `www.${normalizedSite}`;
}

/**
 * Satteri HAST plugin: open external HTTP(S) links in a new tab with safe rel tokens.
 */
export function createExternalLinksPlugin({ siteHost = 'eddiewelker.com' } = {}) {
  return {
    name: 'external-links',
    element: {
      filter: ['a'],
      visit(node, ctx) {
        const href = node.properties?.href;
        if (!isExternalHref(href, siteHost)) return;

        const rel = addRelTokens(node.properties?.rel, ['noopener', 'noreferrer']).join(' ');
        const hasTarget =
          typeof node.properties?.target === 'string' && node.properties.target.length > 0;

        if (ctx?.setProperty) {
          if (!hasTarget) ctx.setProperty(node, 'target', '_blank');
          ctx.setProperty(node, 'rel', rel);
        } else {
          node.properties = {
            ...node.properties,
            ...(hasTarget ? {} : { target: '_blank' }),
            rel,
          };
        }
      },
    },
  };
}

/**
 * Satteri HAST plugin factory: assign heading IDs and append a clickable # anchor link.
 * Renders the # via CSS ::after so astro.headings textContent stays free of anchor glyphs.
 */
export function createHeadingAnchorsPlugin({ levels = DEFAULT_ANCHOR_LEVELS } = {}) {
  const anchorLevelSet = new Set(levels);
  return () => {
    const slugger = createHeadingSlugger();
    return {
      name: 'heading-anchors',
      element: {
        filter: HEADING_TAGS,
        visit(node, ctx) {
          const text = (ctx?.textContent ? ctx.textContent(node) : '').trim();
          const existingId =
            typeof node.properties?.id === 'string' ? node.properties.id.trim() : '';
          const slug = existingId ? slugger.markUsed(existingId) : slugger.slug(text);
          if (!slug) return;

          if (!existingId) {
            if (ctx?.setProperty) {
              ctx.setProperty(node, 'id', slug);
            } else {
              node.properties = { ...node.properties, id: slug };
            }
          }

          if (!anchorLevelSet.has(node.tagName)) return;

          const anchor = {
            type: 'element',
            tagName: 'a',
            properties: {
              className: ['heading-anchor'],
              href: `#${slug}`,
              'aria-label': text ? `Link to ${text}` : `Link to ${slug}`,
            },
            children: [],
          };

          if (ctx?.appendChild) {
            ctx.appendChild(node, anchor);
          } else {
            node.children = [...(node.children ?? []), anchor];
          }
        },
      },
    };
  };
}
