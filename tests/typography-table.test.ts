import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Prose table padding cascade order', () => {
  const css = fs.readFileSync(path.resolve('src/styles/typography.css'), 'utf8');

  it('declares base tbody cell padding before :first-child and :last-child edge resets', () => {
    const baseCellPadding = css.indexOf(
      '.prose :where(tbody td):not(:where(.not-prose, .not-prose *))'
    );
    const firstChildReset = css.indexOf(
      '.prose :where(thead th:first-child, tbody td:first-child):not(:where(.not-prose, .not-prose *))'
    );
    const lastChildReset = css.indexOf(
      '.prose :where(thead th:last-child, tbody td:last-child):not(:where(.not-prose, .not-prose *))'
    );

    expect(baseCellPadding).toBeGreaterThan(-1);
    expect(firstChildReset).toBeGreaterThan(baseCellPadding);
    expect(lastChildReset).toBeGreaterThan(baseCellPadding);
  });
});
