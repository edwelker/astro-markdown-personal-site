import fs from 'node:fs/promises';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import {
  albumTitleSimilarity,
  albumTitlesMatch,
  artistMatchesCandidate,
  buildCoverArtUrl,
  collectTopAlbumCandidates,
  normalizeAlbumText,
} from './music-logic.mjs';

export const DEFAULT_ALBUM_CACHE_PATH = 'src/data/cache/album-covers.json';
const LISTENBRAINZ_API_BASE = 'https://api.listenbrainz.org/1';
const MUSICBRAINZ_API_BASE = 'https://musicbrainz.org/ws/2';
const COVER_ART_ARCHIVE_BASE = 'https://coverartarchive.org';
const ITUNES_SEARCH_BASE = 'https://itunes.apple.com/search';
const USER_AGENT = 'eddiewelker.com/1.0 (https://eddiewelker.com)';

const RG_BATCH_SIZE = 50;
const MB_MIN_INTERVAL_MS = 1200;
const NEGATIVE_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function buildMbQueryText(artist, album) {
  const cleanedAlbum = String(album || '')
    .replace(/[:"/\\()[\]{}~*?!^+&|-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleanedAlbum) return '';

  const normAlbum = normalizeAlbumText(cleanedAlbum);
  const artistTokens = normalizeAlbumText(artist).split(' ').filter(Boolean);
  const surname = artistTokens[artistTokens.length - 1];
  if (surname && surname.length >= 4 && !` ${normAlbum} `.includes(` ${surname} `)) {
    return `${cleanedAlbum} ${surname}`;
  }
  return cleanedAlbum;
}

function normalizeImageUrl(url) {
  if (!url) return '';
  return String(url).replace(/^http:\/\//i, 'https://');
}

function createRateLimiter(minIntervalMs, sleepFn) {
  let lastCallMs = 0;
  return async () => {
    const now = Date.now();
    const waitMs = lastCallMs ? Math.max(0, minIntervalMs - (now - lastCallMs)) : 0;
    if (waitMs > 0) await sleepFn(waitMs);
    lastCallMs = Date.now();
  };
}

async function fetchJsonWithRetry(
  url,
  {
    headers = {},
    fetchFn = fetch,
    sleepFn = delay,
    retries = 2,
    baseDelayMs = 1500,
    beforeCall,
  } = {}
) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (beforeCall) await beforeCall();
    try {
      const res = await fetchFn(url, { headers });
      if (res.status === 404 || res.status === 204) return null;
      if ((res.status === 503 || res.status === 429) && attempt < retries) {
        await sleepFn(baseDelayMs * (attempt + 1));
        continue;
      }
      if (!res.ok) return null;
      return await res.json();
    } catch {
      if (attempt < retries) {
        await sleepFn(baseDelayMs * (attempt + 1));
        continue;
      }
      return null;
    }
  }
  return null;
}

export async function fetchReleaseGroupMetaBatch(
  mbids,
  { token = '', fetchFn = fetch, sleepFn = delay } = {}
) {
  const unique = [...new Set((mbids || []).filter(Boolean))];
  if (unique.length === 0) return {};

  const headers = { Accept: 'application/json', 'User-Agent': USER_AGENT };
  if (token) headers.Authorization = `Token ${token}`;

  const result = {};
  for (let i = 0; i < unique.length; i += RG_BATCH_SIZE) {
    const chunk = unique.slice(i, i + RG_BATCH_SIZE);
    const url = `${LISTENBRAINZ_API_BASE}/metadata/release_group/?release_group_mbids=${encodeURIComponent(chunk.join(','))}`;
    const data = await fetchJsonWithRetry(url, { headers, fetchFn, sleepFn, retries: 1 });
    if (!data || typeof data !== 'object') continue;

    for (const mbid of chunk) {
      const rg = data[mbid]?.release_group;
      if (!rg) continue;
      result[mbid] = {
        name: rg.name || '',
        caaReleaseMbid: rg.caa_release_mbid || null,
        caaId: rg.caa_id || null,
      };
    }
  }
  return result;
}

async function resolveExplicitRelease(
  releaseMbid,
  artist,
  album,
  { fetchFn, sleepFn, throttleMb }
) {
  const headers = { Accept: 'application/json', 'User-Agent': USER_AGENT };
  const relData = await fetchJsonWithRetry(
    `${MUSICBRAINZ_API_BASE}/release/${encodeURIComponent(releaseMbid)}?inc=release-groups&fmt=json`,
    { headers, fetchFn, sleepFn, beforeCall: throttleMb }
  );

  const rg = relData?.['release-group'];
  if (rg?.id && (!rg.title || albumTitlesMatch(album, rg.title, artist))) {
    return { releaseGroupMbid: rg.id, releaseMbid, creditArtists: [] };
  }

  // Fallback: verify cover directly on the explicit release MBID if MB lookup failed
  const caa = await fetchJsonWithRetry(
    `${COVER_ART_ARCHIVE_BASE}/release/${encodeURIComponent(releaseMbid)}`,
    { headers, fetchFn, sleepFn, retries: 1 }
  );
  const image = extractCoverArtArchiveThumb(caa);
  if (image) {
    return { releaseGroupMbid: null, releaseMbid, image, creditArtists: [] };
  }
  return null;
}

export async function searchMusicBrainzReleaseGroup(
  artist,
  album,
  { fetchFn = fetch, sleepFn = delay, throttleMb } = {}
) {
  const query = buildMbQueryText(artist, album);
  if (!query) return null;

  const headers = { Accept: 'application/json', 'User-Agent': USER_AGENT };
  const url = `${MUSICBRAINZ_API_BASE}/release-group/?query=${encodeURIComponent(query)}&limit=5&fmt=json`;
  const data = await fetchJsonWithRetry(url, { headers, fetchFn, sleepFn, beforeCall: throttleMb });
  const groups = data?.['release-groups'] || [];

  const matches = [];
  for (const rg of groups) {
    const creditArtists = (rg['artist-credit'] || []).map((a) => a.name).filter(Boolean);
    const creditText = creditArtists.join(', ');
    const similarity = albumTitleSimilarity(album, rg.title, artist);
    if (similarity < 0.75) continue;
    if (!artistMatchesCandidate(artist, creditText, rg.title)) continue;

    matches.push({
      releaseGroupMbid: rg.id,
      creditArtists,
      artistInCredit: artistMatchesCandidate(artist, creditText),
      similarity,
      score: Number(rg.score) || 0,
    });
  }

  if (matches.length === 0) return null;
  matches.sort(
    (a, b) =>
      Number(b.artistInCredit) - Number(a.artistInCredit) ||
      b.similarity - a.similarity ||
      b.score - a.score
  );
  return {
    ...matches[0],
    candidateReleaseGroupMbids: matches.map((m) => m.releaseGroupMbid),
  };
}

function extractCoverArtArchiveThumb(caaJson) {
  const images = caaJson?.images || [];
  if (images.length === 0) return '';
  const front = images.find((img) => img.front) || images[0];
  return normalizeImageUrl(
    front?.thumbnails?.['250'] || front?.thumbnails?.small || front?.image || ''
  );
}

async function fetchCoverArtForReleaseGroup(releaseGroupMbid, { fetchFn, sleepFn }) {
  if (!releaseGroupMbid) return '';
  const headers = { Accept: 'application/json', 'User-Agent': USER_AGENT };
  const caa = await fetchJsonWithRetry(
    `${COVER_ART_ARCHIVE_BASE}/release-group/${encodeURIComponent(releaseGroupMbid)}`,
    { headers, fetchFn, sleepFn, retries: 1 }
  );
  return extractCoverArtArchiveThumb(caa);
}

export async function searchItunesAlbumCover(
  artist,
  album,
  extraArtists = [],
  { fetchFn = fetch, sleepFn = delay } = {}
) {
  const term = buildMbQueryText(artist, album);
  if (!term) return '';

  const url = `${ITUNES_SEARCH_BASE}?entity=album&limit=5&term=${encodeURIComponent(term)}`;
  const data = await fetchJsonWithRetry(url, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    fetchFn,
    sleepFn,
    retries: 1,
  });

  let best = null;
  for (const item of data?.results || []) {
    if (!item.artworkUrl100) continue;
    const similarity = albumTitleSimilarity(album, item.collectionName, artist);
    if (similarity < 0.75) continue;
    if (!artistMatchesCandidate(artist, item.artistName, item.collectionName, extraArtists)) {
      continue;
    }
    if (!best || similarity > best.similarity) {
      best = {
        similarity,
        image: normalizeImageUrl(item.artworkUrl100.replace('100x100bb', '300x300bb')),
      };
    }
  }
  return best?.image || '';
}

