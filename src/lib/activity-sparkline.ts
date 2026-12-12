export type ActivitySource =
  | 'cycling'
  | 'media'
  | 'photos'
  | 'music'
  | 'blog'
  | 'recipes'
  | 'highlights';

interface ActivitySourceMeta {
  id: ActivitySource;
  label: string;
  dotClass: string;
  barClass: string;
  badgeClass: string;
}

export const ACTIVITY_SOURCES: readonly ActivitySourceMeta[] = [
  {
    id: 'cycling',
    label: 'Cycling',
    dotClass: 'bg-emerald-500',
    barClass: 'bg-emerald-500 dark:bg-emerald-400',
    badgeClass: 'text-emerald-700 dark:text-emerald-400',
  },
  {
    id: 'media',
    label: 'Media',
    dotClass: 'bg-amber-500',
    barClass: 'bg-amber-500 dark:bg-amber-400',
    badgeClass: 'text-amber-700 dark:text-amber-400',
  },
  {
    id: 'photos',
    label: 'Photos',
    dotClass: 'bg-sky-500',
    barClass: 'bg-sky-500 dark:bg-sky-400',
    badgeClass: 'text-sky-700 dark:text-sky-400',
  },
  {
    id: 'music',
    label: 'Music',
    dotClass: 'bg-violet-500',
    barClass: 'bg-violet-500 dark:bg-violet-400',
    badgeClass: 'text-violet-700 dark:text-violet-400',
  },
  {
    id: 'blog',
    label: 'Blog',
    dotClass: 'bg-rose-500',
    barClass: 'bg-rose-500 dark:bg-rose-400',
    badgeClass: 'text-rose-700 dark:text-rose-400',
  },
  {
    id: 'recipes',
    label: 'Recipes',
    dotClass: 'bg-orange-500',
    barClass: 'bg-orange-500 dark:bg-orange-400',
    badgeClass: 'text-orange-700 dark:text-orange-400',
  },
  {
    id: 'highlights',
    label: 'Highlights',
    dotClass: 'bg-neutral-500',
    barClass: 'bg-neutral-500 dark:bg-neutral-400',
    badgeClass: 'text-neutral-600 dark:text-neutral-400',
  },
] as const;

export interface ActivityEvent {
  id: string;
  source: ActivitySource;
  dateKey: string;
  dateLabel: string;
  title: string;
  detail?: string;
  href: string;
  external: boolean;
}

export interface ActivityDayBucket {
  dateKey: string;
  label: string;
  total: number;
  bySource: Record<ActivitySource, number>;
  items: ActivityEvent[];
}

export interface ActivityFeed {
  days: ActivityDayBucket[];
  items: ActivityEvent[];
  sourceCounts: Record<ActivitySource, number>;
  activeDays: number;
  maxDayCount: number;
  rangeLabel: string;
  windowDays: number;
}

interface CyclingRideInput {
  id?: string;
  name?: string;
  date?: string;
  distance?: string | number;
  elevation?: string | number;
  url?: string;
}

interface PlexRatingInput {
  id?: string | number;
  title?: string;
  year?: number;
  rating?: number;
  type?: string;
  href?: string;
  date?: string;
}

interface FlickrPhotoInput {
  id?: string;
  title?: string;
  date?: string;
}

interface MusicHistoryInput {
  date?: string;
  hours?: string | number;
  topArtist?: string;
}

interface ContentEntryInput {
  id: string;
  title: string;
  date: Date | string;
  href: string;
  detail?: string;
}

interface HighlightInput {
  title: string;
  date: string;
  url: string;
  type?: string;
}

interface ActivityFeedSources {
  rides?: CyclingRideInput[];
  ratings?: PlexRatingInput[];
  photos?: FlickrPhotoInput[];
  musicHistory?: MusicHistoryInput[];
  blogPosts?: ContentEntryInput[];
  recipes?: ContentEntryInput[];
  highlights?: HighlightInput[];
}

const MONTH_ABBR: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function emptySourceCounts(): Record<ActivitySource, number> {
  return {
    cycling: 0,
    media: 0,
    photos: 0,
    music: 0,
    blog: 0,
    recipes: 0,
    highlights: 0,
  };
}

/**
 * Format a Date into a YYYY-MM-DD key in America/New_York so calendar days stay stable.
 */
export function toDateKey(date: Date, timeZone = 'America/New_York'): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/**
 * Format a YYYY-MM-DD key as "Dec 11".
 */
export function formatDateKey(dateKey: string): string {
  const match = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateKey;
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  return `${SHORT_MONTHS[monthIdx] ?? match[2]} ${day}`;
}

/**
 * Parse a YYYY-MM-DD, Flickr "YYYY-MM-DD HH:MM:SS", ISO timestamp, or Date into a YYYY-MM-DD key.
 */
