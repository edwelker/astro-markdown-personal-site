import fs from 'node:fs/promises';
import path from 'node:path';
import { runIfMain } from './lib-utils.mjs';

const DEFAULT_THRESHOLD = 5;
const DEFAULT_REPEAT_EVERY = 4;
const MAX_ERROR_LEN = 180;

export function updateFailureState(prevState = {}, report = { results: [] }) {
  const nextState = { ...prevState };
  const ranAt = report.ranAt || new Date().toISOString();

  for (const result of report.results || []) {
    if (result.ok) {
      delete nextState[result.name];
      continue;
    }

    const prev = prevState[result.name];
    nextState[result.name] = {
      streak: (prev?.streak || 0) + 1,
      firstFailedAt: prev?.firstFailedAt || ranAt,
      lastFailedAt: ranAt,
      kind: result.error?.kind || 'upstream',
      status: result.error?.status ?? null,
      message: result.error?.message || 'Unknown error',
    };
  }

  return nextState;
}

export function selectAlerts(
  state = {},
  { threshold = DEFAULT_THRESHOLD, repeatEvery = DEFAULT_REPEAT_EVERY } = {}
) {
  const entries = Object.entries(state);
  const failing = entries.filter(([, info]) => (info?.streak || 0) >= threshold);
  const toNotify = failing.filter(
    ([, info]) =>
      info.streak === threshold ||
      (repeatEvery > 0 && (info.streak - threshold) % repeatEvery === 0)
  );
  return { failing, toNotify };
}

function truncate(text, maxLen = MAX_ERROR_LEN) {
  const clean = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 3)}...`;
}

export function formatDiscordAlert(entries, { runUrl } = {}) {
  const lines = ['**ETL failure alert (eddiewelker.com)**'];

  for (const [name, info] of entries) {
    const authHint = info.kind === 'auth' ? ' (check token / API key)' : '';
    const statusLabel = info.status ? ` HTTP ${info.status}` : '';
    lines.push(
      `- **${name}**: ${info.streak} consecutive failures [${info.kind}${statusLabel}]${authHint}: ${truncate(info.message)}`
    );
  }

  if (runUrl) {
    lines.push(`Run: ${runUrl}`);
  }

  return { content: lines.join('\n') };
}

export async function postDiscordAlert(webhookUrl, payload, fetchFn = fetch) {
  const res = await fetchFn(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`Discord webhook failed: ${res.status} ${res.statusText}`);
  }
}

export function parseCliArgs(argv) {
  const opts = {
    reportPath: null,
    statePath: 'src/data/cache/etl-status.json',
    threshold: DEFAULT_THRESHOLD,
    repeatEvery: DEFAULT_REPEAT_EVERY,
    updateOnly: false,
    notify: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--report' && argv[i + 1]) {
      opts.reportPath = argv[++i];
    } else if (arg === '--state' && argv[i + 1]) {
      opts.statePath = argv[++i];
    } else if (arg === '--threshold' && argv[i + 1]) {
      opts.threshold = Number(argv[++i]);
    } else if (arg === '--repeat-every' && argv[i + 1]) {
      opts.repeatEvery = Number(argv[++i]);
    } else if (arg === '--update-only') {
      opts.updateOnly = true;
    } else if (arg === '--notify') {
      opts.notify = true;
    }
  }

  return opts;
}

async function readJsonOrDefault(filePath, fallback) {
  try {
    const content = await fs.readFile(filePath, 'utf-8');
    return JSON.parse(content);
  } catch {
    return fallback;
  }
}

export async function runNotify({
  reportPath,
  statePath = 'src/data/cache/etl-status.json',
  threshold = DEFAULT_THRESHOLD,
  repeatEvery = DEFAULT_REPEAT_EVERY,
  updateOnly = false,
  notify = false,
  webhookUrl = process.env.DISCORD_WEBHOOK_URL,
  runUrl = process.env.GITHUB_RUN_URL,
  fetchFn = fetch,
} = {}) {
  const prevState = await readJsonOrDefault(statePath, {});
  let state = prevState;

  if (updateOnly || !notify) {
    if (!reportPath) {
      throw new Error('Missing --report <path> argument');
    }
    const report = JSON.parse(await fs.readFile(reportPath, 'utf-8'));
    state = updateFailureState(prevState, report);

    if (JSON.stringify(prevState) !== JSON.stringify(state)) {
      await fs.mkdir(path.dirname(path.resolve(statePath)), { recursive: true });
      await fs.writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`);
    }
  }

  const { failing, toNotify } = selectAlerts(state, { threshold, repeatEvery });

  if (updateOnly) {
    return { state, failing, toNotify, notified: false, shouldFail: false };
  }

  let notified = false;
  if (toNotify.length > 0) {
    const payload = formatDiscordAlert(toNotify, { runUrl });
    if (webhookUrl) {
      await postDiscordAlert(webhookUrl, payload, fetchFn);
      notified = true;
      console.log(`📣 Sent Discord ETL alert for ${toNotify.map(([n]) => n).join(', ')}`);
    } else {
      console.warn(
        `⚠️ DISCORD_WEBHOOK_URL not set; skipping Discord alert for ${toNotify.map(([n]) => n).join(', ')}`
      );
    }
  }

  return { state, failing, toNotify, notified, shouldFail: failing.length > 0 };
}

runIfMain(import.meta.url, async () => {
  const opts = parseCliArgs(process.argv.slice(2));
  const result = await runNotify(opts);
  if (result.shouldFail) {
    console.error(
      `❌ ${result.failing.length} ETL(s) reached ${opts.threshold}+ consecutive failures: ${result.failing.map(([name, info]) => `${name} (${info.streak}, ${info.kind})`).join(', ')}`
    );
    process.exitCode = 1;
  }
});
