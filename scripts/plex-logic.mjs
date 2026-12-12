export function extractGuids(item) {
  let imdbId = null;
  let tmdbId = null;
  const guids = item?.Guid || [];
  if (Array.isArray(guids)) {
    for (const g of guids) {
      const id = g?.id || '';
      if (id.startsWith('imdb://')) imdbId = id.replace('imdb://', '');
      if (id.startsWith('tmdb://')) tmdbId = id.replace('tmdb://', '');
    }
  }
  return { imdbId, tmdbId };
}

export function normalizeTitle(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function isShowType(type) {
  return String(type || '')
    .toLowerCase()
    .includes('show');
}

export function resolveMediaHref({ href = '', isShow = false, tmdbId = null, imdbId = '' }) {
  if (href && !href.includes('trakt.tv')) return href;
  if (tmdbId) return `https://www.themoviedb.org/${isShow ? 'tv' : 'movie'}/${tmdbId}`;
  if (imdbId) return `https://www.imdb.com/title/${imdbId}/`;
  return '';
}

export function normalizeGenres(item) {
  const raw = item.genres || item.Genre || [];
  return raw.map((g) => (typeof g === 'string' ? g : g.tag)).filter(Boolean);
}

function toEpochMs(value) {
  const t = Number(value);
  return t < 1e11 ? t * 1000 : t;
}

export function timestampToIso(value) {
  const num = Number(value);
  return num ? new Date(toEpochMs(num)).toISOString() : undefined;
}

function resolveYear(item) {
  return (
    item.year ||
    (item.originallyAvailableAt ? new Date(item.originallyAvailableAt).getFullYear() : 0)
  );
}

function resolveRating(item) {
  const ratingVal = item.userRating ?? item.rating;
  return Math.round(Number(ratingVal || 0));
}

function sortByMostRecent(items) {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const aTime = getItemTimestamp(a.item);
      const bTime = getItemTimestamp(b.item);
      if (bTime !== aTime) return bTime - aTime;
      return a.index - b.index;
    })
    .map((x) => x.item);
}

function buildNormalizedRecord(item, { date } = {}) {
  const { imdbId, tmdbId } = extractGuids(item);
  const isShow = isShowType(item.type);
  const effectiveImdbId = imdbId || item.imdbId || '';
  const effectiveTmdbId = tmdbId || item.tmdbId || null;
  const href = resolveMediaHref({
    href: item.href,
    isShow,
    tmdbId: effectiveTmdbId,
    imdbId: effectiveImdbId,
  });

  return {
    id: item.ratingKey || item.id,
    imdbId: effectiveImdbId,
    tmdbId: effectiveTmdbId,
    title: item.title || '',
    year: resolveYear(item),
    rating: resolveRating(item),
    type: isShow ? 'show' : 'movie',
    href,
    poster: item.poster || '',
    director: item.director || 'Unknown',
    genres: item.genres || [],
    date,
  };
}

export function findMatchingItem(target, list) {
  if (!target || !Array.isArray(list)) return null;

  const targetId = target.id ? String(target.id).trim() : null;
  const targetImdb = target.imdbId ? target.imdbId.toLowerCase().trim() : null;
  const targetTmdb = target.tmdbId ? String(target.tmdbId).trim() : null;
  const targetTitle = normalizeTitle(target.title);
  const targetYear = Number(target.year) || 0;
  const targetType = isShowType(target.type) ? 'show' : 'movie';

  // 1. Match by persistent plex id if available
  if (targetId) {
    const match = list.find((item) => item?.id && String(item.id).trim() === targetId);
    if (match) return match;
  }

  // 2. Match by imdbId
  if (targetImdb) {
    const match = list.find(
      (item) => item?.imdbId && item.imdbId.toLowerCase().trim() === targetImdb
    );
    if (match) return match;
  }

  // 3. Match by tmdbId
  if (targetTmdb) {
    const match = list.find((item) => item?.tmdbId && String(item.tmdbId).trim() === targetTmdb);
    if (match) return match;
  }

  // 4. Fallback match by normalized title and year (for historical titles without IDs)
  if (targetTitle) {
    const matchesByTitle = (maxYearDiff) =>
      list.find((item) => {
        const itemTitle = normalizeTitle(item?.title);
        const itemYear = Number(item?.year) || 0;
        const itemType = isShowType(item?.type) ? 'show' : 'movie';
        return (
          itemTitle === targetTitle &&
          Math.abs(itemYear - targetYear) <= maxYearDiff &&
          itemType === targetType
        );
      });

    const exact = matchesByTitle(0);
    if (exact) return exact;

    if (targetYear > 0) {
      const fuzzy = matchesByTitle(1);
      if (fuzzy) return fuzzy;
    }
  }

  return null;
}

