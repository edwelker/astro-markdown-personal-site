import { readdirSync, readFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bindClickTracking,
  classifyLinkClick,
  classifyProfileLink,
  extractLinkText,
  resolveLinkSection,
  trackEvent,
} from '../src/lib/analytics';

interface AnalyticsRunOptions {
  hostname?: string;
  pathname?: string;
  search?: string;
  hash?: string;
  title?: string;
  webdriver?: boolean;
  initialOptOut?: string | null;
  visibilityState?: 'visible' | 'hidden';
  outerWidth?: number;
  outerHeight?: number;
  initialQueue?: Array<[string, Record<string, string | number | boolean>]>;
}

type MockEvent = { isTrusted?: boolean } | null;
type ListenerEntry = { fn: (evt?: MockEvent) => void; capture: boolean };

function loadAnalyticsInlineScript(): string {
  const source = readFileSync(resolve(process.cwd(), 'src/components/Analytics.astro'), 'utf8');
  const match = source.match(/<script\b[^>]*>([\s\S]*?)<\/script>/);
  if (!match) {
    throw new Error('Could not find inline script in src/components/Analytics.astro');
  }
  return match[1];
}

function extractHumanEventsFromSource(): string[] {
  const script = loadAnalyticsInlineScript();
  const match = script.match(/const HUMAN_EVENTS\s*=\s*\[([^\]]+)\]/);
  if (!match) {
    throw new Error('Could not find HUMAN_EVENTS in src/components/Analytics.astro');
  }
  return [...match[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]);
}

interface DiscoveredAnalyticsEvent {
  file: string;
  mechanism: 'trackEvent' | 'direct-gtag';
  eventName: string;
}

function walkSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkSourceFiles(fullPath));
    } else if (
      /\.(astro|ts|js|mjs)$/.test(entry.name) &&
      !/\.test\.(ts|js|mjs)$/.test(entry.name)
    ) {
      files.push(fullPath);
    }
  }
  return files.sort();
}

