const DEFAULT_TRACK_MINUTES = 3.5;
const MAX_TRACK_MINUTES = 60;
const WINDOW_LIMIT = 40;
const SECONDS_PER_DAY = 24 * 60 * 60;
const EDITION_SUFFIX_PATTERN =
  /\s*\(\s*(?:\d{4}\s+)?(?:deluxe|remaster(?:ed)?|expanded|special|bonus|explicit|clean)[^)]*\)/gi;

export const EXCLUDED_ARTISTS = ['taylor swift'];

export function isExcludedArtist(artistName) {
  const normalized = normalizeKey(artistName);
  if (!normalized) return false;
  return EXCLUDED_ARTISTS.some((blocked) => normalized.includes(blocked));
}

export function buildCoverArtUrl(caaReleaseMbid, caaId) {
  if (!caaReleaseMbid || !caaId) return '';
  return `https://coverartarchive.org/release/${caaReleaseMbid}/${caaId}-250.jpg`;
}

export function buildArtistUrl(artistName, artistMbid) {
  if (artistMbid) return `https://listenbrainz.org/artist/${artistMbid}/`;
  return `https://listenbrainz.org/search/?search_term=${encodeURIComponent(artistName || '')}&search_type=artist`;
}

export function buildAlbumUrl(albumName, artistName, releaseGroupMbid, releaseMbid) {
  if (releaseGroupMbid) return `https://listenbrainz.org/album/${releaseGroupMbid}/`;
  if (releaseMbid) return `https://musicbrainz.org/release/${releaseMbid}`;
  const term = [artistName, albumName].filter(Boolean).join(' ');
  return `https://listenbrainz.org/search/?search_term=${encodeURIComponent(term)}&search_type=album`;
}

export function buildTrackUrl(trackName, artistName, recordingMbid) {
  if (recordingMbid) return `https://musicbrainz.org/recording/${recordingMbid}`;
  const term = [artistName, trackName].filter(Boolean).join(' ');
  return `https://listenbrainz.org/search/?search_term=${encodeURIComponent(term)}&search_type=track`;
}

function getLocalDateKey(dateObj) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dateObj);
}

function getLocalDayName(dateObj) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
  }).format(dateObj);
}

function normalizeKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase();
}

export function albumLookupKey(artistName, albumName) {
  return `${normalizeKey(artistName)} :: ${normalizeKey(albumName)}`;
}

