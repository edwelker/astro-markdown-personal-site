import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { fileURLToPath } from 'node:url';
import '../../scripts/lib-credentials.mjs';
import { runIfMain } from '../../scripts/lib-utils.mjs';

const FLICKR_REST_URL = 'https://api.flickr.com/services/rest';
const FLICKR_REQUEST_TOKEN_URL = 'https://www.flickr.com/services/oauth/request_token';
const FLICKR_AUTHORIZE_URL = 'https://www.flickr.com/services/oauth/authorize';
const FLICKR_ACCESS_TOKEN_URL = 'https://www.flickr.com/services/oauth/access_token';
const BASE58_ALPHABET = '123456789abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';

export function rfc3986Encode(str) {
  return encodeURIComponent(String(str)).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

export function decodeBase58(code) {
  let num = 0n;
  for (const ch of code) {
    const idx = BASE58_ALPHABET.indexOf(ch);
    if (idx === -1) return null;
    num = num * 58n + BigInt(idx);
  }
  return num.toString();
}

export function extractPhotoId(raw) {
  const value = String(raw).trim();
  if (/^\d+$/.test(value)) {
    return { id: value, warning: null };
  }

  // Standard Flickr photo URL: /photos/<user>/<photo_id>/...
  const standardMatch = value.match(/flickr\.com\/photos\/[^/]+\/(\d+)/i);
  if (standardMatch) {
    return { id: standardMatch[1], warning: null };
  }

  // Short flic.kr/p/<base58> URL
  const shortMatch = value.match(/flic\.kr\/p\/([1-9a-km-zA-HJ-NP-Z]+)/i);
  if (shortMatch) {
    const decoded = decodeBase58(shortMatch[1]);
    if (decoded) return { id: decoded, warning: null };
  }

  // Guest pass URL (/gp/<user>/<token>)
  if (/flickr\.com\/gp\//i.test(value)) {
    return {
      id: null,
      warning: `Guest pass URL doesn't contain a photo ID (${value}). Open it in your browser and paste the /photos/.../<id>/ URL or photo ID.`,
    };
  }

  return { id: null, warning: `Unrecognized Flickr URL or photo ID: ${value}` };
}

export function signOAuthRequest({
  method,
  url,
  params = {},
  consumerKey,
  consumerSecret,
  token = '',
  tokenSecret = '',
  nonce = crypto.randomBytes(16).toString('hex'),
  timestamp = Math.floor(Date.now() / 1000).toString(),
}) {
  const oauthParams = {
    oauth_consumer_key: consumerKey,
    oauth_nonce: nonce,
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: timestamp,
    oauth_version: '1.0',
    ...(token ? { oauth_token: token } : {}),
  };

  const allParams = { ...params, ...oauthParams };
  const normalized = Object.keys(allParams)
    .sort()
    .map((k) => `${rfc3986Encode(k)}=${rfc3986Encode(allParams[k])}`)
    .join('&');

  const baseString = [method.toUpperCase(), rfc3986Encode(url), rfc3986Encode(normalized)].join(
    '&'
  );

  const signingKey = `${rfc3986Encode(consumerSecret)}&${rfc3986Encode(tokenSecret)}`;
  const signature = crypto.createHmac('sha1', signingKey).update(baseString).digest('base64');

  return { ...allParams, oauth_signature: signature };
}

async function flickrSignedRequest({
  method = 'POST',
  url = FLICKR_REST_URL,
  params = {},
  consumerKey,
  consumerSecret,
  token = '',
  tokenSecret = '',
}) {
  const signed = signOAuthRequest({
    method,
    url,
    params,
    consumerKey,
    consumerSecret,
    token,
    tokenSecret,
  });

  const query = new URLSearchParams(signed).toString();
  const res =
    method.toUpperCase() === 'GET'
      ? await fetch(`${url}?${query}`)
      : await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: query,
        });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Flickr HTTP ${res.status}: ${text}`);
  }
  return text;
}

async function callFlickrJson(methodName, params, creds, httpMethod = 'POST') {
  const text = await flickrSignedRequest({
    method: httpMethod,
    url: FLICKR_REST_URL,
    params: {
      method: methodName,
      format: 'json',
      nojsoncallback: '1',
      ...params,
    },
    ...creds,
  });
  const data = JSON.parse(text);
  if (data.stat !== 'ok') {
    throw new Error(`Flickr API ${methodName} failed (${data.code}): ${data.message}`);
  }
  return data;
}

async function runAuthFlow() {
  const consumerKey = process.env.FLICKR_API_KEY;
  const consumerSecret = process.env.FLICKR_API_SECRET;
  if (!consumerKey || !consumerSecret) {
    throw new Error(
      'Set FLICKR_API_KEY and FLICKR_API_SECRET in .env first (from https://www.flickr.com/services/apps/by/me).'
    );
  }

  const reqText = await flickrSignedRequest({
    method: 'GET',
    url: FLICKR_REQUEST_TOKEN_URL,
    params: { oauth_callback: 'oob' },
    consumerKey,
    consumerSecret,
  });
  const reqParams = new URLSearchParams(reqText);
  const reqToken = reqParams.get('oauth_token');
  const reqSecret = reqParams.get('oauth_token_secret');
  if (!reqToken || !reqSecret) {
    throw new Error(`Unexpected request_token response: ${reqText}`);
  }

  const authUrl = `${FLICKR_AUTHORIZE_URL}?oauth_token=${encodeURIComponent(reqToken)}&perms=write`;
  console.log('\n1. Open this URL in your browser and authorize write access:');
  console.log(`   ${authUrl}\n`);

  const rl = readline.createInterface({ input, output });
  try {
    const verifier = (await rl.question('2. Paste the 9-digit verification code (xxx-xxx-xxx): '))
      .trim()
      .replace(/\s+/g, '');

    const accText = await flickrSignedRequest({
      method: 'GET',
      url: FLICKR_ACCESS_TOKEN_URL,
      params: { oauth_verifier: verifier },
      consumerKey,
      consumerSecret,
      token: reqToken,
      tokenSecret: reqSecret,
    });
    const accParams = new URLSearchParams(accText);
    const accessToken = accParams.get('oauth_token');
    const accessSecret = accParams.get('oauth_token_secret');
    const username = accParams.get('username') || 'your account';

    if (!accessToken || !accessSecret) {
      throw new Error(`Unexpected access_token response: ${accText}`);
    }

    console.log(`\nAuthorized as ${username}.`);
    const answer = (
      await rl.question('Append FLICKR_OAUTH_TOKEN and FLICKR_OAUTH_TOKEN_SECRET to .env? [y/N]: ')
    )
      .trim()
      .toLowerCase();

    const envLines = `\nFLICKR_OAUTH_TOKEN=${accessToken}\nFLICKR_OAUTH_TOKEN_SECRET=${accessSecret}\n`;
    if (answer === 'y' || answer === 'yes') {
      const rootDir = path.dirname(fileURLToPath(import.meta.url));
      const envPath = path.join(rootDir, '../../.env');
      fs.appendFileSync(envPath, envLines, 'utf-8');
      console.log('Saved to .env.');
    } else {
      console.log('\nAdd these lines to .env:');
      console.log(envLines.trim());
    }
  } finally {
    rl.close();
  }
}

async function updatePhotoVisibility(photoId, visibilityMode, creds, newTitle = null, tags = null) {
  if (visibilityMode !== 'keep') {
    const makePublic = visibilityMode === 'public';
    const permsData = await callFlickrJson(
      'flickr.photos.getPerms',
      { photo_id: photoId },
      creds,
      'GET'
    );
    const p = permsData.perms;

    await callFlickrJson(
      'flickr.photos.setPerms',
      {
        photo_id: photoId,
        is_public: makePublic ? '1' : '0',
        is_friend: String(p.isfriend ?? 0),
        is_family: String(p.isfamily ?? 0),
        perm_comment: String(p.permcomment ?? 3),
        perm_addmeta: String(p.permaddmeta ?? 2),
      },
      creds,
      'POST'
    );
  }

  if (newTitle) {
    const infoData = await callFlickrJson(
      'flickr.photos.getInfo',
      { photo_id: photoId },
      creds,
      'GET'
    );
    const existingDesc = infoData.photo?.description?._content ?? '';
    await callFlickrJson(
      'flickr.photos.setMeta',
      {
        photo_id: photoId,
        title: newTitle,
        description: existingDesc,
      },
      creds,
      'POST'
    );
  }

  if (tags) {
    await callFlickrJson(
      'flickr.photos.addTags',
      {
        photo_id: photoId,
        tags,
      },
      creds,
      'POST'
    );
  }

  let imageUrl = null;
  if (visibilityMode === 'public') {
    const sizesData = await callFlickrJson(
      'flickr.photos.getSizes',
      { photo_id: photoId },
      creds,
      'GET'
    );
    const sizes = sizesData.sizes?.size || [];
    const preferred =
      sizes.find((s) => s.label === 'Large') ||
      sizes.find((s) => s.label === 'Medium 800') ||
      sizes[sizes.length - 1];
    imageUrl = preferred?.source || null;
  }

  return { photoId, visibilityMode, imageUrl, title: newTitle, tags };
}

function printUsage() {
  console.log(`Usage:
  npm run flickr:public -- --auth
  npm run flickr:public -- <flickr-url-or-id> [more urls or ids...]
  npm run flickr:public -- --title "My Photo Title" --tags "cycling, \"bassi rachel\"" <flickr-url-or-id>
  npm run flickr:public -- --private [--title "..."] [--tags "..."] <flickr-url-or-id> [...]
  npm run flickr:public -- --meta-only [--title "..."] [--tags "..."] <flickr-url-or-id> [...]

