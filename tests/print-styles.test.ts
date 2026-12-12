import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Print stylesheet and recipe print card', () => {
  const globalCss = readFileSync(resolve(process.cwd(), 'src/styles/global.css'), 'utf8');
  const recipeTemplate = readFileSync(
    resolve(process.cwd(), 'src/templates/RecipeItem.astro'),
    'utf8'
  );

  it('defines site-wide print rules with dark-mode reset and chrome hiding', () => {
    // Guards against: missing or broken @media print rules leaving header/footer/dark-mode ink on printed pages
    expect(globalCss).toContain('@media print');
    expect(globalCss).toContain('html.dark body');
    expect(globalCss).toContain('body > header');
    expect(globalCss).toContain('body > footer');
    expect(globalCss).toContain('.copy-code');
    expect(globalCss).toContain('a.heading-anchor');
    expect(globalCss).toContain("aside[aria-label='Related recipe']");
    expect(globalCss).toContain('.recipe-print-source');
    expect(globalCss).toContain(".recipe-print-scale-badge[data-scaled='true']");
  });

  it('hides recipe cover photo, toolbar, and scale buttons in print while keeping source attribution', () => {
    // Guards against: cover photo or interactive recipe chrome printing on paper
    expect(recipeTemplate).toContain('id="recipe-print-btn"');
    expect(recipeTemplate).toContain('id="print-scale-badge"');
    expect(recipeTemplate).toContain('class="not-prose recipe-print-source"');

    // Both flickr <Image> and fallback <img> cover photos must carry print:hidden
    const coverHiddenMatches = recipeTemplate.match(/sm:object-cover print:hidden/g) ?? [];
    expect(coverHiddenMatches).toHaveLength(2);
  });
});
