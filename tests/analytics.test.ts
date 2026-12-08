import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  classifyLinkClick,
  classifyProfileLink,
  extractLinkText,
  resolveLinkSection,
  trackEvent,
} from '../src/lib/analytics';

interface AnalyticsRunOptions {
  hostname?: string;
  search?: string;
  webdriver?: boolean;
  initialOptOut?: string | null;
}

function loadAnalyticsInlineScript(): string {
  const source = readFileSync(resolve(process.cwd(), 'src/components/Analytics.astro'), 'utf8');
  const match = source.match(/<script\b[^>]*>([\s\S]*?)<\/script>/);
  if (!match) {
    throw new Error('Could not find inline script in src/components/Analytics.astro');
  }
  return match[1];
}

function runAnalyticsScript(options: AnalyticsRunOptions = {}) {
  const store = new Map<string, string>();
  if (options.initialOptOut !== undefined && options.initialOptOut !== null) {
    store.set('ga_opt_out', options.initialOptOut);
  }

  const appendedScripts: Array<{ async?: boolean; src?: string }> = [];
  const mockWindow: Record<string, unknown> = {
    location: {
      hostname: options.hostname ?? 'eddiewelker.com',
      search: options.search ?? '',
    },
  };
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

  return { mockWindow, store, appendedScripts };
}

describe('Analytics.astro inline script', () => {
  it('loads gtag.js and Clarity on production host for normal browsers', () => {
    const { mockWindow, appendedScripts } = runAnalyticsScript({
      hostname: 'eddiewelker.com',
      webdriver: false,
    });

    expect(typeof mockWindow.gtag).toBe('function');
    expect(Array.isArray(mockWindow.dataLayer)).toBe(true);
    expect(typeof mockWindow.clarity).toBe('function');
    expect(appendedScripts).toHaveLength(2);
    expect(appendedScripts[0].async).toBe(true);
    expect(appendedScripts[0].src).toBe('https://www.googletagmanager.com/gtag/js?id=G-19CWWGK0FL');
    expect(appendedScripts[1].async).toBe(true);
    expect(appendedScripts[1].src).toBe('https://www.clarity.ms/tag/v3zc1i6h5v');
  });

  it('skips GA4 and Clarity initialization when navigator.webdriver is true', () => {
    const { mockWindow, appendedScripts } = runAnalyticsScript({
      hostname: 'eddiewelker.com',
      webdriver: true,
    });

    expect(mockWindow.gtag).toBeUndefined();
    expect(mockWindow.dataLayer).toBeUndefined();
    expect(mockWindow.clarity).toBeUndefined();
    expect(appendedScripts).toHaveLength(0);
  });

  it('still processes ?notrack=1 before exiting for webdriver or prod checks', () => {
    const { mockWindow, store, appendedScripts } = runAnalyticsScript({
      hostname: 'eddiewelker.com',
      search: '?notrack=1',
      webdriver: true,
    });

    expect(store.get('ga_opt_out')).toBe('1');
    expect(mockWindow.gtag).toBeUndefined();
    expect(mockWindow.clarity).toBeUndefined();
    expect(appendedScripts).toHaveLength(0);
  });

  it('clears opt-out on ?notrack=0 and loads GA4 and Clarity on non-webdriver prod visits', () => {
    const { mockWindow, store, appendedScripts } = runAnalyticsScript({
      hostname: 'www.eddiewelker.com',
      search: '?notrack=0',
      initialOptOut: '1',
      webdriver: false,
    });

    expect(store.has('ga_opt_out')).toBe(false);
    expect(typeof mockWindow.gtag).toBe('function');
    expect(typeof mockWindow.clarity).toBe('function');
    expect(appendedScripts).toHaveLength(2);
  });

  it('skips GA4 and Clarity on preview and localhost hosts', () => {
    const { mockWindow, appendedScripts } = runAnalyticsScript({
      hostname: 'localhost',
      webdriver: false,
    });

    expect(mockWindow.gtag).toBeUndefined();
    expect(mockWindow.clarity).toBeUndefined();
    expect(appendedScripts).toHaveLength(0);
  });
});

describe('analytics client helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('trackEvent no-ops safely when window or gtag is unavailable', () => {
    expect(() => trackEvent('page_not_found', { missing_path: '/nope' })).not.toThrow();

    vi.stubGlobal('window', {});
    expect(() => trackEvent('page_not_found', { missing_path: '/nope' })).not.toThrow();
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
  });

  it('wires UI interaction tracking for search, code copy, sports tabs, and recipe print', () => {
    const pagefind = readFileSync(resolve(process.cwd(), 'src/components/Pagefind.astro'), 'utf8');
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
});