Requires in .env:
  FLICKR_API_KEY
  FLICKR_API_SECRET
  FLICKR_OAUTH_TOKEN          (generated via --auth)
  FLICKR_OAUTH_TOKEN_SECRET   (generated via --auth)`);
}

export async function run() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    printUsage();
    return;
  }

  if (args.includes('--auth')) {
    await runAuthFlow();
    return;
  }

  const visibilityMode = args.includes('--meta-only')
    ? 'keep'
    : args.includes('--private')
      ? 'private'
      : 'public';
  let newTitle = null;
  let tags = null;
  const inputs = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--title' && i + 1 < args.length) {
      newTitle = args[++i];
    } else if (args[i] === '--tags' && i + 1 < args.length) {
      tags = args[++i];
    } else if (!args[i].startsWith('--')) {
      inputs.push(args[i]);
    }
  }

  if (inputs.length === 0) {
    printUsage();
    return;
  }

  const creds = {
    consumerKey: process.env.FLICKR_API_KEY,
    consumerSecret: process.env.FLICKR_API_SECRET,
    token: process.env.FLICKR_OAUTH_TOKEN,
    tokenSecret: process.env.FLICKR_OAUTH_TOKEN_SECRET,
  };

  const missing = [];
  if (!creds.consumerKey) missing.push('FLICKR_API_KEY');
  if (!creds.consumerSecret) missing.push('FLICKR_API_SECRET');
  if (!creds.token) missing.push('FLICKR_OAUTH_TOKEN');
  if (!creds.tokenSecret) missing.push('FLICKR_OAUTH_TOKEN_SECRET');

  if (missing.length > 0) {
    console.error(`Missing Flickr OAuth env vars: ${missing.join(', ')}`);
    console.error('Run `npm run flickr:public -- --auth` once to generate your write token.');
    process.exitCode = 1;
    return;
  }

  for (const raw of inputs) {
    const { id, warning } = extractPhotoId(raw);
    if (!id) {
      console.warn(`SKIP: ${warning}`);
      continue;
    }

    try {
      const result = await updatePhotoVisibility(id, visibilityMode, creds, newTitle, tags);
      const state =
        visibilityMode === 'keep' ? 'UPDATED' : visibilityMode === 'public' ? 'PUBLIC' : 'PRIVATE';
      const titleSuffix = result.title ? `  "${result.title}"` : '';
      const tagSuffix = result.tags ? `  [${result.tags}]` : '';
      console.log(
        `${state}  ${result.photoId}${result.imageUrl ? `  ${result.imageUrl}` : ''}${titleSuffix}${tagSuffix}`
      );
    } catch (err) {
      console.error(`FAIL  ${id}: ${err.message}`);
      process.exitCode = 1;
    }
  }
}

runIfMain(import.meta.url, run);
