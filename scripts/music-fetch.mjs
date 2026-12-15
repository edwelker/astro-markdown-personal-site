import { setTimeout as delay } from 'node:timers/promises';
import './lib-credentials.mjs';
import { runETL } from './lib-etl.mjs';
import { DEFAULT_ALBUM_CACHE_PATH, resolveAlbumMetadata } from './music-album-resolver.mjs';
import { transformMusicData } from './music-logic.mjs';
import { runIfMain, sanitizeUrl } from './lib-utils.mjs';

export const LISTENBRAINZ_API_BASE = 'https://api.listenbrainz.org/1';
export const DEFAULT_USERNAME = 'edwelker';
export const USER_AGENT = 'eddiewelker.com/1.0 (https://eddiewelker.com)';

const LISTENS_PAGE_SIZE = 1000;
const MAX_LISTEN_PAGES = 30;
const ALL_TIME_COUNT = 20;
const WINDOW_365_DAYS_SECONDS = 365 * 24 * 60 * 60;

function buildHeaders(token) {
  const headers = {
    Accept: 'application/json',
    'User-Agent': USER_AGENT,
  };
  if (token) {
    headers.Authorization = `Token ${token}`;
  }
  return headers;
}

export async function fetchListenBrainz(
  url,
  { token = '', fetchFn = fetch, sleepFn = delay } = {}
) {
  const res = await fetchFn(url, { headers: buildHeaders(token) });

  if (res.status === 204) {
    return null;
  }

  if (!res.ok) {
    const err = new Error(`Request failed: ${res.status} ${res.statusText} (${sanitizeUrl(url)})`);
    err.status = res.status;
    err.statusText = res.statusText;
    throw err;
  }

  const remaining = res.headers?.get?.('x-ratelimit-remaining');
  const resetIn = res.headers?.get?.('x-ratelimit-reset-in');
  if (remaining !== null && remaining !== undefined && Number(remaining) <= 1) {
    const waitSeconds = Number(resetIn);
    if (Number.isFinite(waitSeconds) && waitSeconds > 0) {
      await sleepFn((waitSeconds + 0.1) * 1000);
    }
  }

  return res.json();
}

export async function fetchListensSince({
  username,
  minTs,
  token = '',
  maxPages = MAX_LISTEN_PAGES,
  count = LISTENS_PAGE_SIZE,
  fetchFn = fetch,
  sleepFn = delay,
}) {
  const encodedUser = encodeURIComponent(username);
  const listens = [];
  let maxTs = null;

  for (let page = 0; page < maxPages; page++) {
    const query = maxTs ? `count=${count}&max_ts=${maxTs}` : `count=${count}`;
    const url = `${LISTENBRAINZ_API_BASE}/user/${encodedUser}/listens?${query}`;
    const data = await fetchListenBrainz(url, { token, fetchFn, sleepFn });
    const batch = data?.payload?.listens || [];
    if (batch.length === 0) break;

    for (const listen of batch) {
      if (listen.listened_at >= minTs) {
        listens.push(listen);
      }
    }

    const oldestTs = batch[batch.length - 1]?.listened_at;
    if (!oldestTs || oldestTs <= minTs || batch.length < count) break;
    maxTs = oldestTs;
  }

  return listens;
}

export async function fetchMusicData({
  username = DEFAULT_USERNAME,
  token = '',
  nowMs = Date.now(),
  fetchFn = fetch,
  sleepFn = delay,
  cachePath = DEFAULT_ALBUM_CACHE_PATH,
} = {}) {
  const encodedUser = encodeURIComponent(username);
  const minTs = Math.floor(nowMs / 1000) - WINDOW_365_DAYS_SECONDS;
  const reqOpts = { token, fetchFn, sleepFn };

  const [listenCount, allTimeArtists, allTimeAlbums, allTimeTracks] = await Promise.all([
    fetchListenBrainz(`${LISTENBRAINZ_API_BASE}/user/${encodedUser}/listen-count`, reqOpts),
    fetchListenBrainz(
      `${LISTENBRAINZ_API_BASE}/stats/user/${encodedUser}/artists?range=all_time&count=${ALL_TIME_COUNT}`,
      reqOpts
    ),
    fetchListenBrainz(
      `${LISTENBRAINZ_API_BASE}/stats/user/${encodedUser}/release-groups?range=all_time&count=${ALL_TIME_COUNT}`,
      reqOpts
    ),
    fetchListenBrainz(
      `${LISTENBRAINZ_API_BASE}/stats/user/${encodedUser}/recordings?range=all_time&count=${ALL_TIME_COUNT}`,
      reqOpts
    ),
  ]);

  const listens = await fetchListensSince({
    username,
    minTs,
    token,
    fetchFn,
    sleepFn,
  });

  let releaseGroupMeta = {};
  let albumResolutions = {};
  try {
    ({ releaseGroupMeta, albumResolutions } = await resolveAlbumMetadata({
      listens,
      allTimeAlbums,
      nowMs,
      token,
      fetchFn,
      sleepFn,
      cachePath,
    }));
  } catch (err) {
    console.warn(`⚠️ Music: Album cover resolution skipped (${err?.message || err})`);
  }

  return {
    listenCount,
    listens,
    allTimeArtists,
    allTimeAlbums,
    allTimeTracks,
    releaseGroupMeta,
    albumResolutions,
  };
}

export async function run() {
  const username = process.env.LISTENBRAINZ_USERNAME || DEFAULT_USERNAME;
  const token = process.env.LISTENBRAINZ_TOKEN || '';

  return runETL({
    name: 'Music',
    fetcher: () => fetchMusicData({ username, token }),
    transform: transformMusicData,
    outFile: 'src/data/music.json',
  });
}

runIfMain(import.meta.url, run);
