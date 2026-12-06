export type AnalyticsEventParams = Record<string, string | number | boolean | undefined>;

declare global {
  interface Window {
    gtag?: (
      command: 'event' | 'config' | 'js',
      target: string | Date,
      params?: Record<string, string | number | boolean>
    ) => void;
    dataLayer?: unknown[];
  }
}

/**
 * Safely forward a GA4 event when gtag is loaded (prod, non-bot, non-opted-out).
 */
export function trackEvent(name: string, params: AnalyticsEventParams = {}): void {
  if (typeof window === 'undefined' || typeof window.gtag !== 'function') return;
  const cleaned: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  window.gtag('event', name, cleaned);
}

const PROFILE_HOSTS: Array<[RegExp, string]> = [
  [/^(?:www\.)?github\.com$/i, 'github'],
  [/^(?:www\.)?linkedin\.com$/i, 'linkedin'],
  [/^(?:www\.)?instagram\.com$/i, 'instagram'],
  [/^(?:www\.)?flickr\.com$/i, 'flickr'],
  [/^(?:www\.)?strava\.com$/i, 'strava'],
  [/^(?:www\.)?last\.fm$/i, 'lastfm'],
  [/^open\.spotify\.com$/i, 'spotify'],
  [/^bsky\.app$/i, 'bluesky'],
];

export type ProfileClickMatch = {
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

let profileDelegationBound = false;

/**
 * Attach a single delegated click listener for profile/hiring outbound links.
 */
export function bindProfileClickTracking(): void {
  if (typeof document === 'undefined' || profileDelegationBound) return;
  profileDelegationBound = true;

  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const anchor = target.closest('a');
    if (!anchor) return;

    const match = classifyProfileLink(
      anchor.getAttribute('href'),
      {
        trackProfile: anchor.getAttribute('data-track-profile') || undefined,
        trackLocation: anchor.getAttribute('data-track-location') || undefined,
      },
      window.location.pathname
    );

    if (match) {
      trackEvent('profile_click', match);
    }
  });
}