export function normalizeAlbumText(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(EDITION_SUFFIX_PATTERN, ' ')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function stripArtistAffixes(normalizedTitle, normalizedArtist) {
  if (!normalizedTitle || !normalizedArtist) return normalizedTitle;
  const artistTokens = normalizedArtist.split(' ').filter(Boolean);
  const prefixes = [normalizedArtist];
  const surname = artistTokens[artistTokens.length - 1];
  if (surname && surname.length >= 4 && surname !== normalizedArtist) {
    prefixes.push(surname);
  }

  for (const needle of prefixes) {
    if (normalizedTitle.startsWith(`${needle} `) && normalizedTitle.length > needle.length + 1) {
      return normalizedTitle.slice(needle.length + 1).trim();
    }
    if (normalizedTitle.endsWith(` ${needle}`) && normalizedTitle.length > needle.length + 1) {
      return normalizedTitle.slice(0, -(needle.length + 1)).trim();
    }
  }
  return normalizedTitle;
}

function extractNumbers(normalizedText) {
  return (normalizedText.match(/\d+/g) || []).sort();
}

function stripOpusNumbers(str) {
  return String(str || '')
    .replace(/\b(?:op|opus)\s+\d+[a-z]?\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function compareTokenLists(aTokens, bTokens) {
  if (aTokens.length === 0 || bTokens.length === 0) return 0;

  const aJoined = stripOpusNumbers(aTokens.join(' '));
  const bJoined = stripOpusNumbers(bTokens.join(' '));
  if (!aJoined || !bJoined) return 0;
  if (extractNumbers(aJoined).join(',') !== extractNumbers(bJoined).join(',')) {
    return 0;
  }
  if (aJoined === bJoined) return 1;

  const setA = new Set(aJoined.split(' ').filter(Boolean));
  const setB = new Set(bJoined.split(' ').filter(Boolean));
  if (Math.min(setA.size, setB.size) <= 2) return 0;

  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export function albumTitleSimilarity(listenTitle, candidateTitle, artistName = '') {
  const normListen = normalizeAlbumText(listenTitle);
  const normCandidate = normalizeAlbumText(candidateTitle);
  if (!normListen || !normCandidate) return 0;

  const normArtist = normalizeAlbumText(artistName);
  const listenVariants = [normListen];
  const candidateVariants = [normCandidate];

  if (normArtist) {
    const strippedListen = stripArtistAffixes(normListen, normArtist);
    if (strippedListen && strippedListen !== normListen) listenVariants.push(strippedListen);
    const strippedCandidate = stripArtistAffixes(normCandidate, normArtist);
    if (strippedCandidate && strippedCandidate !== normCandidate) {
      candidateVariants.push(strippedCandidate);
    }
  }

  let best = 0;
  for (const lv of listenVariants) {
    const lTokens = lv.split(' ').filter(Boolean);
    for (const cv of candidateVariants) {
      const cTokens = cv.split(' ').filter(Boolean);
      const score = compareTokenLists(lTokens, cTokens);
      if (score > best) best = score;
    }
  }
  return best;
}

export function albumTitlesMatch(listenTitle, candidateTitle, artistName = '') {
  return albumTitleSimilarity(listenTitle, candidateTitle, artistName) >= 0.75;
}

function containsWholePhrase(haystack, phrase) {
  if (!haystack || !phrase) return false;
  return ` ${haystack} `.includes(` ${phrase} `);
}

export function artistMatchesCandidate(
  listenArtist,
  candidateArtist,
  candidateTitle = '',
  extraArtists = []
) {
  const haystack =
    `${normalizeAlbumText(candidateArtist)} ${normalizeAlbumText(candidateTitle)}`.trim();
  if (!haystack) return false;

  const candidates = [listenArtist, ...(Array.isArray(extraArtists) ? extraArtists : [])];
  for (const artist of candidates) {
    const norm = normalizeAlbumText(artist);
    if (!norm) continue;
    if (containsWholePhrase(haystack, norm)) return true;

    const tokens = norm.split(' ').filter(Boolean);
    const surname = tokens[tokens.length - 1];
    if (surname && surname.length >= 4 && containsWholePhrase(haystack, surname)) {
      return true;
    }
  }
  return false;
}

export function getListenMinutes(listen) {
  const info = listen?.track_metadata?.additional_info || {};
  const durationMs = Number(info.duration_ms);
  if (Number.isFinite(durationMs) && durationMs > 0) {
    const mins = durationMs / 60000;
    if (mins <= MAX_TRACK_MINUTES) return mins;
  }

  const durationSec = Number(info.duration);
  if (Number.isFinite(durationSec) && durationSec > 0) {
    const mins = durationSec / 60;
    if (mins <= MAX_TRACK_MINUTES) return mins;
  }

  return DEFAULT_TRACK_MINUTES;
}

function parseListen(listen, releaseGroupMeta = null) {
  const ts = Number(listen?.listened_at);
  const meta = listen?.track_metadata;
  const artist = meta?.artist_name?.trim();
  if (!Number.isFinite(ts) || ts <= 0 || !artist || isExcludedArtist(artist)) return null;

  const mapping = meta.mbid_mapping || {};
  const info = meta.additional_info || {};
  const album = meta.release_name?.trim() || '';
  const track = meta.track_name?.trim() || '';

  const explicitReleaseMbid = info.release_mbid || info.lastfm_release_mbid || null;
  let releaseGroupMbid = mapping.release_group_mbid || info.release_group_mbid || null;
  let image = buildCoverArtUrl(mapping.caa_release_mbid, mapping.caa_id);

  if (releaseGroupMbid && album && releaseGroupMeta?.[releaseGroupMbid]) {
    const rgMeta = releaseGroupMeta[releaseGroupMbid];
    if (rgMeta.name && !albumTitlesMatch(album, rgMeta.name, artist)) {
      releaseGroupMbid = null;
      image = '';
    } else if (!image && rgMeta.caaReleaseMbid && rgMeta.caaId) {
      image = buildCoverArtUrl(rgMeta.caaReleaseMbid, rgMeta.caaId);
    }
  }

  return {
    ts,
    artist,
    album,
    track,
    minutes: getListenMinutes(listen),
    artistMbid: mapping.artist_mbids?.[0] || info.artist_mbids?.[0] || null,
    releaseGroupMbid,
    explicitReleaseMbid,
    recordingMbid: mapping.recording_mbid || info.recording_mbid || null,
    image,
  };
}

function buildCoverArtIndex(allTimeAlbumsRaw, parsedListens) {
  const index = new Map();
  const albums = allTimeAlbumsRaw?.payload?.release_groups || [];
  for (const item of albums) {
    if (isExcludedArtist(item.artist_name)) continue;
    const image = buildCoverArtUrl(item.caa_release_mbid, item.caa_id);
    if (image && item.artist_name && item.release_group_name) {
      index.set(albumLookupKey(item.artist_name, item.release_group_name), image);
    }
  }
  for (const l of parsedListens) {
    if (l.image && l.album) {
      const key = albumLookupKey(l.artist, l.album);
      if (!index.has(key)) index.set(key, l.image);
    }
  }
  return index;
}

function sortByCountDesc(entries) {
  return entries.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function bumpEntry(map, key, create) {
  let entry = map.get(key);
  if (!entry) {
    entry = create();
    map.set(key, entry);
  }
  entry.count += 1;
  return entry;
}

function recordCandidateMbid(countsMap, mbid) {
  if (!mbid) return;
  countsMap.set(mbid, (countsMap.get(mbid) || 0) + 1);
}

function pickMostFrequentKey(countsMap) {
  let bestKey = null;
  let bestCount = 0;
  for (const [key, count] of countsMap.entries()) {
    if (count > bestCount) {
      bestKey = key;
      bestCount = count;
    }
  }
  return bestKey;
}

function resolveAlbumFields(entry, albumResolutions) {
  const resolution = albumResolutions?.[entry.key] || null;
  const verifiedRgMbid = pickMostFrequentKey(entry.releaseGroupCounts);
  const releaseGroupMbid = verifiedRgMbid || resolution?.releaseGroupMbid || null;
  const releaseMbid = resolution?.releaseMbid || null;
  const image = entry.image || resolution?.image || '';
  return {
    name: entry.name,
    url: buildAlbumUrl(entry.name, entry.artist, releaseGroupMbid, releaseMbid),
    artist: entry.artist,
    plays: String(entry.count),
    image,
  };
}

function aggregateWindow(parsedListens, minTs, ctx, limit = WINDOW_LIMIT) {
  const { coverArtIndex, albumResolutions = null } = ctx;
  const artists = new Map();
  const albums = new Map();
  const tracks = new Map();

  for (const l of parsedListens) {
    if (l.ts < minTs) continue;

    const artEntry = bumpEntry(artists, normalizeKey(l.artist), () => ({
      name: l.artist,
      count: 0,
      mbid: l.artistMbid,
    }));
    if (!artEntry.mbid && l.artistMbid) artEntry.mbid = l.artistMbid;

    if (l.album) {
      const albKey = albumLookupKey(l.artist, l.album);
      const albEntry = bumpEntry(albums, albKey, () => ({
        key: albKey,
        name: l.album,
        artist: l.artist,
        count: 0,
        releaseGroupCounts: new Map(),
        image: l.image || coverArtIndex.get(albKey) || '',
      }));
      recordCandidateMbid(albEntry.releaseGroupCounts, l.releaseGroupMbid);
      if (!albEntry.image && l.image) albEntry.image = l.image;
    }

    if (l.track) {
      const trkKey = `${normalizeKey(l.artist)}\0${normalizeKey(l.track)}`;
      const trkEntry = bumpEntry(tracks, trkKey, () => ({
        name: l.track,
        artist: l.artist,
        count: 0,
        recordingMbid: l.recordingMbid,
      }));
      if (!trkEntry.recordingMbid && l.recordingMbid) trkEntry.recordingMbid = l.recordingMbid;
    }
  }

  return {
    artists: sortByCountDesc([...artists.values()])
      .slice(0, limit)
      .map((a) => ({
        name: a.name,
        url: buildArtistUrl(a.name, a.mbid),
        artist: undefined,
        plays: String(a.count),
        image: '',
      })),
    albums: sortByCountDesc([...albums.values()])
      .slice(0, limit)
      .map((a) => resolveAlbumFields(a, albumResolutions)),
    tracks: sortByCountDesc([...tracks.values()])
      .slice(0, limit)
      .map((t) => ({
        name: t.name,
        url: buildTrackUrl(t.name, t.artist, t.recordingMbid),
        artist: t.artist,
        plays: String(t.count),
        image: '',
      })),
  };
}

function mapAllTime(allTimeArtists, allTimeAlbums, allTimeTracks, albumResolutions = null) {
  const artists = (allTimeArtists?.payload?.artists || [])
    .filter((a) => !isExcludedArtist(a.artist_name))
    .map((a) => ({
      name: a.artist_name,
      url: buildArtistUrl(a.artist_name, a.artist_mbid || a.artist_mbids?.[0]),
      artist: undefined,
      plays: String(a.listen_count || 0),
      image: '',
    }));

  const albums = (allTimeAlbums?.payload?.release_groups || [])
    .filter((a) => !isExcludedArtist(a.artist_name))
    .map((a) => {
      const resolution = albumResolutions?.[albumLookupKey(a.artist_name, a.release_group_name)];
      const image = buildCoverArtUrl(a.caa_release_mbid, a.caa_id) || resolution?.image || '';
      return {
        name: a.release_group_name,
        url: buildAlbumUrl(a.release_group_name, a.artist_name, a.release_group_mbid),
        artist: a.artist_name,
        plays: String(a.listen_count || 0),
        image,
      };
    });

  const tracks = (allTimeTracks?.payload?.recordings || [])
    .filter((t) => !isExcludedArtist(t.artist_name))
    .map((t) => ({
      name: t.track_name,
      url: buildTrackUrl(t.track_name, t.artist_name, t.recording_mbid),
      artist: t.artist_name,
      plays: String(t.listen_count || 0),
      image: buildCoverArtUrl(t.caa_release_mbid, t.caa_id),
    }));

  return { artists, albums, tracks };
}

function pickTopEntry(map) {
  let best = null;
  for (const entry of map.values()) {
    if (!best || entry.count > best.count) best = entry;
  }
  return best;
}

function buildDailyHistory(parsedListens, now, albumResolutions = null) {
  const daysMap = new Map();

  for (const l of parsedListens) {
    const date = getLocalDateKey(new Date(l.ts * 1000));
    let day = daysMap.get(date);
    if (!day) {
      day = { minutes: 0, count: 0, artists: new Map(), albums: new Map() };
      daysMap.set(date, day);
    }
    day.count += 1;
    day.minutes += l.minutes;

    const artEntry = bumpEntry(day.artists, normalizeKey(l.artist), () => ({
      name: l.artist,
      count: 0,
      mbid: l.artistMbid,
    }));
    if (!artEntry.mbid && l.artistMbid) artEntry.mbid = l.artistMbid;

    if (l.album) {
      const albKey = albumLookupKey(l.artist, l.album);
      const albEntry = bumpEntry(day.albums, albKey, () => ({
        key: albKey,
        name: l.album,
        artist: l.artist,
        count: 0,
        releaseGroupCounts: new Map(),
      }));
      recordCandidateMbid(albEntry.releaseGroupCounts, l.releaseGroupMbid);
    }
  }

  const todayKey = getLocalDateKey(now);
  const [y, m, d] = todayKey.split('-').map(Number);
  const anchor = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  if (!daysMap.get(todayKey)?.count) {
    anchor.setUTCDate(anchor.getUTCDate() - 1);
  }

  const history = [];
  for (let i = 6; i >= 0; i--) {
    const current = new Date(anchor);
    current.setUTCDate(anchor.getUTCDate() - i);
    const dateStr = getLocalDateKey(current);

    const past = new Date(current);
    past.setUTCDate(past.getUTCDate() - 7);
    const dateStrLast = getLocalDateKey(past);

    const thisDay = daysMap.get(dateStr);
    const lastDay = daysMap.get(dateStrLast);
    const topArtistEntry = thisDay ? pickTopEntry(thisDay.artists) : null;
    const topAlbumEntry = thisDay ? pickTopEntry(thisDay.albums) : null;
    const topAlbumResolution = topAlbumEntry ? albumResolutions?.[topAlbumEntry.key] : null;
    const topAlbumRgMbid = topAlbumEntry
      ? pickMostFrequentKey(topAlbumEntry.releaseGroupCounts) ||
        topAlbumResolution?.releaseGroupMbid ||
        null
      : null;

    history.push({
      dayName: getLocalDayName(current),
      date: dateStr,
      hours: ((thisDay?.minutes || 0) / 60).toFixed(1),
      lastHours: ((lastDay?.minutes || 0) / 60).toFixed(1),
      topArtist: topArtistEntry?.name ?? null,
      topArtistUrl: topArtistEntry
        ? buildArtistUrl(topArtistEntry.name, topArtistEntry.mbid)
        : null,
      topAlbum: topAlbumEntry?.name ?? null,
      topAlbumArtist: topAlbumEntry?.artist ?? null,
      topAlbumUrl: topAlbumEntry
        ? buildAlbumUrl(
            topAlbumEntry.name,
            topAlbumEntry.artist,
            topAlbumRgMbid,
            topAlbumResolution?.releaseMbid || null
          )
        : null,
    });
  }

  return history;
}

export function collectTopAlbumCandidates(raw = {}, now = new Date()) {
  const { listens = [], allTimeAlbums } = raw || {};
  const parsedListens = (Array.isArray(listens) ? listens : [])
    .map((l) => parseListen(l))
    .filter(Boolean);
  const nowSec = Math.floor(now.getTime() / 1000);

  const albumIndex = new Map();
  for (const l of parsedListens) {
    if (!l.album) continue;
    const key = albumLookupKey(l.artist, l.album);
    let info = albumIndex.get(key);
    if (!info) {
      info = {
        key,
        artist: l.artist,
        album: l.album,
        candidateReleaseGroupMbids: new Set(),
        explicitReleaseMbids: new Set(),
        hasInlineCover: false,
      };
      albumIndex.set(key, info);
    }
    if (l.releaseGroupMbid) info.candidateReleaseGroupMbids.add(l.releaseGroupMbid);
    if (l.explicitReleaseMbid) info.explicitReleaseMbids.add(l.explicitReleaseMbid);
    if (l.image) info.hasInlineCover = true;
  }

  const allTimeCoverKeys = new Set();
  for (const item of allTimeAlbums?.payload?.release_groups || []) {
    if (
      buildCoverArtUrl(item.caa_release_mbid, item.caa_id) &&
      item.artist_name &&
      item.release_group_name
    ) {
      allTimeCoverKeys.add(albumLookupKey(item.artist_name, item.release_group_name));
    }
  }

  const topKeys = new Set();
  const windowSpecs = [
    [nowSec - 7 * SECONDS_PER_DAY, 10],
    [nowSec - 90 * SECONDS_PER_DAY, 10],
    [nowSec - 365 * SECONDS_PER_DAY, 15],
  ];

  for (const [minTs, limit] of windowSpecs) {
    const counts = new Map();
    for (const l of parsedListens) {
      if (l.ts < minTs || !l.album) continue;
      const key = albumLookupKey(l.artist, l.album);
      bumpEntry(counts, key, () => ({ key, name: l.album, count: 0 }));
    }
    for (const entry of sortByCountDesc([...counts.values()]).slice(0, limit)) {
      topKeys.add(entry.key);
    }
  }

  for (const day of buildDailyHistory(parsedListens, now)) {
    if (day.topAlbum && day.topAlbumArtist) {
      topKeys.add(albumLookupKey(day.topAlbumArtist, day.topAlbum));
    }
  }

  const candidates = [];
  for (const key of topKeys) {
    const info = albumIndex.get(key);
    if (!info) continue;
    candidates.push({
      key: info.key,
      artist: info.artist,
      album: info.album,
      candidateReleaseGroupMbids: [...info.candidateReleaseGroupMbids],
      explicitReleaseMbids: [...info.explicitReleaseMbids],
      hasCover: info.hasInlineCover || allTimeCoverKeys.has(key),
    });
  }
  return candidates;
}

export function transformMusicData(raw = {}, now = new Date()) {
  const {
    listenCount,
    listens = [],
    allTimeArtists,
    allTimeAlbums,
    allTimeTracks,
    releaseGroupMeta = null,
    albumResolutions = null,
  } = raw || {};
  const parsedListens = (Array.isArray(listens) ? listens : [])
    .map((l) => parseListen(l, releaseGroupMeta))
    .filter(Boolean);
  const coverArtIndex = buildCoverArtIndex(allTimeAlbums, parsedListens);
  const nowSec = Math.floor(now.getTime() / 1000);

  const ctx = { coverArtIndex, albumResolutions };

  return {
    user: { scrobbles: Number.parseInt(listenCount?.payload?.count ?? 0, 10) || 0 },
    history: buildDailyHistory(parsedListens, now, albumResolutions),
    week: aggregateWindow(parsedListens, nowSec - 7 * SECONDS_PER_DAY, ctx),
    month: aggregateWindow(parsedListens, nowSec - 90 * SECONDS_PER_DAY, ctx),
    year: aggregateWindow(parsedListens, nowSec - 365 * SECONDS_PER_DAY, ctx),
    allTime: mapAllTime(allTimeArtists, allTimeAlbums, allTimeTracks, albumResolutions),
  };
}
