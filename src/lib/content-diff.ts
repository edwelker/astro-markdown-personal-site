import matter from 'gray-matter';

const CONTENT_ATTRS = new Set(['href', 'src', 'alt', 'title']);
const CODE_SEGMENT_RE = /(?:^|\n)(`{3,}|~{3,})[^\n]*\n(?:[\s\S]*?\n)?\1[ \t]*(?=\n|$)|`[^`\n]+`/g;
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;
const STYLE_BLOCK_RE = /<style\b[^>]*>[\s\S]*?<\/style>/gi;
// Matches HTML tags while leaving Markdown autolinks (<https://...>, <a@b.com>) untouched.
const HTML_TAG_RE = /<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^>]*|\/?)>/g;
const HTML_ATTR_RE = /\b([a-zA-Z][a-zA-Z0-9:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;

function normalizeHtmlTag(tag: string): string {
  if (tag.startsWith('</')) return ' ';

  const kept: string[] = [];
  HTML_ATTR_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = HTML_ATTR_RE.exec(tag)) !== null) {
    const name = match[1].toLowerCase();
    if (!CONTENT_ATTRS.has(name)) continue;
    const rawValue = match[2] ?? match[3] ?? match[4] ?? '';
    kept.push(`${name}=${rawValue.trim()}`);
  }

  if (kept.length === 0) return ' ';
  kept.sort();
  return ` [${kept.join('|')}] `;
}

function normalizeNonCodeSegment(segment: string): string {
  return segment
    .replace(HTML_COMMENT_RE, ' ')
    .replace(STYLE_BLOCK_RE, ' ')
    .replace(HTML_TAG_RE, normalizeHtmlTag)
    .replace(/\s+/g, ' ');
}

/**
 * Normalizes a Markdown body so HTML/CSS-only changes (classes, styles, wrappers,
 * comments, aria attributes) compare equal while real content changes (prose,
 * Markdown syntax, code blocks, visible text, href/src/alt/title attributes) differ.
 */
export function normalizeMarkdownContent(body: string): string {
  const parts: string[] = [];
  let lastIndex = 0;
  CODE_SEGMENT_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = CODE_SEGMENT_RE.exec(body)) !== null) {
    if (match.index > lastIndex) {
      parts.push(normalizeNonCodeSegment(body.slice(lastIndex, match.index)));
    }
    parts.push(match[0]);
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < body.length) {
    parts.push(normalizeNonCodeSegment(body.slice(lastIndex)));
  }

  return parts.join('').trim();
}

function normalizeFrontmatterValue(value: unknown): unknown {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map(normalizeFrontmatterValue);
  }
  if (value !== null && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = normalizeFrontmatterValue((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

const NON_CONTENT_FRONTMATTER_KEYS = new Set(['updatedDate', 'nutrition', 'aggregateRating']);

function normalizeFrontmatterForContentDiff(data: Record<string, unknown>): string {
  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (NON_CONTENT_FRONTMATTER_KEYS.has(key)) continue;
    rest[key] = value;
  }
  return JSON.stringify(normalizeFrontmatterValue(rest));
}

function parseDateMs(value: unknown): number | null {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? null : ms;
  }
  return null;
}

/**
 * Returns true if the Markdown file changed in actual content (prose, code,
 * links, images, or non-updatedDate frontmatter) rather than HTML/CSS-only edits.
 */
export function hasContentChange(beforeRaw: string, afterRaw: string): boolean {
  const before = matter(beforeRaw);
  const after = matter(afterRaw);

  if (
    normalizeFrontmatterForContentDiff(before.data) !==
    normalizeFrontmatterForContentDiff(after.data)
  ) {
    return true;
  }

  return normalizeMarkdownContent(before.content) !== normalizeMarkdownContent(after.content);
}

/**
 * Returns true if updatedDate was newly added or moved forward compared to beforeRaw.
 */
export function isUpdatedDateBumped(beforeRaw: string, afterRaw: string): boolean {
  const beforeMs = parseDateMs(matter(beforeRaw).data.updatedDate);
  const afterMs = parseDateMs(matter(afterRaw).data.updatedDate);

  if (afterMs === null) return false;
  return beforeMs === null || afterMs > beforeMs;
}
