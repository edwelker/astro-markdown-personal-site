import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import '../../scripts/lib-credentials.mjs';
import { DEFAULT_USERNAME, LISTENBRAINZ_API_BASE, USER_AGENT } from '../../scripts/music-fetch.mjs';
import { runIfMain, sanitizeUrl } from '../../scripts/lib-utils.mjs';

const execFileAsync = promisify(execFile);
const PAGE_SIZE = 1000;
const MAX_RETRIES = 3;
const PROGRESS_EVERY_PAGES = 25;

const USAGE = `Usage: node ops/music/delete-listens.mjs --artist <name> [options]

Scans your ListenBrainz history and finds matching listens.
Runs in dry-run mode by default. Pass --execute to schedule deletions.

Options:
  --artist <name>       Artist to match (repeatable; case-insensitive substring by default)
  --exact               Require exact case-insensitive artist_name match
  --since YYYY-MM-DD    Only match listens on or after this UTC date
  --until YYYY-MM-DD    Only match listens on or before this UTC date
  --user <name>         ListenBrainz username (default: LISTENBRAINZ_USERNAME or ${DEFAULT_USERNAME})
  --from-export <path>  Scan a ListenBrainz export (.zip, .jsonl, or folder of .jsonl) locally
  --out <path>          Save matched listens to a JSON file
  --from-file <path>    Load matched listens from a saved JSON file instead of scanning
  --execute             Actually call POST /1/delete-listen (default: dry run)
  -h, --help            Show this help
`;

function parseDateArg(value, flag, endOfDay = false) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`Invalid ${flag} date "${value}". Expected YYYY-MM-DD.`);
  }
  const suffix = endOfDay ? 'T23:59:59Z' : 'T00:00:00Z';
  const ms = Date.parse(`${value}${suffix}`);
  if (!Number.isFinite(ms)) {
    throw new Error(`Invalid ${flag} date "${value}".`);
  }
  return Math.floor(ms / 1000);
}

function readNextArg(argv, index, flag) {
  const value = argv[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error(`Missing value for ${flag}`);
  }
  return value;
}