function discoverAnalyticsEventCallSites(): DiscoveredAnalyticsEvent[] {
  const srcRoot = resolve(process.cwd(), 'src');
  const found: DiscoveredAnalyticsEvent[] = [];

  for (const fullPath of walkSourceFiles(srcRoot)) {
    const relPath = relative(process.cwd(), fullPath).replaceAll(sep, '/');
    if (relPath === 'src/components/Analytics.astro') continue;
    const source = readFileSync(fullPath, 'utf8');

    for (const match of source.matchAll(/trackEvent\(\s*['"]([^'"]+)['"]/g)) {
      found.push({ file: relPath, mechanism: 'trackEvent', eventName: match[1] });
    }
    for (const match of source.matchAll(
      /window\.gtag\?\.\(\s*['"]event['"]\s*,\s*['"]([^'"]+)['"]/g
    )) {
      found.push({ file: relPath, mechanism: 'direct-gtag', eventName: match[1] });
    }
  }

  // Deduplicate identical (file, mechanism, eventName) tuples for crisp parameterized test names
  const seen = new Set<string>();
  return found.filter((item) => {
    const key = `${item.file}::${item.mechanism}::${item.eventName}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function getCaptureFlag(options?: boolean | { capture?: boolean }): boolean {
  if (typeof options === 'boolean') return options;
  return Boolean(options?.capture);
}

function runAnalyticsScript(options: AnalyticsRunOptions = {}) {
  const store = new Map<string, string>();
  if (options.initialOptOut !== undefined && options.initialOptOut !== null) {
    store.set('ga_opt_out', options.initialOptOut);
  }

  const appendedScripts: Array<{ async?: boolean; src?: string }> = [];
  const windowListeners = new Map<string, ListenerEntry[]>();
  const docListeners = new Map<string, ListenerEntry[]>();
  const timers = new Map<number, { fn: () => void; delay: number }>();
  let nextTimerId = 1;

  const locationObj = {
    hostname: options.hostname ?? 'eddiewelker.com',
    pathname: options.pathname ?? '/',
    search: options.search ?? '',
    hash: options.hash ?? '',
    get href() {
      return `https://${this.hostname}${this.pathname}${this.search}${this.hash}`;
    },
  };

  const addListener = (
    map: Map<string, ListenerEntry[]>,
    event: string,
    fn: (evt?: MockEvent) => void,
    opts?: boolean | { capture?: boolean }
  ) => {
    const capture = getCaptureFlag(opts);
    const list = map.get(event) ?? [];
    if (!list.some((item) => item.fn === fn && item.capture === capture)) {
      list.push({ fn, capture });
      map.set(event, list);
    }
  };

  const removeListener = (
    map: Map<string, ListenerEntry[]>,
    event: string,
    fn: (evt?: MockEvent) => void,
    opts?: boolean | { capture?: boolean }
  ) => {
    const capture = getCaptureFlag(opts);
    const list = map.get(event);
    if (!list) return;
    map.set(
      event,
      list.filter((item) => !(item.fn === fn && item.capture === capture))
    );
  };

  const mockWindow: Record<string, unknown> = {
    location: locationObj,
    outerWidth: options.outerWidth ?? 1440,
    outerHeight: options.outerHeight ?? 900,
    addEventListener: (
      event: string,
      fn: (evt?: MockEvent) => void,
      opts?: boolean | { capture?: boolean }
    ) => addListener(windowListeners, event, fn, opts),
    removeEventListener: (
      event: string,
      fn: (evt?: MockEvent) => void,
      opts?: boolean | { capture?: boolean }
    ) => removeListener(windowListeners, event, fn, opts),
    setTimeout: (fn: () => void, delay: number) => {
      const id = nextTimerId++;
      timers.set(id, { fn, delay });
      return id;
    },
    clearTimeout: (id: number) => {
      timers.delete(id);
    },
  };
  if (options.initialQueue) {
    mockWindow.__analyticsQueue = options.initialQueue.map(([name, params]) => [
      name,
      { ...params },
    ]);
  }

  const mockNavigator = {
    webdriver: options.webdriver ?? false,
  };
  const mockLocalStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
  const mockDocument = {
    title: options.title ?? 'Eddie Welker',
    visibilityState: options.visibilityState ?? 'visible',
    addEventListener: (event: string, fn: () => void, opts?: boolean | { capture?: boolean }) =>
      addListener(docListeners, event, fn, opts),
    removeEventListener: (event: string, fn: () => void, opts?: boolean | { capture?: boolean }) =>
      removeListener(docListeners, event, fn, opts),
    createElement: () => ({ async: false, src: '' }),
    head: {
      appendChild: (node: { async?: boolean; src?: string }) => {
        appendedScripts.push(node);
      },
    },
  };

  const scriptBody = loadAnalyticsInlineScript();
  const fn = new Function(
    'GA_MEASUREMENT_ID',
    'CLARITY_PROJECT_ID',
    'window',
    'navigator',
    'localStorage',
    'document',
    scriptBody
  );
  fn('G-19CWWGK0FL', 'v3zc1i6h5v', mockWindow, mockNavigator, mockLocalStorage, mockDocument);

  const triggerWindowEvent = (event: string, evt: MockEvent = { isTrusted: true }) => {
    for (const entry of [...(windowListeners.get(event) ?? [])]) {
      entry.fn(evt);
    }
  };
  const triggerDocEvent = (event: string) => {
    for (const entry of [...(docListeners.get(event) ?? [])]) {
      entry.fn();
    }
  };
  const navigateTo = (next: {
    pathname?: string;
    search?: string;
    hash?: string;
    title?: string;
  }) => {
    if (next.pathname !== undefined) locationObj.pathname = next.pathname;
    if (next.search !== undefined) locationObj.search = next.search;
    if (next.hash !== undefined) locationObj.hash = next.hash;
    if (next.title !== undefined) mockDocument.title = next.title;
    triggerDocEvent('astro:page-load');
  };
  const setVisibility = (state: 'visible' | 'hidden') => {
    mockDocument.visibilityState = state;
    triggerDocEvent('visibilitychange');
  };
  const flushTimers = () => {
    for (const [id, timer] of [...timers.entries()]) {
      timers.delete(id);
      timer.fn();
    }
  };
  const getGtagCalls = (): unknown[][] => {
    const dl = mockWindow.dataLayer as Array<ArrayLike<unknown>> | undefined;
    return dl ? dl.map((entry) => Array.from(entry)) : [];
  };

  return {
    mockWindow,
    mockDocument,
    store,
    appendedScripts,
    timers,
    windowListeners,
    docListeners,
    triggerWindowEvent,
    triggerDocEvent,
    navigateTo,
    setVisibility,
    flushTimers,
    getGtagCalls,
  };
}

describe('Analytics.astro inline script', () => {
  it('waits for human interaction before loading GA4 and Clarity', () => {
    const { mockWindow, appendedScripts, timers, triggerWindowEvent } = runAnalyticsScript({
      hostname: 'eddiewelker.com',
      webdriver: false,
    });

    // Not loaded synchronously on initial page load and schedules no passive dwell timer
    expect(mockWindow.gtag).toBeUndefined();
    expect(appendedScripts).toHaveLength(0);
    expect(timers.size).toBe(0);

    // Loads once on first human interaction
    triggerWindowEvent('pointerdown');
    expect(typeof mockWindow.gtag).toBe('function');
    expect(Array.isArray(mockWindow.dataLayer)).toBe(true);
    expect(typeof mockWindow.clarity).toBe('function');
    expect(appendedScripts).toHaveLength(2);
    expect(appendedScripts[0].async).toBe(true);
    expect(appendedScripts[0].src).toBe('https://www.googletagmanager.com/gtag/js?id=G-19CWWGK0FL');
    expect(appendedScripts[1].async).toBe(true);
    expect(appendedScripts[1].src).toBe('https://www.clarity.ms/tag/v3zc1i6h5v');
    expect(timers.size).toBe(0);

    // Subsequent events do not double-load scripts
    triggerWindowEvent('scroll');
    expect(appendedScripts).toHaveLength(2);
  });

  // Guards against: passive headless bots triggering GA4/Clarity without any user interaction.
  it('stays unloaded without human interaction even across visibility changes', () => {
    const { mockWindow, appendedScripts, timers, docListeners, setVisibility, flushTimers } =
      runAnalyticsScript({
        hostname: 'eddiewelker.com',
        webdriver: false,
        visibilityState: 'hidden',
      });

    expect(timers.size).toBe(0);
    expect(docListeners.get('visibilitychange') ?? []).toHaveLength(0);

    setVisibility('visible');
    setVisibility('hidden');
    setVisibility('visible');
    flushTimers();

    expect(mockWindow.gtag).toBeUndefined();
    expect(mockWindow.clarity).toBeUndefined();
    expect(appendedScripts).toHaveLength(0);
  });

  it('skips GA4 and Clarity initialization when navigator.webdriver is true', () => {
    const { mockWindow, appendedScripts, timers, triggerWindowEvent } = runAnalyticsScript({
      hostname: 'eddiewelker.com',
      webdriver: true,
    });

    triggerWindowEvent('pointerdown');
    expect(mockWindow.gtag).toBeUndefined();
    expect(mockWindow.dataLayer).toBeUndefined();
    expect(mockWindow.clarity).toBeUndefined();
    expect(appendedScripts).toHaveLength(0);
    expect(timers.size).toBe(0);
  });

  it('still processes ?notrack=1 before exiting for webdriver or prod checks', () => {
    const { mockWindow, store, appendedScripts, timers } = runAnalyticsScript({
      hostname: 'eddiewelker.com',
      search: '?notrack=1',
      webdriver: true,
    });

    expect(store.get('ga_opt_out')).toBe('1');
    expect(mockWindow.gtag).toBeUndefined();
    expect(mockWindow.clarity).toBeUndefined();
    expect(appendedScripts).toHaveLength(0);
    expect(timers.size).toBe(0);
  });

  it('clears opt-out on ?notrack=0 and loads GA4 and Clarity on non-webdriver prod visits', () => {
    const { mockWindow, store, appendedScripts, triggerWindowEvent } = runAnalyticsScript({
      hostname: 'www.eddiewelker.com',
      search: '?notrack=0',
      initialOptOut: '1',
      webdriver: false,
    });

    expect(store.has('ga_opt_out')).toBe(false);
    triggerWindowEvent('scroll');
    expect(typeof mockWindow.gtag).toBe('function');
    expect(typeof mockWindow.clarity).toBe('function');
    expect(appendedScripts).toHaveLength(2);
  });

  it('skips GA4 and Clarity on preview and localhost hosts', () => {
    const { mockWindow, appendedScripts, timers, docListeners, triggerWindowEvent } =
      runAnalyticsScript({
        hostname: 'localhost',
        webdriver: false,
      });

    triggerWindowEvent('pointerdown');
    expect(mockWindow.gtag).toBeUndefined();
    expect(mockWindow.clarity).toBeUndefined();
    expect(appendedScripts).toHaveLength(0);
    expect(timers.size).toBe(0);
    expect(docListeners.get('astro:page-load') ?? []).toHaveLength(0);
  });

  // Guards against: missing GA4 page_view on Astro ClientRouter soft navigations (A -> B -> A)
  // and double-counting on initial astro:page-load or same-page hash jumps.
  it('sends explicit page_view on initial load and ClientRouter soft navigations without double-counting', () => {
    const { triggerWindowEvent, navigateTo, getGtagCalls } = runAnalyticsScript({
      hostname: 'eddiewelker.com',
      pathname: '/recipes/fannie-farmer-cranberry-orange-bread/',
      title: 'Cranberry Orange Bread',
    });

    triggerWindowEvent('scroll');

    expect(getGtagCalls()).toContainEqual(['config', 'G-19CWWGK0FL', { send_page_view: false }]);

    const pageViews = () =>
      getGtagCalls().filter((call) => call[0] === 'event' && call[1] === 'page_view');
    expect(pageViews()).toEqual([
      [
        'event',
        'page_view',
        {
          page_location: 'https://eddiewelker.com/recipes/fannie-farmer-cranberry-orange-bread/',
          page_path: '/recipes/fannie-farmer-cranberry-orange-bread/',
          page_title: 'Cranberry Orange Bread',
        },
      ],
    ]);

    // Initial astro:page-load or same-page hash navigation must not double-count
    navigateTo({ hash: '#ingredients' });
    expect(pageViews()).toHaveLength(1);

    // Soft navigation to /recipes/ and /about/, then back to the recipe
    navigateTo({ pathname: '/recipes/', hash: '', title: 'Recipes' });
    navigateTo({ pathname: '/about/', title: 'About' });
    navigateTo({
      pathname: '/recipes/fannie-farmer-cranberry-orange-bread/',
      title: 'Cranberry Orange Bread',
    });

    expect(pageViews()).toEqual([
      [
        'event',
        'page_view',
        {
          page_location: 'https://eddiewelker.com/recipes/fannie-farmer-cranberry-orange-bread/',
          page_path: '/recipes/fannie-farmer-cranberry-orange-bread/',
          page_title: 'Cranberry Orange Bread',
        },
      ],
      [
        'event',
        'page_view',
        {
          page_location: 'https://eddiewelker.com/recipes/',
          page_path: '/recipes/',
          page_title: 'Recipes',
        },
      ],
      [
        'event',
        'page_view',
        {
          page_location: 'https://eddiewelker.com/about/',
          page_path: '/about/',
          page_title: 'About',
        },
      ],
      [
        'event',
        'page_view',
        {
          page_location: 'https://eddiewelker.com/recipes/fannie-farmer-cranberry-orange-bread/',
          page_path: '/recipes/fannie-farmer-cranberry-orange-bread/',
          page_title: 'Cranberry Orange Bread',
        },
      ],
    ]);
  });

  // Guards against: capture/bubble listener race (e.g. PageFind keydown on document running before
  // Analytics.astro loads window.gtag) and leaking capture-phase listeners after load.
  it.each(extractHumanEventsFromSource())(
    'initializes GA4 in capture phase on "%s", detaches cleanly, and flushes queued events',
    (humanEvent) => {
      const { mockWindow, windowListeners, triggerWindowEvent, getGtagCalls } = runAnalyticsScript({
        hostname: 'eddiewelker.com',
        pathname: '/missing-page',
        title: '404',
        initialQueue: [['page_not_found', { missing_path: '/missing-page' }]],
      });

      const registered = windowListeners.get(humanEvent) ?? [];
      expect(registered).toHaveLength(1);
      expect(registered[0].capture).toBe(true);

      triggerWindowEvent(humanEvent);

      // Matching capture: true removal must leave zero human listeners behind
      for (const evt of extractHumanEventsFromSource()) {
        expect(windowListeners.get(evt) ?? []).toHaveLength(0);
      }

      const eventCalls = getGtagCalls().filter((call) => call[0] === 'event');
      expect(eventCalls).toEqual([
        [
          'event',
          'page_view',
          {
            page_location: 'https://eddiewelker.com/missing-page',
            page_path: '/missing-page',
            page_title: '404',
          },
        ],
        ['event', 'page_not_found', { missing_path: '/missing-page' }],
      ]);
      expect(mockWindow.__analyticsQueue).toEqual([]);
    }
  );

  // Guards against: flushing queued events for webdriver bots, opted-out users, or non-prod hosts.
  it.each([
    { label: 'webdriver bot', options: { hostname: 'eddiewelker.com', webdriver: true } },
    { label: 'opted-out user', options: { hostname: 'eddiewelker.com', initialOptOut: '1' } },
    { label: 'localhost dev', options: { hostname: 'localhost' } },
    {
      label: 'zero-chrome headless window',
      options: { hostname: 'eddiewelker.com', outerWidth: 0, outerHeight: 0 },
    },
  ])('never flushes queued events or tracks soft navs for $label', ({ options }) => {
    const { mockWindow, triggerWindowEvent, navigateTo, flushTimers } = runAnalyticsScript({
      ...options,
      initialQueue: [['page_not_found', { missing_path: '/nope' }]],
    });

    triggerWindowEvent('pointerdown');
    flushTimers();
    navigateTo({ pathname: '/about/', title: 'About' });

    expect(mockWindow.gtag).toBeUndefined();
    expect(mockWindow.dataLayer).toBeUndefined();
    expect(mockWindow.__analyticsQueue).toHaveLength(1);
  });

  // Guards against: headless browsers firing trusted CDP pointermove on load triggering GA4/Clarity.
  it('does not register or load GA4/Clarity on pointermove', () => {
    const { mockWindow, appendedScripts, windowListeners, triggerWindowEvent } = runAnalyticsScript(
      {
        hostname: 'eddiewelker.com',
      }
    );

    expect(windowListeners.get('pointermove') ?? []).toHaveLength(0);
    triggerWindowEvent('pointermove', { isTrusted: true });
    expect(mockWindow.gtag).toBeUndefined();
    expect(mockWindow.clarity).toBeUndefined();
    expect(appendedScripts).toHaveLength(0);
  });

  // Guards against: synthetic script-dispatched events (isTrusted: false) loading GA4/Clarity
  // or detaching listeners before a real user interacts.
  it('ignores untrusted synthetic events and still loads on a subsequent trusted interaction', () => {
    const { mockWindow, appendedScripts, windowListeners, triggerWindowEvent } = runAnalyticsScript(
      {
        hostname: 'eddiewelker.com',
      }
    );

    triggerWindowEvent('pointerdown', { isTrusted: false });
    triggerWindowEvent('scroll', null);
    expect(mockWindow.gtag).toBeUndefined();
    expect(appendedScripts).toHaveLength(0);
    expect(windowListeners.get('pointerdown') ?? []).toHaveLength(1);

    triggerWindowEvent('pointerdown', { isTrusted: true });
    expect(typeof mockWindow.gtag).toBe('function');
    expect(appendedScripts).toHaveLength(2);
  });

  // Guards against: background or prerendered hidden tabs loading GA4/Clarity before becoming visible.
  it('ignores events while document is hidden and loads once visible and interacted with', () => {
    const { mockWindow, appendedScripts, windowListeners, triggerWindowEvent, setVisibility } =
      runAnalyticsScript({
        hostname: 'eddiewelker.com',
        visibilityState: 'hidden',
      });

    triggerWindowEvent('scroll', { isTrusted: true });
    expect(mockWindow.gtag).toBeUndefined();
    expect(appendedScripts).toHaveLength(0);
    expect(windowListeners.get('scroll') ?? []).toHaveLength(1);

    setVisibility('visible');
    triggerWindowEvent('scroll', { isTrusted: true });
    expect(typeof mockWindow.gtag).toBe('function');
    expect(appendedScripts).toHaveLength(2);
  });
});

describe('analytics client helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('trackEvent buffers pre-load events up to a bounded cap when gtag is not yet loaded', () => {
    // Guards against: direct-load lifecycle events (e.g. 404 page_not_found) being dropped before
    // Analytics.astro loads on human interaction or dwell, while preventing unbounded memory growth.
    expect(() => trackEvent('page_not_found', { missing_path: '/nope' })).not.toThrow();

    const stubWin: Record<string, unknown> = {};
    vi.stubGlobal('window', stubWin);

    trackEvent('page_not_found', { missing_path: '/nope', ignored: undefined });
    expect(stubWin.__analyticsQueue).toEqual([['page_not_found', { missing_path: '/nope' }]]);

    for (let i = 0; i < 30; i++) {
      trackEvent('link_click', { idx: i });
    }
    expect((stubWin.__analyticsQueue as unknown[]).length).toBe(20);
  });

  it('delivers pre-load trackEvent calls once Analytics.astro loads on human interaction', () => {
    // Guards against: 404.astro firing page_not_found on astro:page-load before gtag initializes.
    const { mockWindow, triggerWindowEvent, getGtagCalls } = runAnalyticsScript({
      hostname: 'eddiewelker.com',
      pathname: '/broken-link',
      title: '404',
    });

    vi.stubGlobal('window', mockWindow);
    trackEvent('page_not_found', { missing_path: '/broken-link' });
    expect(getGtagCalls()).toEqual([]);

    triggerWindowEvent('scroll');
    const events = getGtagCalls().filter((call) => call[0] === 'event');
    expect(events).toEqual([
      [
        'event',
        'page_view',
        {
          page_location: 'https://eddiewelker.com/broken-link',
          page_path: '/broken-link',
          page_title: '404',
        },
      ],
      ['event', 'page_not_found', { missing_path: '/broken-link' }],
    ]);
  });

  it('trackEvent strips undefined params and calls window.gtag', () => {
    const gtag = vi.fn();
    vi.stubGlobal('window', { gtag });

    trackEvent('recipe_tool_used', {
      recipe_slug: 'instant_pot_chili',
      tool_action: 'scale',
      tool_value: '2',
      unused_field: undefined,
    });

    expect(gtag).toHaveBeenCalledTimes(1);
    expect(gtag).toHaveBeenCalledWith('event', 'recipe_tool_used', {
      recipe_slug: 'instant_pot_chili',
      tool_action: 'scale',
      tool_value: '2',
    });
  });

  it('classifyProfileLink prioritizes explicit data-track attributes across the site', () => {
    expect(
      classifyProfileLink(
        'https://github.com/edwelker',
        { trackProfile: 'github', trackLocation: 'header' },
        '/blog/'
      )
    ).toEqual({
      profile_platform: 'github',
      click_location: 'header',
      link_url: 'https://github.com/edwelker',
    });
  });

  it('classifyProfileLink matches /about/ outbound hiring links and ignores other pages', () => {
    expect(classifyProfileLink('https://www.linkedin.com/in/eddiewelker/', {}, '/about/')).toEqual({
      profile_platform: 'linkedin',
      click_location: 'about',
      link_url: 'https://www.linkedin.com/in/eddiewelker/',
    });

    expect(classifyProfileLink('https://listenbrainz.org/user/edwelker/', {}, '/about/')).toEqual({
      profile_platform: 'listenbrainz',
      click_location: 'about',
      link_url: 'https://listenbrainz.org/user/edwelker/',
    });

    expect(classifyProfileLink('mailto:eddie@eddiewelker.com', {}, '/about/')).toEqual({
      profile_platform: 'email',
      click_location: 'about',
      link_url: 'mailto:eddie@eddiewelker.com',
    });

    expect(classifyProfileLink('/resume.pdf', {}, '/about')).toEqual({
      profile_platform: 'resume',
      click_location: 'about',
      link_url: '/resume.pdf',
    });

    expect(classifyProfileLink('https://github.com/edwelker', {}, '/blog/')).toBeNull();
    expect(classifyProfileLink('https://astro.build', {}, '/about/')).toBeNull();
    expect(classifyProfileLink(null, {}, '/about/')).toBeNull();
    expect(classifyProfileLink('http://[invalid', {}, '/about/')).toBeNull();
    expect(
      classifyProfileLink('https://github.com/edwelker', { trackProfile: 'github' }, '/blog/')
    ).toEqual({
      profile_platform: 'github',
      click_location: 'site',
      link_url: 'https://github.com/edwelker',
    });
  });

  it('classifyLinkClick tracks internal, outbound, and mailto links and ignores no-op hrefs', () => {
    expect(
      classifyLinkClick('/recipes/no-knead-dutch-oven-bread/', {
        text: '  No-Knead   Bread  ',
        section: 'recipes',
        currentUrl: 'https://eddiewelker.com/',
      })
    ).toEqual({
      link_url: '/recipes/no-knead-dutch-oven-bread/',
      link_domain: 'eddiewelker.com',
      link_text: 'No-Knead Bread',
      click_location: 'recipes',
      is_outbound: false,
      page_path: '/',
    });

    expect(
      classifyLinkClick('https://www.eddiewelker.com/about/#work', {
        text: 'more ->',
        section: 'intro',
        currentUrl: 'https://eddiewelker.com/',
      })
    ).toEqual({
      link_url: '/about/#work',
      link_domain: 'www.eddiewelker.com',
      link_text: 'more ->',
      click_location: 'intro',
      is_outbound: false,
      page_path: '/',
    });

    expect(
      classifyLinkClick('https://github.com/edwelker/astro-markdown-personal-site/tree/astro', {
        text: 'Personal Website Github Repo',
        section: 'highlights',
        currentUrl: 'https://eddiewelker.com/',
      })
    ).toEqual({
      link_url: 'https://github.com/edwelker/astro-markdown-personal-site/tree/astro',
      link_domain: 'github.com',
      link_text: 'Personal Website Github Repo',
      click_location: 'highlights',
      is_outbound: true,
      page_path: '/',
    });

    expect(
      classifyLinkClick('mailto:eddie@eddiewelker.com', {
        text: 'Email',
        section: 'footer',
        currentUrl: 'https://eddiewelker.com/about/',
      })
    ).toEqual({
      link_url: 'mailto:eddie@eddiewelker.com',
      link_domain: 'mailto',
      link_text: 'Email',
      click_location: 'footer',
      is_outbound: true,
      page_path: '/about/',
    });

    expect(classifyLinkClick('', {})).toBeNull();
    expect(classifyLinkClick('#', {})).toBeNull();
    expect(classifyLinkClick('javascript:void(0)', {})).toBeNull();
    expect(classifyLinkClick('/recipes/', { currentUrl: 'not-a-valid-url' })).toBeNull();
  });

  it('classifyLinkClick truncates link_url and link_text to GA4 100-char limit', () => {
    const longText = 'A'.repeat(140);
    const longUrl = `https://example.com/${'x'.repeat(120)}`;
    const payload = classifyLinkClick(longUrl, {
      text: longText,
      section: 'posts',
      currentUrl: 'https://eddiewelker.com/',
    });

    expect(payload?.link_text).toHaveLength(100);
    expect(payload?.link_url).toHaveLength(100);
  });

  it('resolveLinkSection prefers explicit tracking attributes, then data-testid, then landmarks', () => {
    const makeAnchor = (attrs: Record<string, string | null>, landmarkTag?: string) =>
      ({
        closest: (selector: string) => {
          if (selector.includes('data-track-section')) {
            const hasAny = Object.values(attrs).some(Boolean);
            return hasAny ? { getAttribute: (name: string) => attrs[name] ?? null } : null;
          }
          return landmarkTag ? { tagName: landmarkTag } : null;
        },
      }) as unknown as Element;

    expect(resolveLinkSection(makeAnchor({ 'data-track-section': 'intro' }))).toBe('intro');
    expect(resolveLinkSection(makeAnchor({ 'data-track-location': 'header' }))).toBe('header');
    expect(resolveLinkSection(makeAnchor({ 'data-testid': 'recipes-section' }))).toBe('recipes');
    expect(resolveLinkSection(makeAnchor({}, 'FOOTER'))).toBe('footer');
    expect(resolveLinkSection(makeAnchor({}))).toBe('page');
  });

  it('extractLinkText falls back from aria-label to textContent to nested img alt', () => {
    const makeAnchor = (aria: string | null, text: string | null, imgAlt: string | null) =>
      ({
        getAttribute: (name: string) => (name === 'aria-label' ? aria : null),
        textContent: text,
        querySelector: () => (imgAlt ? { getAttribute: () => imgAlt } : null),
      }) as unknown as Element;

    expect(extractLinkText(makeAnchor('GitHub Profile', 'Ignored', 'Img'))).toBe('GitHub Profile');
    expect(extractLinkText(makeAnchor(null, '  See All Recipes → ', 'Img'))).toBe(
      'See All Recipes →'
    );
    expect(extractLinkText(makeAnchor(null, '   ', 'Sunset over Patapsco'))).toBe(
      'Sunset over Patapsco'
    );
    expect(extractLinkText(makeAnchor(null, null, null))).toBe('');
  });

  it('bindClickTracking attaches once and dispatches link_click and profile_click events', () => {
    class FakeElement {
      attrs: Record<string, string>;
      textContent: string;
      anchorParent: FakeElement | null;
      constructor(
        attrs: Record<string, string> = {},
        textContent = '',
        anchorParent: FakeElement | null = null
      ) {
        this.attrs = attrs;
        this.textContent = textContent;
        this.anchorParent = anchorParent;
      }
      getAttribute(name: string) {
        return this.attrs[name] ?? null;
      }
      querySelector() {
        return null;
      }
      closest(selector: string) {
        if (selector === 'a') return this.anchorParent;
        if (selector.includes('data-track-section'))
          return this.attrs['data-track-location'] ? this : null;
        return { tagName: 'HEADER' };
      }
    }

    const listeners: Array<(event: { target: unknown }) => void> = [];
    const gtag = vi.fn();
    vi.stubGlobal('Element', FakeElement);
    vi.stubGlobal('document', {
      addEventListener: (_type: string, fn: (event: { target: unknown }) => void) => {
        listeners.push(fn);
      },
    });
    vi.stubGlobal('window', {
      gtag,
      location: { href: 'https://eddiewelker.com/about/', pathname: '/about/' },
    });

    bindClickTracking();
    bindClickTracking();
    expect(listeners).toHaveLength(1);

    const onClick = listeners[0];
    // Ignores non-Element and elements outside an anchor
    onClick({ target: {} });
    onClick({ target: new FakeElement({}, 'plain div', null) });
    expect(gtag).not.toHaveBeenCalled();

    // Emits both link_click and profile_click for tagged profile anchor
    const anchor = new FakeElement(
      {
        href: 'https://github.com/edwelker',
        'data-track-profile': 'github',
        'data-track-location': 'header',
      },
      'GitHub'
    );
    anchor.anchorParent = anchor;
    onClick({ target: anchor });

    expect(gtag).toHaveBeenCalledWith(
      'event',
      'link_click',
      expect.objectContaining({
        link_url: 'https://github.com/edwelker',
        click_location: 'header',
        is_outbound: true,
      })
    );
    expect(gtag).toHaveBeenCalledWith('event', 'profile_click', {
      profile_platform: 'github',
      click_location: 'header',
      link_url: 'https://github.com/edwelker',
    });
  });

  it('wires UI interaction tracking for search, code copy, sports tabs, and recipe print', () => {
    const pagefind = readFileSync(resolve(process.cwd(), 'src/components/PageFind.astro'), 'utf8');
    const head = readFileSync(resolve(process.cwd(), 'src/components/Head.astro'), 'utf8');
    const sports = readFileSync(resolve(process.cwd(), 'src/pages/sports.astro'), 'utf8');
    const recipe = readFileSync(resolve(process.cwd(), 'src/templates/RecipeItem.astro'), 'utf8');

    expect(pagefind).toContain("event', 'search_open'");
    expect(pagefind).toContain("event', 'search'");
    expect(head).toContain("event', 'code_copy'");
    expect(sports).toContain("trackEvent('sports_tab_click'");
    expect(recipe).toContain("'beforeprint'");
    expect(recipe).toContain("tool_action: 'print'");
  });

  // Parameterized over every GA4 custom event call site dynamically discovered across src/.
  const discoveredEvents = discoverAnalyticsEventCallSites();

  it('discovers all custom GA4 event call sites in src/', () => {
    expect(discoveredEvents.length).toBeGreaterThanOrEqual(8);
  });

  it.each(discoveredEvents)(
    'GA4 event "$eventName" in $file ($mechanism) is valid and safe across Analytics lifecycle',
    ({ file, mechanism, eventName }) => {
      // Guards against: invalid GA4 event names or pre-load event drops in newly added features.
      expect(eventName).toMatch(/^[a-z][a-z0-9_]{0,39}$/);

      if (mechanism === 'trackEvent') {
        const { mockWindow, triggerWindowEvent, getGtagCalls } = runAnalyticsScript({
          hostname: 'eddiewelker.com',
          pathname: '/',
          title: 'Home',
        });
        vi.stubGlobal('window', mockWindow);
        trackEvent(eventName, { source_file: file });
        triggerWindowEvent('pointerdown');
        expect(getGtagCalls()).toContainEqual(['event', eventName, { source_file: file }]);
      } else {
        // Direct window.gtag calls are only permitted in <script is:inline> files where module imports
        // aren't available, and Analytics.astro's capture-phase HUMAN_EVENTS initializes gtag first.
        const source = readFileSync(resolve(process.cwd(), file), 'utf8');
        expect(source).toMatch(/<script\b[^>]*\bis:inline\b/);
      }
    }
  );
});