export function parseToDateKey(
  input: Date | string | undefined | null,
  timeZone = 'America/New_York'
): string | null {
  if (!input) return null;
  if (input instanceof Date) {
    return Number.isNaN(input.valueOf()) ? null : toDateKey(input, timeZone);
  }
  const trimmed = input.trim();
  const dateOnly = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|\s+\d{2}:\d{2}:\d{2}$)/);
  if (dateOnly) {
    return `${dateOnly[1]}-${dateOnly[2]}-${dateOnly[3]}`;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.valueOf()) ? null : toDateKey(parsed, timeZone);
}

/**
 * Parse cycling short dates like "Dec 11" relative to the reference date key (handles Dec -> Jan wrap).
 */
export function parseShortMonthDay(
  label: string | undefined | null,
  referenceDateKey: string
): string | null {
  if (!label) return null;
  const match = label.trim().match(/^([A-Za-z]{3})\s+(\d{1,2})$/);
  if (!match) return null;

  const month = MONTH_ABBR[match[1].toLowerCase()];
  const day = Number(match[2]);
  if (!month || day < 1 || day > 31) return null;

  const [refYearStr] = referenceDateKey.split('-');
  const refYear = Number(refYearStr);
  const candidate = `${refYear}-${pad2(month)}-${pad2(day)}`;
  if (candidate > referenceDateKey) {
    return `${refYear - 1}-${pad2(month)}-${pad2(day)}`;
  }
  return candidate;
}

function buildWindowDateKeys(referenceDateKey: string, windowDays: number): string[] {
  const [y, m, d] = referenceDateKey.split('-').map(Number);
  const endUtc = Date.UTC(y, m - 1, d);
  const keys: string[] = [];
  for (let i = windowDays - 1; i >= 0; i--) {
    const dt = new Date(endUtc - i * 86_400_000);
    keys.push(`${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`);
  }
  return keys;
}

const SOURCE_PRIORITY: Record<ActivitySource, number> = {
  blog: 0,
  recipes: 1,
  highlights: 2,
  cycling: 3,
  media: 4,
  photos: 5,
  music: 6,
};

/**
 * Aggregate all site streams into a unified N-day activity sparkline and feed.
 */
