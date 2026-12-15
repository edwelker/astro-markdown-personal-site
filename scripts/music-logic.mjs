const DEFAULT_TRACK_MINUTES = 3.5;
const MAX_TRACK_MINUTES = 60;
const WINDOW_LIMIT = 40;
const SECONDS_PER_DAY = 24 * 60 * 60;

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

export function buildAlbumUrl(albumName, artistName, releaseGroupMbid) {
  if (releaseGroupMbid) return `https://listenbrainz.org/album/${releaseGroupMbid}/`;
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

function albumLookupKey(artistName, albumName) {
  return `${normalizeKey(artistName)}\0${normalizeKey(albumName)}`;
}

// ListenBrainz auto-mapping matches classical tracks by (composer, movement)
// and ignores release_name; pin specific albums to their actual MusicBrainz release group.
export const ALBUM_OVERRIDES = {
  [albumLookupKey('Sergei Prokofiev', 'Cinderella / "Classical" Symphony')]: {
    releaseGroupMbid: 'f612ef7c-8ee7-4db1-b653-f546efe891d2',
    image: buildCoverArtUrl('50950b7b-db98-4a4f-9a96-1240cc159016', '39876093854'),
  },
};

function getAlbumOverride(artistName, albumName) {
  if (!artistName || !albumName) return null;
  return ALBUM_OVERRIDES[albumLookupKey(artistName, albumName)] || null;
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

function parseListen(listen) {
  const ts = Number(listen?.listened_at);
  const meta = listen?.track_metadata;
  const artist = meta?.artist_name?.trim();
  if (!Number.isFinite(ts) || ts <= 0 || !artist || isExcludedArtist(artist)) return null;

  const mapping = meta.mbid_mapping || {};
  const info = meta.additional_info || {};
  const album = meta.release_name?.trim() || '';
  const track = meta.track_name?.trim() || '';
  const albumOverride = getAlbumOverride(artist, album);

  return {
    ts,
    artist,
    album,
    track,
    minutes: getListenMinutes(listen),
    artistMbid: mapping.artist_mbids?.[0] || info.artist_mbids?.[0] || null,
    releaseGroupMbid:
      albumOverride?.releaseGroupMbid ||
      mapping.release_group_mbid ||
      info.release_group_mbid ||
      null,
    recordingMbid: mapping.recording_mbid || info.recording_mbid || null,
    image: albumOverride?.image || buildCoverArtUrl(mapping.caa_release_mbid, mapping.caa_id),
  };
}

function buildCoverArtIndex(allTimeAlbumsRaw, parsedListens) {
  const index = new Map();
  const albums = allTimeAlbumsRaw?.payload?.release_groups || [];
  for (const item of albums) {
    if (isExcludedArtist(item.artist_name)) continue;
    const override = getAlbumOverride(item.artist_name, item.release_group_name);
    const image = override?.image || buildCoverArtUrl(item.caa_release_mbid, item.caa_id);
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

function aggregateWindow(parsedListens, minTs, coverArtIndex, limit = WINDOW_LIMIT) {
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
        name: l.album,
        artist: l.artist,
        count: 0,
        releaseGroupMbid: l.releaseGroupMbid,
        image: l.image || coverArtIndex.get(albKey) || '',
      }));
      if (!albEntry.releaseGroupMbid && l.releaseGroupMbid) {
        albEntry.releaseGroupMbid = l.releaseGroupMbid;
      }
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
      .map((a) => ({
        name: a.name,
        url: buildAlbumUrl(a.name, a.artist, a.releaseGroupMbid),
        artist: a.artist,
        plays: String(a.count),
        image: a.image,
      })),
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

function mapAllTime(allTimeArtists, allTimeAlbums, allTimeTracks) {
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
      const override = getAlbumOverride(a.artist_name, a.release_group_name);
      return {
        name: a.release_group_name,
        url: buildAlbumUrl(
          a.release_group_name,
          a.artist_name,
          override?.releaseGroupMbid || a.release_group_mbid
        ),
        artist: a.artist_name,
        plays: String(a.listen_count || 0),
        image: override?.image || buildCoverArtUrl(a.caa_release_mbid, a.caa_id),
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

function buildDailyHistory(parsedListens, now) {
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
      const albEntry = bumpEntry(day.albums, albumLookupKey(l.artist, l.album), () => ({
        name: l.album,
        artist: l.artist,
        count: 0,
        releaseGroupMbid: l.releaseGroupMbid,
      }));
      if (!albEntry.releaseGroupMbid && l.releaseGroupMbid) {
        albEntry.releaseGroupMbid = l.releaseGroupMbid;
      }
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
        ? buildAlbumUrl(topAlbumEntry.name, topAlbumEntry.artist, topAlbumEntry.releaseGroupMbid)
        : null,
    });
  }

  return history;
}

export function transformMusicData(raw = {}, now = new Date()) {
  const { listenCount, listens = [], allTimeArtists, allTimeAlbums, allTimeTracks } = raw || {};
  const parsedListens = (Array.isArray(listens) ? listens : []).map(parseListen).filter(Boolean);
  const coverArtIndex = buildCoverArtIndex(allTimeAlbums, parsedListens);
  const nowSec = Math.floor(now.getTime() / 1000);

  return {
    user: { scrobbles: Number.parseInt(listenCount?.payload?.count ?? 0, 10) || 0 },
    history: buildDailyHistory(parsedListens, now),
    week: aggregateWindow(parsedListens, nowSec - 7 * SECONDS_PER_DAY, coverArtIndex),
    month: aggregateWindow(parsedListens, nowSec - 90 * SECONDS_PER_DAY, coverArtIndex),
    year: aggregateWindow(parsedListens, nowSec - 365 * SECONDS_PER_DAY, coverArtIndex),
    allTime: mapAllTime(allTimeArtists, allTimeAlbums, allTimeTracks),
  };
}
