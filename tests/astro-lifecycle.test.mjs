import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Extract the canonical list of Astro View Transition events directly from
 * the installed @astrojs/runtime DocumentEventMap type declaration.
 */
function loadAstroFrameworkTransitionEvents() {
  const dtsPath = path.resolve(
    process.cwd(),
    'node_modules/@astrojs/runtime/dist/internal/types/public/view-transitions.d.ts'
  );
  const content = fs.readFileSync(dtsPath, 'utf-8');
  const mapMatch = content.match(/interface DocumentEventMap\s*\{([\s\S]*?)\}/);
  if (!mapMatch) {
    throw new Error(`Could not find DocumentEventMap in ${dtsPath}`);
  }
  return [...mapMatch[1].matchAll(/['"](astro:[^'"]+)['"]\s*:/g)].map((m) => m[1]);
}

const ASTRO_FRAMEWORK_TRANSITION_EVENTS = loadAstroFrameworkTransitionEvents();
const ASTRO_FRAMEWORK_EVENT_SET = new Set(ASTRO_FRAMEWORK_TRANSITION_EVENTS);
const ASTRO_LIFECYCLE_EVENTS = new Set([...ASTRO_FRAMEWORK_TRANSITION_EVENTS, 'DOMContentLoaded']);

// Head-only inline scripts execute once per document, not on View Transitions body swaps.
const HEAD_ONLY_INLINE_SCRIPTS = new Set([
  'src/components/Head.astro',
  'src/components/Analytics.astro',
]);

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

function listSourceFilesSync(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listSourceFilesSync(fullPath));
    } else if (
      /\.(astro|ts|js|mjs)$/.test(entry.name) &&
      !/\.test\.(ts|js|mjs)$/.test(entry.name)
    ) {
      files.push(fullPath);
    }
  }

  return files.sort();
}

function listHtmlRouteEntrypointsSync() {
  const pagesRoot = path.resolve(process.cwd(), 'src/pages');
  const routes = [];

  function walkPages(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walkPages(fullPath);
      } else if (/\.(astro|md|mdx)$/.test(entry.name)) {
        routes.push(path.relative(process.cwd(), fullPath).replaceAll(path.sep, '/'));
      }
    }
  }
  walkPages(pagesRoot);

  // Also include routes injected via astro.config.mjs (e.g. src/templates/*.astro)
  const astroConfig = fs.readFileSync(path.resolve(process.cwd(), 'astro.config.mjs'), 'utf-8');
  for (const match of astroConfig.matchAll(/entrypoint:\s*['"]\.\/([^'"]+)['"]/g)) {
    routes.push(match[1]);
  }

  return [...new Set(routes)].sort();
}

