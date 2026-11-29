const AMAZON_URL_RE = /https?:\/\/(?:[a-z0-9-]+\.)*amazon\.com\b/i;

export function hasAmazonLink(text) {
  return typeof text === 'string' && AMAZON_URL_RE.test(text);
}

export function isAmazonHost(hostname) {
  return hostname === 'amazon.com' || hostname.endsWith('.amazon.com');
}

export function tagAmazonUrl(href, tag) {
  if (!tag || typeof href !== 'string') return href;
  try {
    const url = new URL(href);
    if (!isAmazonHost(url.hostname)) return href;
    url.searchParams.set('tag', tag);
    return url.toString();
  } catch {
    return href;
  }
}

export function addRelTokens(existingRel, tokensToAdd) {
  const existing = Array.isArray(existingRel)
    ? existingRel
    : typeof existingRel === 'string'
      ? existingRel.split(/\s+/).filter(Boolean)
      : [];
  const merged = [...existing];
  for (const token of tokensToAdd) {
    if (!merged.includes(token)) {
      merged.push(token);
    }
  }
  return merged;
}

export function createAmazonAffiliatePlugin({ tag } = {}) {
  return {
    name: 'amazon-affiliate',
    element: {
      filter: ['a'],
      visit(node, ctx) {
        if (!tag) return;
        const href = node.properties?.href;
        if (typeof href !== 'string') return;
        let isAmazon = false;
        try {
          isAmazon = isAmazonHost(new URL(href).hostname);
        } catch {
          return;
        }
        if (!isAmazon) return;

        const updatedHref = tagAmazonUrl(href, tag);
        const rel = addRelTokens(node.properties?.rel, ['sponsored', 'noopener']).join(' ');
        if (ctx?.setProperty) {
          ctx.setProperty(node, 'href', updatedHref);
          ctx.setProperty(node, 'rel', rel);
        } else {
          node.properties = { ...node.properties, href: updatedHref, rel };
        }
      },
    },
  };
}
