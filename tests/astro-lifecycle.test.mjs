import { describe, it, expect } from 'vitest';
import fs from 'fs/promises';
import path from 'path';

describe('Astro View Transitions Lifecycle', () => {
  it('gas page script should be initialized with astro:page-load', async () => {
    const filePath = path.resolve(process.cwd(), 'src/templates/GasRegionItem.astro');
    const content = await fs.readFile(filePath, 'utf-8');

    // This test ensures the client-side script on the gas page is compatible with
    // Astro's View Transitions. It must wrap its logic in an init function (or import it) and
    // attach it to the `astro:page-load` event.

    // Check for inline definition OR import
    const hasInitFunction =
      /function initGasPage\(\) {/.test(content) ||
      /import\s+\{\s*initGasPage\s*\}\s+from/.test(content);
    const hasEventListener = /document\.addEventListener\('astro:page-load', initGasPage\);/.test(
      content
    );

    expect(hasInitFunction, 'The gas page script must contain or import `initGasPage`').toBe(true);

    expect(
      hasEventListener,
      'The gas page script must register `initGasPage` with `astro:page-load`'
    ).toBe(true);
  });

  it('sports page script should be initialized with astro:page-load', async () => {
    const filePath = path.resolve(process.cwd(), 'src/pages/sports.astro');
    const content = await fs.readFile(filePath, 'utf-8');

    // This test ensures the client-side script on the sports page is compatible with
    // Astro's View Transitions.
    const hasInitFunction = /function initSportsPage\(\) {/.test(content);
    const hasEventListener =
      /document\.addEventListener\('astro:page-load', initSportsPage\);/.test(content);

    expect(
      hasInitFunction,
      'The sports page script must contain a `function initSportsPage() { ... }`'
    ).toBe(true);

    expect(
      hasEventListener,
      'The sports page script must register `initSportsPage` with `astro:page-load`'
    ).toBe(true);
    expect(content).toContain('new AbortController()');
    expect(content).toContain("document.addEventListener('astro:before-swap', teardownSportsPage)");
  });

  it('recipe page registers beforeprint once and wires print button cleanly', async () => {
    // Guards against: duplicate beforeprint listener in RecipeItem.astro double-counting GA4 print events
    const filePath = path.resolve(process.cwd(), 'src/templates/RecipeItem.astro');
    const content = await fs.readFile(filePath, 'utf-8');

    const beforePrintMatches = content.match(/addEventListener\(\s*['"]beforeprint['"]/g) ?? [];
    expect(beforePrintMatches).toHaveLength(1);
    expect(content).toContain('id="recipe-print-btn"');
    expect(content).toContain('window.print()');
    expect(content).toContain("document.addEventListener('astro:before-swap'");
  });

  it('pagefind inline script guards against duplicate listener binding across navigations', async () => {
    // Guards against: PageFind.astro inline script stacking listeners on persisted elements after soft nav
    const filePath = path.resolve(process.cwd(), 'src/components/PageFind.astro');
    const content = await fs.readFile(filePath, 'utf-8');

    expect(content).toContain('window.__pagefindUiBound');
    const keydownMatches = content.match(/addEventListener\(\s*['"]keydown['"]/g) ?? [];
    expect(keydownMatches).toHaveLength(1);
  });

  it('news list delegates on document and head guards copy-code button insertion', async () => {
    // Guards against: NewsList click delegation breaking after body swap and Head duplicating copy buttons
    const newsList = await fs.readFile(
      path.resolve(process.cwd(), 'src/components/sports/NewsList.astro'),
      'utf-8'
    );
    const head = await fs.readFile(
      path.resolve(process.cwd(), 'src/components/Head.astro'),
      'utf-8'
    );

    expect(newsList).not.toContain('document.body.addEventListener');
    expect(newsList).toContain("document.addEventListener('click'");
    expect(head).toContain("codeBlock.querySelector('.copy-code')");
  });
});
