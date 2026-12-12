import { describe, it, expect } from 'vitest';
import fs from 'fs/promises';
import path from 'path';

const ASTRO_LIFECYCLE_EVENTS = new Set([
  'astro:page-load',
  'astro:before-swap',
  'astro:after-swap',
  'DOMContentLoaded',
]);

// Head-only inline scripts execute once per document, not on View Transitions body swaps.
const HEAD_ONLY_INLINE_SCRIPTS = new Set([
  'src/components/Head.astro',
  'src/components/Analytics.astro',
]);

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

async function listSourceFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listSourceFiles(fullPath)));
    } else if (
      /\.(astro|ts|js|mjs)$/.test(entry.name) &&
      !/\.test\.(ts|js|mjs)$/.test(entry.name)
    ) {
      files.push(fullPath);
    }
  }

  return files;
}

function auditEventListeners(relPath, rawSource) {
  const source = stripComments(rawSource);
  const violations = [];

  // 1. No duplicate window/document addEventListener calls for the same event in a single file
  const globalListenerPattern =
    /(?:^|[^\w$.])(window|document)\s*\.\s*addEventListener\(\s*(['"`])([^'"`]+)\2/gm;
  const counts = new Map();
  const nonLifecycleGlobals = [];

  for (const match of source.matchAll(globalListenerPattern)) {
    const [, target, , eventName] = match;
    const key = `${target}.${eventName}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (!ASTRO_LIFECYCLE_EVENTS.has(eventName)) {
      nonLifecycleGlobals.push(key);
    }
  }

  for (const [key, count] of counts.entries()) {
    if (count > 1) {
      violations.push(`${relPath}: duplicate global listener "${key}" registered ${count} times`);
    }
  }

  // 2. No document.body.addEventListener (View Transitions swaps <body> on soft navigation)
  if (/document\s*\.\s*body(?:\?\.|\.)addEventListener\s*\(/.test(source)) {
    violations.push(
      `${relPath}: uses document.body.addEventListener (use document.addEventListener or clean up on astro:before-swap)`
    );
  }

  // 3. Files registering astro:page-load that attach global listeners must clean them up
  const usesPageLoad = /addEventListener\(\s*['"]astro:page-load['"]/.test(source);
  if (usesPageLoad && nonLifecycleGlobals.length > 0) {
    const hasAbortCleanup =
      source.includes('AbortController') &&
      /addEventListener\(\s*['"]astro:before-swap['"]/.test(source);
    const hasRemoveCleanup = source.includes('removeEventListener');
    if (!hasAbortCleanup && !hasRemoveCleanup) {
      violations.push(
        `${relPath}: registers astro:page-load with global listener(s) (${nonLifecycleGlobals.join(', ')}) without AbortController + astro:before-swap or removeEventListener cleanup`
      );
    }
  }

  // 4. Inline scripts outside <head> that bind listeners must guard against re-execution
  if (!HEAD_ONLY_INLINE_SCRIPTS.has(relPath)) {
    const inlineScriptPattern = /<script\b[^>]*\bis:inline\b[^>]*>([\s\S]*?)<\/script>/gi;
    for (const match of source.matchAll(inlineScriptPattern)) {
      const scriptBody = match[1];
      if (!scriptBody.includes('addEventListener')) continue;
      const hasGuard = /window\.__[A-Za-z0-9_]+|dataset\.[A-Za-z0-9_]+/.test(scriptBody);
      if (!hasGuard) {
        violations.push(
          `${relPath}: <script is:inline> calls addEventListener without an idempotency guard (e.g. window.__*Bound)`
        );
      }
    }
  }

  return violations;
}

describe('Astro View Transitions Lifecycle', () => {
  it('repo-wide listener audit passes for all source files in src/', async () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const files = await listSourceFiles(srcRoot);
    const allViolations = [];

    for (const filePath of files) {
      const relPath = path.relative(process.cwd(), filePath).replaceAll(path.sep, '/');
      const content = await fs.readFile(filePath, 'utf-8');
      allViolations.push(...auditEventListeners(relPath, content));
    }

    expect(allViolations).toEqual([]);
  });

  it('listener audit catches duplicate globals, body delegation, leaks, and unguarded inline scripts', () => {
    expect(
      auditEventListeners(
        'src/example.astro',
        `window.addEventListener('beforeprint', a); window.addEventListener('beforeprint', b);`
      )
    ).toEqual([
      'src/example.astro: duplicate global listener "window.beforeprint" registered 2 times',
    ]);

    expect(
      auditEventListeners('src/example.astro', `document.body.addEventListener('click', handler);`)
    ).toHaveLength(1);

    expect(
      auditEventListeners(
        'src/example.astro',
        `document.addEventListener('astro:page-load', () => { window.addEventListener('scroll', onScroll); });`
      )
    ).toHaveLength(1);

    expect(
      auditEventListeners(
        'src/example.astro',
        `<script is:inline>document.addEventListener('keydown', onKey);</script>`
      )
    ).toHaveLength(1);
  });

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