export function parseArgs(argv) {
  const opts = {
    artists: [],
    exact: false,
    sinceTs: null,
    untilTs: null,
    username: process.env.LISTENBRAINZ_USERNAME || DEFAULT_USERNAME,
    fromExport: null,
    outFile: null,
    fromFile: null,
    execute: false,
    help: false,
  };

  const valueHandlers = {
    '--artist': (val) => opts.artists.push(val.trim()),
    '--since': (val) => {
      opts.sinceTs = parseDateArg(val, '--since', false);
    },
    '--until': (val) => {
      opts.untilTs = parseDateArg(val, '--until', true);
    },
    '--user': (val) => {
      opts.username = val.trim();
    },
    '--from-export': (val) => {
      opts.fromExport = val;
    },
    '--out': (val) => {
      opts.outFile = val;
    },
    '--from-file': (val) => {
      opts.fromFile = val;
    },
  };

  const flagHandlers = {
    '--exact': () => {
      opts.exact = true;
    },
    '--execute': () => {
      opts.execute = true;
    },
    '--help': () => {
      opts.help = true;
    },
    '-h': () => {
      opts.help = true;
    },
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (flagHandlers[arg]) {
      flagHandlers[arg]();
    } else if (valueHandlers[arg]) {
      valueHandlers[arg](readNextArg(argv, i, arg));
      i++;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return opts;
}

function normalize(value) {
  return String(value || '')
    .trim()
    .toLowerCase();
}

export function matchesArtist(artistName, targetArtists, { exact = false } = {}) {
  const normalizedArtist = normalize(artistName);
  if (!normalizedArtist) return false;
  return targetArtists
    .map(normalize)
    .filter(Boolean)
    .some((target) => (exact ? normalizedArtist === target : normalizedArtist.includes(target)));
}

export function toMatchRecord(listen) {
  const meta = listen?.track_metadata || {};
  return {
    listened_at: Number(listen.listened_at),
    recording_msid: listen.recording_msid || null,
    artist_name: meta.artist_name || '',
    track_name: meta.track_name || '',
    release_name: meta.release_name || '',
  };
}

function buildHeaders(token, hasBody = false) {
  const headers = {
    Accept: 'application/json',
    'User-Agent': USER_AGENT,
  };
  if (token) headers.Authorization = `Token ${token}`;
  if (hasBody) headers['Content-Type'] = 'application/json';
  return headers;
}

async function waitForRateLimit(res, sleepFn) {
  const remaining = res.headers?.get?.('x-ratelimit-remaining');
  const resetIn = Number(res.headers?.get?.('x-ratelimit-reset-in'));
  const shouldWait = remaining !== null && remaining !== undefined && Number(remaining) <= 1;
  if (shouldWait && Number.isFinite(resetIn) && resetIn > 0) {
    await sleepFn((resetIn + 0.2) * 1000);
  }
}

export async function requestJson(
  url,
  { method = 'GET', token = '', body = null, fetchFn = fetch, sleepFn = delay } = {}
) {
  const init = {
    method,
    headers: buildHeaders(token, body !== null),
  };
  if (body !== null) init.body = JSON.stringify(body);

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const res = await fetchFn(url, init);
    const retryable = res.status === 429 || res.status >= 500;

    if (retryable && attempt < MAX_RETRIES) {
      const resetIn = Number(res.headers?.get?.('x-ratelimit-reset-in'));
      const waitSec = Number.isFinite(resetIn) && resetIn > 0 ? resetIn + 0.5 : (attempt + 1) * 2;
      await sleepFn(waitSec * 1000);
      continue;
    }

    if (!res.ok) {
      throw new Error(`Request failed: ${res.status} ${res.statusText} (${sanitizeUrl(url)})`);
    }

    await waitForRateLimit(res, sleepFn);
    if (res.status === 204) return null;

    const contentType = res.headers?.get?.('content-type') || '';
    if (contentType.includes('text/html')) {
      throw new Error(
        'ListenBrainz returned an HTML anti-bot challenge instead of JSON. Download your export at https://listenbrainz.org/settings/export/ and re-run with --from-export <path>.'
      );
    }

    return res.json();
  }
}

export async function scanMatchingListens({
  username,
  artists,
  exact = false,
  sinceTs = null,
  untilTs = null,
  token = '',
  fetchFn = fetch,
  sleepFn = delay,
  onProgress = () => {},
}) {
  const encodedUser = encodeURIComponent(username);
  const matches = [];
  const seenKeys = new Set();
  let scanned = 0;
  let pages = 0;
  let maxTs = untilTs ? untilTs + 1 : null;
  let earliestScanned = null;
  let latestScanned = null;

  while (true) {
    const query = maxTs ? `count=${PAGE_SIZE}&max_ts=${maxTs}` : `count=${PAGE_SIZE}`;
    const url = `${LISTENBRAINZ_API_BASE}/user/${encodedUser}/listens?${query}`;
    const data = await requestJson(url, { token, fetchFn, sleepFn });
    const batch = data?.payload?.listens || [];
    if (batch.length === 0) break;

    pages++;
    scanned += batch.length;
    if (latestScanned === null) latestScanned = batch[0].listened_at;
    earliestScanned = batch[batch.length - 1].listened_at;

    for (const listen of batch) {
      const ts = Number(listen.listened_at);
      if (sinceTs !== null && ts < sinceTs) continue;
      if (untilTs !== null && ts > untilTs) continue;
      if (!matchesArtist(listen?.track_metadata?.artist_name, artists, { exact })) continue;

      const record = toMatchRecord(listen);
      const key = `${record.listened_at}:${record.recording_msid || ''}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        matches.push(record);
      }
    }

    if (pages % PROGRESS_EVERY_PAGES === 0) {
      onProgress({ pages, scanned, matched: matches.length, oldestTs: earliestScanned });
    }

    const oldestTs = batch[batch.length - 1]?.listened_at;
    if (!oldestTs || (sinceTs !== null && oldestTs <= sinceTs) || batch.length < PAGE_SIZE) {
      break;
    }
    maxTs = oldestTs;
  }

  return { matches, scanned, pages, earliestScanned, latestScanned };
}

async function collectJsonlFiles(targetPath) {
  const stat = await fs.stat(targetPath);
  if (stat.isFile()) return [targetPath];

  const entries = await fs.readdir(targetPath, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const fullPath = path.join(targetPath, entry.name);
      if (entry.isDirectory()) return collectJsonlFiles(fullPath);
      return entry.name.endsWith('.jsonl') ? [fullPath] : [];
    })
  );
  return nested.flat().sort();
}

async function readExportChunks(exportPath) {
  if (exportPath.toLowerCase().endsWith('.zip')) {
    const { stdout } = await execFileAsync('unzip', ['-p', exportPath, '*.jsonl'], {
      maxBuffer: 512 * 1024 * 1024,
    });
    return [stdout];
  }

  const files = await collectJsonlFiles(exportPath);
  return Promise.all(files.map((file) => fs.readFile(file, 'utf8')));
}

export async function scanExportListens({
  exportPath,
  artists,
  exact = false,
  sinceTs = null,
  untilTs = null,
}) {
  const chunks = await readExportChunks(exportPath);
  const matches = [];
  const seenKeys = new Set();
  let scanned = 0;
  let earliestScanned = null;
  let latestScanned = null;

  for (const chunk of chunks) {
    for (const rawLine of chunk.split('\n')) {
      const line = rawLine.trim();
      if (!line) continue;
      const listen = JSON.parse(line);
      const ts = Number(listen.listened_at);
      scanned++;
      if (Number.isFinite(ts)) {
        earliestScanned = earliestScanned === null ? ts : Math.min(earliestScanned, ts);
        latestScanned = latestScanned === null ? ts : Math.max(latestScanned, ts);
      }

      if (sinceTs !== null && ts < sinceTs) continue;
      if (untilTs !== null && ts > untilTs) continue;
      if (!matchesArtist(listen?.track_metadata?.artist_name, artists, { exact })) continue;

      const record = toMatchRecord(listen);
      const key = `${record.listened_at}:${record.recording_msid || ''}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        matches.push(record);
      }
    }
  }

  return { matches, scanned, pages: chunks.length, earliestScanned, latestScanned };
}

