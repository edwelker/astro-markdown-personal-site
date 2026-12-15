import { fileURLToPath } from 'node:url';

const SENSITIVE_PARAMS = new Set(['api_key', 'token', 'key', 'secret', 'x-plex-token']);

export function sanitizeUrl(rawUrl) {
  const input = String(rawUrl ?? '');
  try {
    const parsed = new URL(input);
    for (const paramKey of [...parsed.searchParams.keys()]) {
      if (SENSITIVE_PARAMS.has(paramKey.toLowerCase())) {
        parsed.searchParams.set(paramKey, 'REDACTED');
      }
    }
    return parsed.toString();
  } catch {
    return input.replace(/([?&](?:api_key|token|key|secret|x-plex-token)=)[^&]+/gi, '$1REDACTED');
  }
}

export async function fetchOrThrow(url, options = {}) {
  const res = await fetch(url, options);
  if (!res.ok) {
    const err = new Error(`Request failed: ${res.status} ${res.statusText} (${sanitizeUrl(url)})`);
    err.status = res.status;
    err.statusText = res.statusText;
    throw err;
  }
  return res;
}

export function runIfMain(metaUrl, runFn) {
  if (process.argv[1] === fileURLToPath(metaUrl)) {
    runFn();
  }
}
