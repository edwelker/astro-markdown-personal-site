import { describe, it, expect } from 'vitest';
import {
  hasContentChange,
  isUpdatedDateBumped,
  normalizeMarkdownContent,
} from '../src/lib/content-diff';

const BASE_POST = `---
title: "Sample Post"
date: '2026-01-06T22:40:47'
updatedDate: '2026-12-05T13:50:00-05:00'
tags: ["Astro", "CSS"]
---

<!-- [&_p]:contents removes the <p> wrapper -->
<div class="float-right ml-2 mb-2 [&_img]:h-16">

![WordPress Logo](./wordpress.svg)

</div>

<aside aria-label="Related recipe" class="not-prose my-6 rounded-lg border bg-amber-50">
  <span class="font-semibold">Extra cranberries?</span> Read <a href="/recipes/sauce/" class="font-medium underline">Cranberry Sauce</a>.
</aside>

See <https://example.com> for more.
`;

describe('normalizeMarkdownContent', () => {
  it('strips comments, style blocks, and presentational attributes while preserving content attributes', () => {
    const input = `
<!-- comment -->
<style>.foo { color: red; }</style>
<div id="wrap" class="p-4"><a href="/ok" class="btn" title='Tip'>Link</a><img src=/a.jpg alt="Photo" class="rounded" /></div>
`;
    expect(normalizeMarkdownContent(input)).toBe(
      '[href=/ok|title=Tip] Link [alt=Photo|src=/a.jpg]'
    );
  });

  it('preserves Markdown autolinks and fenced or inline code verbatim', () => {
    const input = [
      'Visit <https://example.com> or `<div class="keep">`.',
      '',
      '```html',
      '<div class="example">hello</div>',
      '```',
    ].join('\n');

    const normalized = normalizeMarkdownContent(input);
    expect(normalized).toContain('<https://example.com>');
    expect(normalized).toContain('`<div class="keep">`');
    expect(normalized).toContain('<div class="example">hello</div>');
  });
});

