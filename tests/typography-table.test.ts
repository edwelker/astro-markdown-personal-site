import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Prose table padding cascade order', () => {
  const css = fs.readFileSync(path.resolve('src/styles/typography.css'), 'utf8');

  it('declares base tbody/tfoot cell padding before :first-child and :last-child edge resets', () => {
    const baseCellPadding = css.indexOf(
      ':where(article) :where(tbody td, tfoot td):not(:where(.not-prose, .not-prose *))'
    );
    const firstChildReset = css.indexOf(
      ':where(thead th:first-child, tbody td:first-child, tfoot td:first-child)'
    );
    const lastChildReset = css.indexOf(
      ':where(thead th:last-child, tbody td:last-child, tfoot td:last-child)'
    );

    expect(baseCellPadding).toBeGreaterThan(-1);
    expect(firstChildReset).toBeGreaterThan(baseCellPadding);
    expect(lastChildReset).toBeGreaterThan(baseCellPadding);
  });

  it('declares .prose--sm table cell padding before its :first-child and :last-child edge resets', () => {
    const smStart = css.indexOf('/* Compact .prose--sm scale overrides */');
    expect(smStart).toBeGreaterThan(-1);
    const smCss = css.slice(smStart);

    const smBaseCellPadding = smCss.indexOf(
      '.prose--sm :where(tbody td, tfoot td):not(:where(.not-prose, .not-prose *))'
    );
    const smFirstChildReset = smCss.indexOf(
      ':where(thead th:first-child, tbody td:first-child, tfoot td:first-child)'
    );
    const smLastChildReset = smCss.indexOf(
      ':where(thead th:last-child, tbody td:last-child, tfoot td:last-child)'
    );

    expect(smBaseCellPadding).toBeGreaterThan(-1);
    expect(smFirstChildReset).toBeGreaterThan(smBaseCellPadding);
    expect(smLastChildReset).toBeGreaterThan(smBaseCellPadding);
  });
});
