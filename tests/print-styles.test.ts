import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Print stylesheet and recipe print card', () => {
  const printCss = readFileSync(resolve(process.cwd(), 'src/styles/print.css'), 'utf8');
  const recipeTemplate = readFileSync(
    resolve(process.cwd(), 'src/templates/RecipeItem.astro'),
    'utf8'
  );

  it('defines site-wide print rules with dark-mode reset and chrome hiding', () => {
    // Guards against: missing or broken @media print rules leaving header/footer/dark-mode ink on printed pages
    expect(printCss).toContain('@media print');
    expect(printCss).toContain('html.dark body');
    expect(printCss).toContain('body > header');
    expect(printCss).toContain('body > footer');
    expect(printCss).toContain('.copy-code');
    expect(printCss).toContain('a.heading-anchor');
    expect(printCss).toContain('.print-hidden');
    expect(printCss).toContain("aside[aria-label='Related recipe']");
    expect(printCss).toContain('.recipe-print-source');
    expect(printCss).toContain(".recipe-print-scale-badge[data-scaled='true']");
  });

  it('hides recipe cover photo, toolbar, and scale buttons in print while keeping source attribution', () => {
    // Guards against: cover photo or interactive recipe chrome printing on paper
    expect(recipeTemplate).toContain('id="recipe-print-btn"');
    expect(recipeTemplate).toContain('id="print-scale-badge"');
    expect(recipeTemplate).toContain('class="not-prose recipe-print-source"');

    // Every recipe-cover element in RecipeItem.astro must carry print-hidden
    const coverClassAttrs = [...recipeTemplate.matchAll(/class="([^"]*\brecipe-cover\b[^"]*)"/g)];
    expect(coverClassAttrs.length).toBeGreaterThan(0);
    for (const [, classList] of coverClassAttrs) {
      expect(classList, `recipe-cover element missing print-hidden: ${classList}`).toMatch(
        /\bprint-hidden\b/
      );
    }
  });
});