describe('hasContentChange', () => {
  it('returns false when only HTML classes, wrappers, comments, aria attributes, or updatedDate change', () => {
    const htmlOnlyEdit = `---
tags: ["Astro", "CSS"]
title: "Sample Post"
date: '2026-01-06T22:40:47'
updatedDate: '2026-12-12T18:55:00-05:00'
---

<!-- .prose-float-logo sets p { display: contents } -->
<div class="prose-float-logo">

![WordPress Logo](./wordpress.svg)

</div>

<aside class="not-prose recipe-related" role="note">
  <span>Extra cranberries?</span> Read <a href="/recipes/sauce/">Cranberry Sauce</a>.
</aside>

See <https://example.com> for more.
`;
    expect(hasContentChange(BASE_POST, htmlOnlyEdit)).toBe(false);
  });

  it('returns false when inline <style> blocks or tag whitespace change', () => {
    const withStyle = `${BASE_POST}\n<style>.x { margin: 0; }</style>\n`;
    expect(hasContentChange(BASE_POST, withStyle)).toBe(false);
  });

  it('returns true when visible text inside HTML tags changes', () => {
    const edited = BASE_POST.replace('Extra cranberries?', 'Leftover cranberries?');
    expect(hasContentChange(BASE_POST, edited)).toBe(true);
  });

  it('returns true when content-bearing HTML attributes (href, src, alt, title) change', () => {
    const editedHref = BASE_POST.replace('/recipes/sauce/', '/recipes/relish/');
    expect(hasContentChange(BASE_POST, editedHref)).toBe(true);

    const beforeImg = '---\ntitle: "Img"\n---\n<img src="/a.jpg" alt="One" class="x" />';
    const afterAlt = '---\ntitle: "Img"\n---\n<img src="/a.jpg" alt="Two" class="x" />';
    const afterSrc = '---\ntitle: "Img"\n---\n<img src="/b.jpg" alt="One" class="x" />';
    expect(hasContentChange(beforeImg, afterAlt)).toBe(true);
    expect(hasContentChange(beforeImg, afterSrc)).toBe(true);
  });

  it('returns true when HTML inside a fenced code block or inline code changes', () => {
    const before = '---\ntitle: "Code"\n---\n\n```html\n<div class="old">Hi</div>\n```\n';
    const after = '---\ntitle: "Code"\n---\n\n```html\n<div class="new">Hi</div>\n```\n';
    expect(hasContentChange(before, after)).toBe(true);

    const beforeInline = '---\ntitle: "Code"\n---\nUse `<div class="old">` here.\n';
    const afterInline = '---\ntitle: "Code"\n---\nUse `<div class="new">` here.\n';
    expect(hasContentChange(beforeInline, afterInline)).toBe(true);
  });

  it('returns true when Markdown autolinks or prose change', () => {
    const editedLink = BASE_POST.replace('<https://example.com>', '<https://example.org>');
    expect(hasContentChange(BASE_POST, editedLink)).toBe(true);
  });

  it('returns true when non-updatedDate frontmatter changes', () => {
    const editedTitle = BASE_POST.replace('Sample Post', 'Updated Post');
    expect(hasContentChange(BASE_POST, editedTitle)).toBe(true);

    const editedTags = BASE_POST.replace('["Astro", "CSS"]', '["Astro", "OOCSS"]');
    expect(hasContentChange(BASE_POST, editedTags)).toBe(true);
  });

  it('returns false when only structured-data-only frontmatter (nutrition, aggregateRating) changes', () => {
    const withNutrition = BASE_POST.replace(
      'tags: ["Astro", "CSS"]',
      'tags: ["Astro", "CSS"]\nnutrition:\n  calories: "250 kcal"\naggregateRating:\n  ratingValue: "5"\n  reviewCount: "1"'
    );
    expect(hasContentChange(BASE_POST, withNutrition)).toBe(false);
  });

  it('handles unquoted YAML Date objects in frontmatter consistently', () => {
    const before = '---\ntitle: "T"\ndate: 2026-01-06\nmeta:\n  a: 1\n  b: 2\n---\nBody\n';
    const after = '---\ntitle: "T"\ndate: 2026-01-06\nmeta:\n  b: 2\n  a: 1\n---\nBody\n';
    expect(hasContentChange(before, after)).toBe(false);
  });
});

describe('isUpdatedDateBumped', () => {
  it('returns true when updatedDate is added or moved forward', () => {
    const withoutUpdated = '---\ntitle: "T"\ndate: 2026-01-01\n---\nBody';
    const withUpdated = '---\ntitle: "T"\ndate: 2026-01-01\nupdatedDate: 2026-12-05\n---\nBody';
    const bumped =
      '---\ntitle: "T"\ndate: 2026-01-01\nupdatedDate: "2026-12-12T18:55:00-05:00"\n---\nBody';

    expect(isUpdatedDateBumped(withoutUpdated, withUpdated)).toBe(true);
    expect(isUpdatedDateBumped(withUpdated, bumped)).toBe(true);
  });

  it('returns false when updatedDate is unchanged, reverted backward, removed, or invalid', () => {
    const earlier = '---\ntitle: "T"\nupdatedDate: "2026-12-05T13:50:00-05:00"\n---\nBody';
    const sameUnquoted = '---\ntitle: "T"\nupdatedDate: 2026-12-05T13:50:00-05:00\n---\nBody';
    const later = '---\ntitle: "T"\nupdatedDate: "2026-12-12T18:55:00-05:00"\n---\nBody';
    const removed = '---\ntitle: "T"\n---\nBody';
    const invalid = '---\ntitle: "T"\nupdatedDate: "not-a-date"\n---\nBody';

    expect(isUpdatedDateBumped(earlier, sameUnquoted)).toBe(false);
    expect(isUpdatedDateBumped(later, earlier)).toBe(false);
    expect(isUpdatedDateBumped(later, removed)).toBe(false);
    expect(isUpdatedDateBumped(earlier, invalid)).toBe(false);
  });
});