export function buildActivityFeed(
  sources: ActivityFeedSources,
  options: { referenceDate?: Date; windowDays?: number; timeZone?: string } = {}
): ActivityFeed {
  const windowDays = Math.max(1, options.windowDays ?? 30);
  const timeZone = options.timeZone ?? 'America/New_York';
  const referenceDate = options.referenceDate ?? new Date();
  const referenceDateKey = toDateKey(referenceDate, timeZone);

  const dayKeys = buildWindowDateKeys(referenceDateKey, windowDays);
  const dayKeySet = new Set(dayKeys);
  const events: ActivityEvent[] = [];

  // 1. Cycling rides
  for (const [idx, ride] of (sources.rides ?? []).entries()) {
    const dateKey = parseShortMonthDay(ride.date, referenceDateKey);
    if (!dateKey || !dayKeySet.has(dateKey)) continue;
    const distance = ride.distance !== undefined && ride.distance !== '' ? `${ride.distance} mi` : '';
    const elevation =
      ride.elevation !== undefined && ride.elevation !== '' ? `${ride.elevation} ft` : '';
    const detail = [distance, elevation].filter(Boolean).join(' · ') || undefined;
    events.push({
      id: `cycling-${ride.id ?? idx}`,
      source: 'cycling',
      dateKey,
      dateLabel: formatDateKey(dateKey),
      title: ride.name?.trim() || 'Bike ride',
      detail,
      href: ride.url || '/dash/',
      external: Boolean(ride.url?.startsWith('http')),
    });
  }

  // 2. Plex movie & TV ratings
  for (const [idx, rating] of (sources.ratings ?? []).entries()) {
    const dateKey = parseToDateKey(rating.date, timeZone);
    if (!dateKey || !dayKeySet.has(dateKey) || !rating.title) continue;
    const kind = rating.type === 'show' ? 'TV' : 'Movie';
    const score = typeof rating.rating === 'number' ? `${rating.rating}/10` : '';
    const detail = [score, kind].filter(Boolean).join(' · ') || undefined;
    events.push({
      id: `media-${rating.id ?? idx}`,
      source: 'media',
      dateKey,
      dateLabel: formatDateKey(dateKey),
      title: rating.title,
      detail,
      href: rating.href || '/media/',
      external: Boolean(rating.href?.startsWith('http')),
    });
  }

  // 3. Flickr photos (grouped by day so multi-photo uploads stay concise)
  const photosByDay = new Map<string, FlickrPhotoInput[]>();
  for (const photo of sources.photos ?? []) {
    const dateKey = parseToDateKey(photo.date, timeZone);
    if (!dateKey || !dayKeySet.has(dateKey)) continue;
    const list = photosByDay.get(dateKey) ?? [];
    list.push(photo);
    photosByDay.set(dateKey, list);
  }
  for (const [dateKey, dayPhotos] of photosByDay.entries()) {
    const titled = dayPhotos.find((p) => p.title && p.title.trim() && p.title.trim() !== 'Untitled');
    const lead = titled ?? dayPhotos[0];
    const count = dayPhotos.length;
    const title = titled
      ? count > 1
        ? `${titled.title!.trim()} (+${count - 1} more)`
        : titled.title!.trim()
      : count === 1
        ? 'Photo uploaded to Flickr'
        : `${count} photos uploaded to Flickr`;
    const href = lead?.id
      ? `https://www.flickr.com/photos/ed_welker/${lead.id}`
      : 'https://www.flickr.com/photos/ed_welker/';
    events.push({
      id: `photos-${dateKey}`,
      source: 'photos',
      dateKey,
      dateLabel: formatDateKey(dateKey),
      title,
      detail: `${count} ${count === 1 ? 'photo' : 'photos'}`,
      href,
      external: true,
    });
  }

  // 4. Last.fm daily listening history
  for (const day of sources.musicHistory ?? []) {
    const dateKey = parseToDateKey(day.date, timeZone);
    const hoursNum = Number(day.hours);
    if (!dateKey || !dayKeySet.has(dateKey) || !Number.isFinite(hoursNum) || hoursNum <= 0) continue;
    const artist = day.topArtist?.trim();
    const title = artist ? `Top artist: ${artist}` : 'Music listening';
    events.push({
      id: `music-${dateKey}`,
      source: 'music',
      dateKey,
      dateLabel: formatDateKey(dateKey),
      title,
      detail: `${day.hours} hrs`,
      href: '/music/',
      external: false,
    });
  }

  // 5. Published blog posts
  for (const post of sources.blogPosts ?? []) {
    const dateKey = parseToDateKey(post.date, timeZone);
    if (!dateKey || !dayKeySet.has(dateKey)) continue;
    events.push({
      id: `blog-${post.id}`,
      source: 'blog',
      dateKey,
      dateLabel: formatDateKey(dateKey),
      title: post.title,
      detail: post.detail || 'Post',
      href: post.href,
      external: false,
    });
  }

  // 6. Published recipes
  for (const recipe of sources.recipes ?? []) {
    const dateKey = parseToDateKey(recipe.date, timeZone);
    if (!dateKey || !dayKeySet.has(dateKey)) continue;
    events.push({
      id: `recipes-${recipe.id}`,
      source: 'recipes',
      dateKey,
      dateLabel: formatDateKey(dateKey),
      title: recipe.title,
      detail: recipe.detail || 'Recipe',
      href: recipe.href,
      external: false,
    });
  }

  // 7. Curated highlights
  for (const [idx, highlight] of (sources.highlights ?? []).entries()) {
    const dateKey = parseToDateKey(highlight.date, timeZone);
    if (!dateKey || !dayKeySet.has(dateKey)) continue;
    events.push({
      id: `highlights-${idx}-${dateKey}`,
      source: 'highlights',
      dateKey,
      dateLabel: formatDateKey(dateKey),
      title: highlight.title,
      detail: highlight.type ? `Highlight · ${highlight.type}` : 'Highlight',
      href: highlight.url,
      external: highlight.url.startsWith('http'),
    });
  }

  events.sort((a, b) => {
    if (a.dateKey !== b.dateKey) return b.dateKey.localeCompare(a.dateKey);
    return SOURCE_PRIORITY[a.source] - SOURCE_PRIORITY[b.source];
  });

  const bucketByKey = new Map<string, ActivityDayBucket>();
  const days: ActivityDayBucket[] = dayKeys.map((dateKey) => {
    const bucket: ActivityDayBucket = {
      dateKey,
      label: formatDateKey(dateKey),
      total: 0,
      bySource: emptySourceCounts(),
      items: [],
    };
    bucketByKey.set(dateKey, bucket);
    return bucket;
  });

  const sourceCounts = emptySourceCounts();
  for (const event of events) {
    const bucket = bucketByKey.get(event.dateKey);
    if (!bucket) continue;
    bucket.total++;
    bucket.bySource[event.source]++;
    bucket.items.push(event);
    sourceCounts[event.source]++;
  }

  const activeDays = days.filter((d) => d.total > 0).length;
  const maxDayCount = Math.max(...days.map((d) => d.total), 1);
  const rangeLabel = `${formatDateKey(dayKeys[0])} - ${formatDateKey(dayKeys[dayKeys.length - 1])}`;

  return {
    days,
    items: events,
    sourceCounts,
    activeDays,
    maxDayCount,
    rangeLabel,
    windowDays,
  };
}