function extractExecutableScripts(source) {
  const scripts = [];
  for (const match of source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = match[1];
    const body = match[2];
    if (/type\s*=\s*['"]application\/(?:ld\+)?json['"]/i.test(attrs)) continue;
    scripts.push({ attrs, body, isInline: /\bis:inline\b/i.test(attrs) });
  }
  return scripts;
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

  // 2. Every astro:* event referenced in addEventListener must exist in Astro's DocumentEventMap
  for (const match of source.matchAll(/addEventListener\(\s*(['"`])(astro:[^'"`]+)\1/g)) {
    const eventName = match[2];
    if (!ASTRO_FRAMEWORK_EVENT_SET.has(eventName)) {
      violations.push(
        `${relPath}: unknown Astro transition event "${eventName}" (expected one of: ${ASTRO_FRAMEWORK_TRANSITION_EVENTS.join(', ')})`
      );
    }
  }

  // 3. No document.body.addEventListener (View Transitions swaps <body> on soft navigation)
  if (/document\s*\.\s*body(?:\?\.|\.)addEventListener\s*\(/.test(source)) {
    violations.push(
      `${relPath}: uses document.body.addEventListener (use document.addEventListener or clean up on astro:before-swap)`
    );
  }

  // 4. Files registering astro:page-load that attach global listeners must clean them up
  const usesPageLoad = /addEventListener\(\s*['"]astro:page-load['"]/.test(source);
  const usesBeforeSwap = /addEventListener\(\s*['"]astro:before-swap['"]/.test(source);
  if (usesPageLoad && nonLifecycleGlobals.length > 0) {
    const hasAbortCleanup = source.includes('AbortController') && usesBeforeSwap;
    const hasRemoveCleanup = source.includes('removeEventListener');
    if (!hasAbortCleanup && !hasRemoveCleanup) {
      violations.push(
        `${relPath}: registers astro:page-load with global listener(s) (${nonLifecycleGlobals.join(', ')}) without AbortController + astro:before-swap or removeEventListener cleanup`
      );
    }
  }

  // 5. Files registering astro:page-load that use AbortController or timers must tear down on astro:before-swap
  const allocatesControllerOrTimer =
    /\bnew\s+AbortController\s*\(/.test(source) || /\b(?:setTimeout|setInterval)\s*\(/.test(source);
  if (usesPageLoad && allocatesControllerOrTimer && !usesBeforeSwap) {
    // Allow Analytics.astro in <head> which manages its own one-time dwell timer, not per-page state
    if (!HEAD_ONLY_INLINE_SCRIPTS.has(relPath)) {
      violations.push(
        `${relPath}: uses astro:page-load with AbortController or timers without astro:before-swap teardown`
      );
    }
  }

  // 6. Route-level scripts (src/pages/, src/templates/) touching DOM must hook View Transitions or delegate on document
  if (/^src\/(?:pages|templates)\//.test(relPath) && relPath.endsWith('.astro')) {
    for (const script of extractExecutableScripts(source)) {
      const touchesDom =
        /\bdocument\.(?:getElementById|querySelector|querySelectorAll)\s*\(/.test(script.body) ||
        /\.addEventListener\s*\(/.test(script.body);
      if (!touchesDom) continue;
      const hooksLifecycle =
        /addEventListener\(\s*['"](?:astro:page-load|astro:after-swap)['"]/.test(script.body);
      const delegatesOnDocument =
        /document\.addEventListener\(\s*['"](?!DOMContentLoaded)[^'"]+['"]/.test(script.body);
      if (!hooksLifecycle && !delegatesOnDocument) {
        violations.push(
          `${relPath}: route-level <script> touches DOM without hooking astro:page-load / astro:after-swap or delegating on document`
        );
      }
    }
  }

  // 7. Inline scripts outside <head> that bind listeners must guard against re-execution
  if (!HEAD_ONLY_INLINE_SCRIPTS.has(relPath)) {
    for (const script of extractExecutableScripts(source)) {
      if (!script.isInline || !script.body.includes('addEventListener')) continue;
      const hasGuard = /window\.__[A-Za-z0-9_]+|dataset\.[A-Za-z0-9_]+/.test(script.body);
      if (!hasGuard) {
        violations.push(
          `${relPath}: <script is:inline> calls addEventListener without an idempotency guard (e.g. window.__*Bound)`
        );
      }
    }
  }

  // 8. Capture-phase listeners removed via removeEventListener must pass matching capture: true
  if (
    /addEventListener\([\s\S]*?capture\s*:\s*true/.test(source) &&
    /removeEventListener\(/.test(source) &&
    !/removeEventListener\([\s\S]*?capture\s*:\s*true/.test(source)
  ) {
    violations.push(
      `${relPath}: attaches a capture: true listener but removeEventListener does not pass capture: true`
    );
  }

  return violations;
}

const allSourceFiles = listSourceFilesSync(path.resolve(process.cwd(), 'src')).map((fullPath) => ({
  fullPath,
  relPath: path.relative(process.cwd(), fullPath).replaceAll(path.sep, '/'),
}));

const allHtmlRouteEntrypoints = listHtmlRouteEntrypointsSync();

describe('Astro View Transitions Lifecycle', () => {
  it('loads Astro framework transition events from @astrojs/runtime DocumentEventMap', () => {
    expect(ASTRO_FRAMEWORK_TRANSITION_EVENTS).toEqual(
      expect.arrayContaining([
        'astro:before-preparation',
        'astro:after-preparation',
        'astro:before-swap',
        'astro:after-swap',
        'astro:page-load',
      ])
    );
  });

  // Parameterized over Astro's own DocumentEventMap transition event list
  it.each(ASTRO_FRAMEWORK_TRANSITION_EVENTS)(
    'audit recognizes framework transition event "%s" without false positives',
    (eventName) => {
      // Guards against: ASTRO_LIFECYCLE_EVENTS drifting out of sync with installed Astro version.
      const sample = `document.addEventListener('${eventName}', () => {});`;
      expect(auditEventListeners('src/components/Sample.astro', sample)).toEqual([]);
    }
  );

  // Parameterized over every source file in src/
  it.each(allSourceFiles)(
    'passes View Transitions lifecycle audit for $relPath',
    ({ fullPath, relPath }) => {
      // Guards against: soft-nav breakage, leaked timers/listeners, or event typos in any src/ file.
      const content = fs.readFileSync(fullPath, 'utf-8');
      expect(auditEventListeners(relPath, content)).toEqual([]);
    }
  );

  // Parameterized over every HTML route entrypoint (src/pages/ + astro.config.mjs injectRoute)
  it.each(allHtmlRouteEntrypoints)(
    'route entrypoint %s mounts Layout or PageLayout (ensuring ClientRouter + Analytics)',
    (relPath) => {
      // Guards against: a new static or SSR route bypassing Layout.astro and losing ClientRouter/GA4.
      const content = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf-8');
      const usesSharedLayout =
        /import\s+Layout\s+from\s+['"][^'"]*Layout\.astro['"]/.test(content) ||
        /layout:\s*\S*PageLayout\.astro/.test(content) ||
        (/import\s+\{\s*ClientRouter\s*\}\s+from\s+['"]astro:transitions['"]/.test(content) &&
          /import\s+Analytics\s+from\s+['"][^'"]*Analytics\.astro['"]/.test(content));
      expect(
        usesSharedLayout,
        `${relPath} must use Layout.astro, PageLayout.astro, or mount both ClientRouter and Analytics.astro`
      ).toBe(true);
    }
  );

  it('listener audit catches duplicate globals, unknown astro:* events, body delegation, leaks, missing teardown, unhooked route scripts, unguarded inline scripts, and capture mismatch', () => {
    expect(
      auditEventListeners(
        'src/example.astro',
        `window.addEventListener('beforeprint', a); window.addEventListener('beforeprint', b);`
      )
    ).toEqual([
      'src/example.astro: duplicate global listener "window.beforeprint" registered 2 times',
    ]);

    expect(
      auditEventListeners(
        'src/example.astro',
        `document.addEventListener('astro:pageload', () => {});`
      )
    ).toEqual([expect.stringContaining('unknown Astro transition event "astro:pageload"')]);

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
        'src/templates/Example.astro',
        `<script>
          function init() { const c = new AbortController(); setTimeout(() => {}, 100); }
          document.addEventListener('astro:page-load', init);
        </script>`
      )
    ).toEqual([
      expect.stringContaining('AbortController or timers without astro:before-swap teardown'),
    ]);

    expect(
      auditEventListeners(
        'src/pages/example.astro',
        `<script>document.getElementById('btn')?.addEventListener('click', () => {});</script>`
      )
    ).toEqual([
      expect.stringContaining('route-level <script> touches DOM without hooking astro:page-load'),
    ]);

    expect(
      auditEventListeners(
        'src/example.astro',
        `<script is:inline>document.addEventListener('keydown', onKey);</script>`
      )
    ).toHaveLength(1);

    expect(
      auditEventListeners(
        'src/components/Analytics.astro',
        `window.addEventListener('keydown', fn, { capture: true }); window.removeEventListener('keydown', fn);`
      )
    ).toEqual([expect.stringContaining('removeEventListener does not pass capture: true')]);
  });

  it('gas page script initializes on astro:page-load and tears down timers/controller on astro:before-swap', () => {
    // Guards against: GasRegionItem leaking filterTimer or firing stale calculateDistances callbacks after soft nav.
    const filePath = path.resolve(process.cwd(), 'src/templates/GasRegionItem.astro');
    const content = fs.readFileSync(filePath, 'utf-8');

    expect(/function initGasPage\(\) \{/.test(content)).toBe(true);
    expect(/function teardownGasPage\(\) \{/.test(content)).toBe(true);
    expect(content).toContain("document.addEventListener('astro:page-load', initGasPage);");
    expect(content).toContain("document.addEventListener('astro:before-swap', teardownGasPage);");
    expect(content).toContain('if (signal.aborted) return;');
  });

  it('sports page script initializes on astro:page-load and tears down on astro:before-swap', () => {
    const filePath = path.resolve(process.cwd(), 'src/pages/sports.astro');
    const content = fs.readFileSync(filePath, 'utf-8');

    expect(/function initSportsPage\(\) \{/.test(content)).toBe(true);
    expect(content).toContain("document.addEventListener('astro:page-load', initSportsPage);");
    expect(content).toContain('new AbortController()');
    expect(content).toContain("document.addEventListener('astro:before-swap', teardownSportsPage)");
  });

  it('recipe page registers beforeprint once and wires print button cleanly', () => {
    // Guards against: duplicate beforeprint listener in RecipeItem.astro double-counting GA4 print events
    const filePath = path.resolve(process.cwd(), 'src/templates/RecipeItem.astro');
    const content = fs.readFileSync(filePath, 'utf-8');

    const beforePrintMatches = content.match(/addEventListener\(\s*['"]beforeprint['"]/g) ?? [];
    expect(beforePrintMatches).toHaveLength(1);
    expect(content).toContain('id="recipe-print-btn"');
    expect(content).toContain('window.print()');
    expect(content).toContain("document.addEventListener('astro:before-swap'");
  });

  it('pagefind inline script guards against duplicates and closes modal cleanly across View Transitions', () => {
    // Guards against: PageFind.astro stacking listeners or leaving the persisted search modal open on soft nav.
    const filePath = path.resolve(process.cwd(), 'src/components/PageFind.astro');
    const content = fs.readFileSync(filePath, 'utf-8');

    expect(content).toContain('window.__pagefindUiBound');
    const keydownMatches = content.match(/addEventListener\(\s*['"]keydown['"]/g) ?? [];
    expect(keydownMatches).toHaveLength(1);
    expect(content).toContain("closest('.pagefind-ui__result-link')");
    expect(content).toContain("document.addEventListener('astro:before-swap', closePagefind);");
  });

  it('news list delegates on document and head guards copy-code button insertion', () => {
    // Guards against: NewsList click delegation breaking after body swap and Head duplicating copy buttons
    const newsList = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/sports/NewsList.astro'),
      'utf-8'
    );
    const head = fs.readFileSync(path.resolve(process.cwd(), 'src/components/Head.astro'), 'utf-8');

    expect(newsList).not.toContain('document.body.addEventListener');
    expect(newsList).toContain("document.addEventListener('click'");
    expect(head).toContain("codeBlock.querySelector('.copy-code')");
  });
});
