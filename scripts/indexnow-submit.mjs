#!/usr/bin/env node
/**
 * Submit changed canonical URLs from dist/client/sitemap-0.xml to IndexNow.
 *
 * Usage:
 *   node scripts/indexnow-submit.mjs --from <sha> --to <sha>
 *   node scripts/indexnow-submit.mjs --all
 *   node scripts/indexnow-submit.mjs --dry-run
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  loadIndexNowKey,
  parseSitemapUrls,
  resolveChangedUrls,
  submitIndexNow,
} from './indexnow-logic.mjs';

const SITE_URL = 'https://eddiewelker.com';
const ZERO_SHA = '0000000000000000000000000000000000000000';

export function parseArgs(argv) {
  const args = {
    all: false,
    dryRun: false,
    strict: false,
    from: '',
    to: 'HEAD',
    sitemap: path.resolve('dist/client/sitemap-0.xml'),
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--all') args.all = true;
    else if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--strict') args.strict = true;
    else if (arg === '--from' && argv[i + 1]) args.from = argv[++i];
    else if (arg === '--to' && argv[i + 1]) args.to = argv[++i];
    else if (arg === '--sitemap' && argv[i + 1]) args.sitemap = path.resolve(argv[++i]);
  }
  return args;
}

export function getGitChangedFiles(fromSha, toSha = 'HEAD', execFileSyncImpl = execFileSync) {
  const base = fromSha && fromSha !== ZERO_SHA ? fromSha : `${toSha}~1`;
  const output = execFileSyncImpl('git', ['diff', '--name-only', base, toSha], {
    encoding: 'utf-8',
  });
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

export async function run(argv = process.argv.slice(2), deps = {}) {
  const {
    getChangedFiles = getGitChangedFiles,
    submit = submitIndexNow,
    publicDir,
    logger = console,
  } = deps;
  const args = parseArgs(argv);

  if (!fs.existsSync(args.sitemap)) {
    throw new Error(`Sitemap not found at ${args.sitemap}. Run astro build first.`);
  }

  const key = loadIndexNowKey(publicDir);
  const sitemapXml = fs.readFileSync(args.sitemap, 'utf-8');
  const sitemapUrls = parseSitemapUrls(sitemapXml);

  let urlsToSubmit = [];
  if (args.all) {
    urlsToSubmit = sitemapUrls;
    logger.log(`[indexnow] Mode: --all (${urlsToSubmit.length} canonical sitemap URLs)`);
  } else {
    const changedFiles = getChangedFiles(args.from, args.to);
    urlsToSubmit = resolveChangedUrls(changedFiles, sitemapUrls);
    logger.log(
      `[indexnow] Changed files: ${changedFiles.length}, matched canonical URLs: ${urlsToSubmit.length}`
    );
  }

  if (urlsToSubmit.length === 0) {
    logger.log('[indexnow] No indexable site pages changed. Skipping submission.');
    return { ok: true, skipped: true, submittedCount: 0, batches: [] };
  }

  for (const url of urlsToSubmit) {
    logger.log(`[indexnow]   -> ${url}`);
  }

  if (args.dryRun) {
    logger.log(`[indexnow] Dry run complete (${urlsToSubmit.length} URLs planned, nothing sent).`);
    return { ok: true, skipped: true, submittedCount: 0, batches: [] };
  }

  const result = await submit({
    siteUrl: SITE_URL,
    key,
    urls: urlsToSubmit,
  });

  if (result.ok) {
    const statuses = result.batches.map((b) => `batch ${b.batch}: HTTP ${b.status}`).join(', ');
    logger.log(`[indexnow] Submitted ${result.submittedCount} URL(s) successfully (${statuses}).`);
  } else {
    const details = result.batches
      .map((b) => `batch ${b.batch}: HTTP ${b.status}${b.error ? ` (${b.error})` : ''}`)
      .join(', ');
    logger.warn(`[indexnow] Submission failed (${details}).`);
    if (args.strict) {
      process.exitCode = 1;
    }
  }

  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  run().catch((err) => {
    console.error(`[indexnow] Error: ${err.message}`);
    process.exitCode = 1;
  });
}