async function loadAlbumCache(cachePath) {
  if (!cachePath || !existsSync(cachePath)) return {};
  try {
    const raw = await fs.readFile(cachePath, 'utf-8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

async function saveAlbumCache(cachePath, cache) {
  if (!cachePath) return;
  const sorted = {};
  for (const key of Object.keys(cache).sort()) {
    sorted[key] = cache[key];
  }
  const absPath = path.resolve(cachePath);
  await fs.mkdir(path.dirname(absPath), { recursive: true });
  await fs.writeFile(absPath, `${JSON.stringify(sorted, null, 2)}\n`);
}

function isUsableCacheEntry(entry, nowMs) {
  if (!entry || typeof entry !== 'object') return false;
  if (entry.image) return true;
  if ((entry.notFound || entry.releaseGroupMbid || entry.releaseMbid) && entry.checkedAt) {
    const age = nowMs - Date.parse(entry.checkedAt);
    if (Number.isFinite(age) && age < NEGATIVE_CACHE_TTL_MS) return true;
  }
  return false;
}

function findVerifiedMapping(candidate, releaseGroupMeta) {
  for (const mbid of candidate.candidateReleaseGroupMbids) {
    const meta = releaseGroupMeta[mbid];
    if (meta?.name && albumTitlesMatch(candidate.album, meta.name, candidate.artist)) {
      return {
        releaseGroupMbid: mbid,
        image: buildCoverArtUrl(meta.caaReleaseMbid, meta.caaId),
      };
    }
  }
  return null;
}

async function resolveSingleAlbum(candidate, verifiedMapping, { fetchFn, sleepFn, throttleMb }) {
  let releaseGroupMbid = verifiedMapping?.releaseGroupMbid || null;
  let candidateReleaseGroupMbids = releaseGroupMbid ? [releaseGroupMbid] : [];
  let releaseMbid = null;
  let image = verifiedMapping?.image || '';
  let creditArtists = [];
  let source = verifiedMapping ? 'listenbrainz' : null;

  if (!releaseGroupMbid && candidate.explicitReleaseMbids.length > 0) {
    const explicit = await resolveExplicitRelease(
      candidate.explicitReleaseMbids[0],
      candidate.artist,
      candidate.album,
      { fetchFn, sleepFn, throttleMb }
    );
    if (explicit) {
      releaseGroupMbid = explicit.releaseGroupMbid || null;
      if (releaseGroupMbid) candidateReleaseGroupMbids = [releaseGroupMbid];
      releaseMbid = explicit.releaseMbid || null;
      if (explicit.image) image = explicit.image;
      source = 'musicbrainz-release';
    }
  }

  if (!releaseGroupMbid && !image) {
    const mbMatch = await searchMusicBrainzReleaseGroup(candidate.artist, candidate.album, {
      fetchFn,
      sleepFn,
      throttleMb,
    });
    if (mbMatch) {
      releaseGroupMbid = mbMatch.releaseGroupMbid;
      candidateReleaseGroupMbids = mbMatch.candidateReleaseGroupMbids || [releaseGroupMbid];
      creditArtists = mbMatch.creditArtists || [];
      source = 'musicbrainz-search';
    }
  }

  return {
    releaseGroupMbid,
    candidateReleaseGroupMbids,
    releaseMbid,
    image,
    creditArtists,
    source,
  };
}

export async function resolveAlbumMetadata({
  listens = [],
  allTimeAlbums = null,
  nowMs = Date.now(),
  token = '',
  fetchFn = fetch,
  sleepFn = delay,
  cachePath = DEFAULT_ALBUM_CACHE_PATH,
} = {}) {
  const candidates = collectTopAlbumCandidates({ listens, allTimeAlbums }, new Date(nowMs));
  const candidateRgMbids = candidates.flatMap((c) => c.candidateReleaseGroupMbids);
  const releaseGroupMeta = await fetchReleaseGroupMetaBatch(candidateRgMbids, {
    token,
    fetchFn,
    sleepFn,
  });

  const cache = await loadAlbumCache(cachePath);
  const albumResolutions = {};
  const toResolve = [];

  for (const candidate of candidates) {
    const verified = findVerifiedMapping(candidate, releaseGroupMeta);
    if (verified?.image) continue;

    const cached = cache[candidate.key];
    if (isUsableCacheEntry(cached, nowMs)) {
      if (cached.releaseGroupMbid || cached.releaseMbid || cached.image) {
        albumResolutions[candidate.key] = {
          releaseGroupMbid: cached.releaseGroupMbid || null,
          releaseMbid: cached.releaseMbid || null,
          image: cached.image || '',
        };
      }
      continue;
    }

    toResolve.push({ candidate, verified });
  }

  if (toResolve.length === 0) {
    return { releaseGroupMeta, albumResolutions };
  }

  const throttleMb = createRateLimiter(MB_MIN_INTERVAL_MS, sleepFn);
  const pending = [];
  for (const { candidate, verified } of toResolve) {
    const resolved = await resolveSingleAlbum(candidate, verified, {
      fetchFn,
      sleepFn,
      throttleMb,
    });
    pending.push({ candidate, resolved });
  }

  // Batch fetch CAA metadata from ListenBrainz for all newly resolved MusicBrainz release groups
  const newRgMbids = pending
    .flatMap((p) => p.resolved.candidateReleaseGroupMbids || [p.resolved.releaseGroupMbid])
    .filter((id) => id && !releaseGroupMeta[id]);
  if (newRgMbids.length > 0) {
    const extraMeta = await fetchReleaseGroupMetaBatch(newRgMbids, { token, fetchFn, sleepFn });
    Object.assign(releaseGroupMeta, extraMeta);
  }

  let cacheDirty = false;
  const checkedAt = new Date(nowMs).toISOString();

  for (const { candidate, resolved } of pending) {
    let {
      releaseGroupMbid,
      candidateReleaseGroupMbids,
      releaseMbid,
      image,
      creditArtists,
      source,
    } = resolved;

    const rgCandidates =
      candidateReleaseGroupMbids?.length > 0
        ? candidateReleaseGroupMbids
        : releaseGroupMbid
          ? [releaseGroupMbid]
          : [];

    if (!image && rgCandidates.length > 0) {
      for (const rgId of rgCandidates) {
        const meta = releaseGroupMeta[rgId];
        if (meta?.caaReleaseMbid && meta?.caaId) {
          image = buildCoverArtUrl(meta.caaReleaseMbid, meta.caaId);
          releaseGroupMbid = rgId;
          break;
        }
      }
    }

    if (!image && rgCandidates.length > 0) {
      for (const rgId of rgCandidates) {
        const caaImage = await fetchCoverArtForReleaseGroup(rgId, { fetchFn, sleepFn });
        if (caaImage) {
          image = caaImage;
          releaseGroupMbid = rgId;
          break;
        }
      }
    }

    if (!image) {
      const itunesCover = await searchItunesAlbumCover(
        candidate.artist,
        candidate.album,
        creditArtists,
        { fetchFn, sleepFn }
      );
      if (itunesCover) {
        image = itunesCover;
        source = source ? `${source}+itunes` : 'itunes';
      }
    }

    if (releaseGroupMbid || releaseMbid || image) {
      albumResolutions[candidate.key] = {
        releaseGroupMbid: releaseGroupMbid || null,
        releaseMbid: releaseMbid || null,
        image: image || '',
      };
      cache[candidate.key] = {
        releaseGroupMbid: releaseGroupMbid || null,
        releaseMbid: releaseMbid || null,
        image: image || '',
        source: source || 'resolved',
        checkedAt,
      };
    } else {
      cache[candidate.key] = { notFound: true, checkedAt };
    }
    cacheDirty = true;
  }

  if (cacheDirty) {
    await saveAlbumCache(cachePath, cache);
  }

  return { releaseGroupMeta, albumResolutions };
}
