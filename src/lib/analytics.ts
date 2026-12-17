type AnalyticsEventParams = Record<string, string | number | boolean | undefined>;
type CleanAnalyticsEventParams = Record<string, string | number | boolean>;
type QueuedAnalyticsEvent = [name: string, params: CleanAnalyticsEventParams];

const MAX_ANALYTICS_QUEUE_SIZE = 20;

declare global {
  interface Window {
    gtag?: (
      command: 'event' | 'config' | 'js',
      target: string | Date,
      params?: CleanAnalyticsEventParams
    ) => void;
    dataLayer?: unknown[];
    __analyticsQueue?: QueuedAnalyticsEvent[];
  }
}

/**
 * Safely forward a GA4 event when gtag is loaded, or buffer it briefly until
 * Analytics.astro initializes after a human signal or visible dwell.
 */
export function trackEvent(name: string, params: AnalyticsEventParams = {}): void {
  if (typeof window === 'undefined') return;
  const cleaned: CleanAnalyticsEventParams = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  if (typeof window.gtag === 'function') {
    window.gtag('event', name, cleaned);
    return;
  }
  // Buffer early lifecycle events (e.g. 404 page_not_found) so Analytics.astro flushes them once loaded.
  const queue = (window.__analyticsQueue = window.__analyticsQueue || []);
  if (queue.length < MAX_ANALYTICS_QUEUE_SIZE) {
    queue.push([name, cleaned]);
  }
}

const PROFILE_HOSTS: Array<[RegExp, string]> = [
  [/^(?:www\.)?github\.com$/i, 'github'],
  [/^(?:www\.)?linkedin\.com$/i, 'linkedin'],
  [/^(?:www\.)?instagram\.com$/i, 'instagram'],
  [/^(?:www\.)?flickr\.com$/i, 'flickr'],
  [/^(?:www\.)?strava\.com$/i, 'strava'],
  [/^(?:www\.)?listenbrainz\.org$/i, 'listenbrainz'],
  [/^(?:www\.)?last\.fm$/i, 'lastfm'],
  [/^open\.spotify\.com$/i, 'spotify'],
  [/^bsky\.app$/i, 'bluesky'],
];

type ProfileClickMatch = {
  profile_platform: string;
  click_location: string;
  link_url: string;
};

/**
 * Classify a clicked anchor as a tracked profile/hiring link when explicitly tagged
 * or when located on /about/.
 */
export function classifyProfileLink(
  href: string | null | undefined,
  dataset: { trackProfile?: string; trackLocation?: string } = {},
  pathname: string = ''
): ProfileClickMatch | null {
  if (!href) return null;

  if (dataset.trackProfile) {
    return {
      profile_platform: dataset.trackProfile,
      click_location: dataset.trackLocation || 'site',
      link_url: href,
    };
  }

  const normalizedPath = pathname.replace(/\/+$/, '') || '/';
  if (normalizedPath !== '/about') return null;

  if (href.startsWith('mailto:')) {
    return { profile_platform: 'email', click_location: 'about', link_url: href };
  }

  if (/resume|\.pdf(?:$|\?)/i.test(href)) {
    return { profile_platform: 'resume', click_location: 'about', link_url: href };
  }

  try {
    const url = new URL(href, 'https://eddiewelker.com');
    for (const [pattern, platform] of PROFILE_HOSTS) {
      if (pattern.test(url.hostname)) {
        return { profile_platform: platform, click_location: 'about', link_url: href };
      }
    }
  } catch {
    return null;
  }

  return null;
}

type LinkClickPayload = {
  link_url: string;
  link_domain: string;
  link_text: string;
  click_location: string;
  is_outbound: boolean;
  page_path: string;
};

const MAX_GA_PARAM_LEN = 100;

function truncateParam(value: string, maxLen = MAX_GA_PARAM_LEN): string {
  const collapsed = value.replace(/\s+/g, ' ').trim();
  return collapsed.length > maxLen ? collapsed.slice(0, maxLen) : collapsed;
}

function normalizeHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, '');
}

/**
 * Resolve the logical section name for a clicked anchor from nearest DOM landmarks.
 */
export function resolveLinkSection(anchor: Element): string {
  const tagged = anchor.closest('[data-track-section], [data-track-location], [data-testid]');
  if (tagged) {
    const section =
      tagged.getAttribute('data-track-section') ||
      tagged.getAttribute('data-track-location') ||
      tagged.getAttribute('data-testid')?.replace(/-section$/, '');
    if (section) return section;
  }

  const landmark = anchor.closest('header, footer, nav, main');
  return landmark ? landmark.tagName.toLowerCase() : 'page';
}

/**
 * Extract human-readable label text from an anchor (aria-label, text, or nested image alt).
 */
export function extractLinkText(anchor: Element): string {
  const candidates = [
    anchor.getAttribute('aria-label'),
    anchor.textContent,
    anchor.querySelector('img')?.getAttribute('alt'),
  ];
  const raw = candidates.map((c) => c?.trim() || '').find(Boolean) || '';
  return truncateParam(raw);
}

/**
 * Build a GA4 `link_click` payload for any real anchor click (skips empty, hash-only, and javascript: links).
 */
export function classifyLinkClick(
  href: string | null | undefined,
  options: {
    text?: string;
    section?: string;
    currentUrl?: string;
  } = {}
): LinkClickPayload | null {
  const trimmedHref = href?.trim();
  if (!trimmedHref || trimmedHref === '#' || /^javascript:/i.test(trimmedHref)) {
    return null;
  }

  const currentUrl = options.currentUrl || 'https://eddiewelker.com/';
  let parsedCurrent: URL;
  let parsedTarget: URL;
  try {
    parsedCurrent = new URL(currentUrl);
    parsedTarget = new URL(trimmedHref, parsedCurrent);
  } catch {
    return null;
  }

  const page_path = parsedCurrent.pathname || '/';
  const click_location = truncateParam(options.section || 'page');
  const link_text = truncateParam(options.text || '');

  if (parsedTarget.protocol === 'mailto:' || parsedTarget.protocol === 'tel:') {
    return {
      link_url: truncateParam(trimmedHref),
      link_domain: parsedTarget.protocol.replace(':', ''),
      link_text,
      click_location,
      is_outbound: true,
      page_path,
    };
  }

  const is_outbound =
    normalizeHostname(parsedTarget.hostname) !== normalizeHostname(parsedCurrent.hostname);
  const link_url = is_outbound
    ? truncateParam(parsedTarget.href)
    : truncateParam(`${parsedTarget.pathname}${parsedTarget.hash}`);

  return {
    link_url,
    link_domain: parsedTarget.hostname.toLowerCase(),
    link_text,
    click_location,
    is_outbound,
    page_path,
  };
}

let clickDelegationBound = false;

/**
 * Attach a single delegated click listener for site-wide link_click and profile_click tracking.
 */
export function bindClickTracking(): void {
  if (typeof document === 'undefined' || clickDelegationBound) return;
  clickDelegationBound = true;

  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const anchor = target.closest('a');
    if (!anchor) return;

    const href = anchor.getAttribute('href');
    const linkMatch = classifyLinkClick(href, {
      text: extractLinkText(anchor),
      section: resolveLinkSection(anchor),
      currentUrl: window.location.href,
    });

    if (linkMatch) {
      trackEvent('link_click', linkMatch);
    }

    const profileMatch = classifyProfileLink(
      href,
      {
        trackProfile: anchor.getAttribute('data-track-profile') || undefined,
        trackLocation: anchor.getAttribute('data-track-location') || undefined,
      },
      window.location.pathname
    );

    if (profileMatch) {
      trackEvent('profile_click', profileMatch);
    }
  });
}