function countBy(items, keyFn) {
  const counts = new Map();
  for (const item of items) {
    const key = keyFn(item);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

function formatDate(ts) {
  if (!ts) return 'n/a';
  return new Date(ts * 1000).toISOString().slice(0, 10);
}

function formatDateTime(ts) {
  return new Date(ts * 1000).toISOString().replace('T', ' ').slice(0, 19) + 'Z';
}

export function summarizeMatches(matches) {
  const sorted = [...matches].sort((a, b) => a.listened_at - b.listened_at);
  const missingMsid = sorted.filter((m) => !m.recording_msid).length;
  const byArtist = countBy(sorted, (m) => m.artist_name || '(unknown)');
  const byYear = countBy(sorted, (m) => formatDate(m.listened_at).slice(0, 4)).sort((a, b) =>
    a[0].localeCompare(b[0])
  );
  const byTrack = countBy(sorted, (m) => `${m.artist_name} - ${m.track_name}`);

  return {
    total: sorted.length,
    missingMsid,
    earliestTs: sorted[0]?.listened_at ?? null,
    latestTs: sorted[sorted.length - 1]?.listened_at ?? null,
    byArtist,
    byYear,
    topTracks: byTrack.slice(0, 15),
    earliestSample: sorted.slice(0, 5),
    latestSample: sorted.slice(-5),
  };
}

export function formatReport(summary, scanStats = null) {
  const lines = [];
  if (scanStats) {
    lines.push(
      `Scanned ${scanStats.scanned.toLocaleString()} listens across ${scanStats.pages} pages (${formatDate(scanStats.earliestScanned)} to ${formatDate(scanStats.latestScanned)}).`
    );
  }
  lines.push(`Matched ${summary.total.toLocaleString()} listens.`);

  if (summary.total === 0) return lines.join('\n');

  lines.push(`Date range: ${formatDate(summary.earliestTs)} to ${formatDate(summary.latestTs)}`);
  if (summary.missingMsid > 0) {
    lines.push(`Warning: ${summary.missingMsid} matched listens are missing recording_msid.`);
  }

  lines.push('\nBy artist_name:');
  for (const [artist, count] of summary.byArtist) {
    lines.push(`  ${String(count).padStart(5)}  ${artist}`);
  }

  lines.push('\nBy year:');
  for (const [year, count] of summary.byYear) {
    lines.push(`  ${year}: ${count}`);
  }

  lines.push('\nTop tracks:');
  for (const [track, count] of summary.topTracks) {
    lines.push(`  ${String(count).padStart(5)}  ${track}`);
  }

  lines.push('\nEarliest 5 matches:');
  for (const m of summary.earliestSample) {
    lines.push(`  ${formatDateTime(m.listened_at)} | ${m.artist_name} | ${m.track_name}`);
  }

  lines.push('\nLatest 5 matches:');
  for (const m of summary.latestSample) {
    lines.push(`  ${formatDateTime(m.listened_at)} | ${m.artist_name} | ${m.track_name}`);
  }

  return lines.join('\n');
}

export async function deleteListens(
  matches,
  { token, fetchFn = fetch, sleepFn = delay, onProgress = () => {} }
) {
  if (!token) {
    throw new Error('LISTENBRAINZ_TOKEN is required to delete listens.');
  }

  const url = `${LISTENBRAINZ_API_BASE}/delete-listen`;
  let deleted = 0;
  let skipped = 0;

  for (const item of matches) {
    if (!item.listened_at || !item.recording_msid) {
      skipped++;
      continue;
    }

    await requestJson(url, {
      method: 'POST',
      token,
      body: {
        listened_at: item.listened_at,
        recording_msid: item.recording_msid,
      },
      fetchFn,
      sleepFn,
    });
    deleted++;

    if (deleted % 50 === 0) {
      onProgress({ deleted, total: matches.length });
    }
  }

  return { deleted, skipped };
}

async function loadMatches(opts, token) {
  if (opts.fromFile) {
    const raw = await fs.readFile(opts.fromFile, 'utf8');
    const parsed = JSON.parse(raw);
    const matches = Array.isArray(parsed) ? parsed : parsed.matches || [];
    return { matches, scanStats: null };
  }

  if (opts.fromExport) {
    const scanStats = await scanExportListens({
      exportPath: opts.fromExport,
      artists: opts.artists,
      exact: opts.exact,
      sinceTs: opts.sinceTs,
      untilTs: opts.untilTs,
    });
    return { matches: scanStats.matches, scanStats };
  }

  const scanStats = await scanMatchingListens({
    username: opts.username,
    artists: opts.artists,
    exact: opts.exact,
    sinceTs: opts.sinceTs,
    untilTs: opts.untilTs,
    token,
    onProgress: ({ scanned, matched, oldestTs }) => {
      console.error(
        `Scanned ${scanned.toLocaleString()} listens (oldest: ${formatDate(oldestTs)}), ${matched} matches so far...`
      );
    },
  });

  return { matches: scanStats.matches, scanStats };
}

export async function run(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) {
    console.log(USAGE);
    return;
  }

  if (!opts.fromFile && opts.artists.length === 0) {
    throw new Error('Provide at least one --artist <name> (or --from-file <path>). Use --help.');
  }

  const needsToken = opts.execute || (!opts.fromFile && !opts.fromExport);
  const token = process.env.LISTENBRAINZ_TOKEN || '';
  if (needsToken && !token) {
    throw new Error('LISTENBRAINZ_TOKEN is required in your environment or .env.');
  }

  const { matches, scanStats } = await loadMatches(opts, token);
  const summary = summarizeMatches(matches);

  console.log(formatReport(summary, scanStats));

  if (opts.outFile) {
    await fs.writeFile(opts.outFile, JSON.stringify(matches, null, 2) + '\n', 'utf8');
    console.log(`\nSaved ${matches.length} matched listens to ${opts.outFile}`);
  }

  if (!opts.execute) {
    console.log('\nDry run only. No listens were deleted. Re-run with --execute to delete.');
    return;
  }

  const result = await deleteListens(matches, {
    token,
    onProgress: ({ deleted, total }) => {
      console.error(`Scheduled ${deleted}/${total} deletions...`);
    },
  });

  console.log(
    `\nScheduled ${result.deleted} listens for deletion (${result.skipped} skipped). ListenBrainz processes deletes after the top of the hour.`
  );
}

runIfMain(import.meta.url, () => run());