export function getItemTimestamp(item) {
  if (item?.date) {
    const t = new Date(item.date).getTime();
    if (!Number.isNaN(t)) return t;
  }
  if (item?.lastRatedAt) return toEpochMs(item.lastRatedAt);
  if (item?.lastViewedAt) return toEpochMs(item.lastViewedAt);
  return 0;
}

export function mergeAppendOnly(existingArchive = [], newItems = []) {
  const merged = Array.isArray(existingArchive) ? [...existingArchive] : [];

  for (const item of newItems) {
    const { imdbId, tmdbId } = extractGuids(item);
    const effectiveImdbId = imdbId || item.imdbId || '';
    const effectiveTmdbId = tmdbId || item.tmdbId || null;

    const match = findMatchingItem(
      {
        id: item.id || item.ratingKey,
        imdbId: effectiveImdbId,
        tmdbId: effectiveTmdbId,
        title: item.title,
        year: item.year,
        type: item.type,
      },
      merged
    );

    const isShow = isShowType(item.type);
    const href = resolveMediaHref({
      href: item.href,
      isShow,
      tmdbId: effectiveTmdbId,
      imdbId: effectiveImdbId,
    });
    const rating = resolveRating(item);
    const itemTime = getItemTimestamp(item);
    const resolvedDate = item.date || (itemTime ? new Date(itemTime).toISOString() : undefined);

    if (match) {
      // Prioritize Plex canonical titles, years, IDs, and assets (metadata is fungible)
      if (item.title) match.title = item.title;
      if (item.year) match.year = item.year;
      if (item.id) match.id = item.id;
      if (rating > 0) match.rating = rating;

      const matchTime = getItemTimestamp(match);
      if (itemTime > matchTime || (!match.date && item.date)) {
        match.date = resolvedDate || match.date;
      }

      if (effectiveImdbId) match.imdbId = effectiveImdbId;
      if (effectiveTmdbId) match.tmdbId = effectiveTmdbId;
      if (item.poster && item.poster.startsWith('http')) match.poster = item.poster;
      if (item.director && item.director !== 'Unknown') {
        match.director = item.director;
      }
      if (item.genres && item.genres.length > 0) {
        match.genres = item.genres;
      }
      if (href && (!match.href || match.href.includes('trakt.tv'))) match.href = href;
    } else {
      merged.push(buildNormalizedRecord(item, { date: resolvedDate }));
    }
  }

  return sortByMostRecent(merged);
}

export function transformPlexData(rawRatings) {
  if (!Array.isArray(rawRatings)) {
    return [];
  }

  return sortByMostRecent(rawRatings).map((item) =>
    buildNormalizedRecord(item, { date: item.date })
  );
}

export function transformAndAggregatePlexData(enriched, { username = 'ewelker' } = {}) {
  const allRatings = transformPlexData(enriched);
  const genreMap = {};
  const decadeStats = {};
  const directorMap = {};

  (enriched || []).forEach((item) => {
    const year = resolveYear(item);
    const rating = resolveRating(item);

    if (year) {
      const decade = Math.floor(year / 10) * 10;
      if (!decadeStats[decade]) decadeStats[decade] = { count: 0, sum: 0 };
      decadeStats[decade].count++;
      decadeStats[decade].sum += rating;
    }

    if (item.director && item.director !== 'Unknown') {
      directorMap[item.director] = (directorMap[item.director] || 0) + 1;
    }

    normalizeGenres(item).forEach((g) => {
      const genreKey = String(g).toLowerCase();
      genreMap[genreKey] = (genreMap[genreKey] || 0) + 1;
    });
  });

  return {
    allRatings,
    genres: Object.entries(genreMap)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10),
    directors: Object.entries(directorMap)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10),
    sparkline: Object.entries(decadeStats)
      .map(([d, v]) => ({
        decade: Number(d),
        score: (v.sum / v.count).toFixed(2),
        volume: v.count,
      }))
      .sort((a, b) => a.decade - b.decade),
    username: username || 'ewelker',
    lastUpdated: new Date().toISOString(),
  };
}
