#!/usr/bin/env node
/**
 * Audit blog posts and recipes (published and drafts) for frontmatter completeness,
 * kosher salt precision, banned punctuation in YAML/body, and writing-style lint.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import matter from 'gray-matter';
import {
  auditBlogEntry,
  auditRecipeEntry,
  findActiveRefreshWindows,
  parseLintPyOutput,
} from './audit-content-logic.mjs';

function resolveLintPyPath() {
  const home = os.homedir();
  const candidates = [
    path.join(home, '.gemini', 'config', 'skills', 'writing-style', 'lint.py'),
    path.join(home, '.claude', 'skills', 'writing-style', 'lint.py'),
  ];
  return candidates.find((candidate) => {
    try {
      return fs.existsSync(candidate);
    } catch {
      return false;
    }
  });
}

function collectMarkdownFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectMarkdownFiles(full));
    } else if (entry.name.endsWith('.md') || entry.name.endsWith('.mdx')) {
      results.push(full);
    }
  }
  return results.sort();
}

function runLintPy(files) {
  const lintPyPath = resolveLintPyPath();
  if (files.length === 0 || !lintPyPath) {
    return { skipped: true, byFile: new Map() };
  }

  const probe = spawnSync('python3', ['--version'], { encoding: 'utf8' });
  if (probe.error || probe.status !== 0) {
    return { skipped: true, byFile: new Map() };
  }

  const res = spawnSync('python3', [lintPyPath, ...files], { encoding: 'utf8' });
  if (res.error) {
    return { skipped: true, byFile: new Map() };
  }

  if (res.status === 2) {
    console.error(res.stderr || 'lint.py failed with exit code 2');
    return { skipped: false, error: true, byFile: new Map() };
  }

  return { skipped: false, byFile: parseLintPyOutput(res.stdout || '') };
}

function loadTrackedRefreshes() {
  const file = path.join('ops', 'ideas', 'tracked-refreshes.json');
  if (!fs.existsSync(file)) return [];
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
}

function deriveUrlPath(file, data) {
  const normalized = file.replace(/\\/g, '/');
  if (normalized.startsWith('src/content/recipes/')) {
    const base = path.basename(normalized).replace(/\.(md|mdx)$/, '');
    const slug = typeof data?.slug === 'string' && data.slug.trim() ? data.slug.trim() : base;
    return `/recipes/${slug}/`;
  }
  if (normalized.startsWith('src/content/blog/')) {
    const slug = typeof data?.slug === 'string' && data.slug.trim() ? data.slug.trim() : '';
    return slug ? `/blog/${slug.replace(/^\/+|\/+$/g, '')}/` : '';
  }
  return '';
}

function main() {
  const rawArgs = process.argv.slice(2).filter((arg) => arg !== '--');
  const checkWindowsFlag = rawArgs.includes('--check-window');
  const fileArgs = rawArgs
    .filter((arg) => !arg.startsWith('-'))
    .map((arg) => path.relative(process.cwd(), path.resolve(arg)).replace(/\\/g, '/'));

  const isTargeted = fileArgs.length > 0;
  let blogFiles = [];
  let recipeFiles = [];

  if (isTargeted) {
    for (const file of fileArgs) {
      if (!fs.existsSync(file)) {
        console.error(`File not found: ${file}`);
        process.exit(1);
      }
      if (file.startsWith('src/content/recipes/')) {
        recipeFiles.push(file);
      } else if (file.startsWith('src/content/blog/')) {
        blogFiles.push(file);
      } else {
        console.error(
          `Unsupported content path (expected src/content/recipes/ or src/content/blog/): ${file}`
        );
        process.exit(1);
      }
    }
  } else {
    blogFiles = collectMarkdownFiles('src/content/blog');
    recipeFiles = collectMarkdownFiles('src/content/recipes');
  }

  const shouldCheckWindows = isTargeted || checkWindowsFlag;
  const trackedRefreshes = shouldCheckWindows ? loadTrackedRefreshes() : [];

  const resultsByFile = new Map();
  const lintTargets = [];
  let checkedCount = 0;

  for (const file of blogFiles) {
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = matter(raw);
    const result = auditBlogEntry({ file, data: parsed.data, body: parsed.content });
    if (result.skipped) continue;
    if (shouldCheckWindows && parsed.data?.draft !== true) {
      const urlPath = deriveUrlPath(file, parsed.data);
      for (const win of findActiveRefreshWindows({ urlPath, trackedRefreshes })) {
        result.warnings.push({
          rule: 'active-refresh-window',
          message: `${urlPath} is inside an active 28-day tracking window ("${win.title}", ends ${win.endsOn}, ${win.daysRemaining}d left)`,
        });
      }
    }
    checkedCount++;
    resultsByFile.set(file, result);
    if (result.needsLintPy) lintTargets.push(file);
  }

  for (const file of recipeFiles) {
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = matter(raw);
    const result = auditRecipeEntry({ file, data: parsed.data, body: parsed.content });
    if (result.skipped) continue;
    if (shouldCheckWindows && parsed.data?.draft !== true) {
      const urlPath = deriveUrlPath(file, parsed.data);
      for (const win of findActiveRefreshWindows({ urlPath, trackedRefreshes })) {
        result.warnings.push({
          rule: 'active-refresh-window',
          message: `${urlPath} is inside an active 28-day tracking window ("${win.title}", ends ${win.endsOn}, ${win.daysRemaining}d left)`,
        });
      }
    }
    checkedCount++;
    resultsByFile.set(file, result);
    if (result.needsLintPy) lintTargets.push(file);
  }

  const lintResult = runLintPy(lintTargets);
  if (lintResult.skipped) {
    console.log('ℹ️  Skipping writing-style lint.py (python3 or lint.py unavailable).');
  } else {
    for (const [filePath, findings] of lintResult.byFile.entries()) {
      const entry = resultsByFile.get(filePath);
      if (entry) {
        entry.errors.push(...findings);
      }
    }
  }

  let totalErrors = 0;
  let totalWarnings = 0;

  for (const [file, result] of [...resultsByFile.entries()].sort((a, b) =>
    a[0].localeCompare(b[0])
  )) {
    if (result.errors.length === 0 && result.warnings.length === 0) continue;
    console.log(`\n${file}`);
    for (const err of result.errors) {
      totalErrors++;
      console.log(`  ERROR [${err.rule}] ${err.message}`);
    }
    for (const warn of result.warnings) {
      totalWarnings++;
      console.log(`  WARN  [${warn.rule}] ${warn.message}`);
    }
  }

  console.log(
    `\nContent audit complete: ${checkedCount} files checked (published + drafts), ${totalErrors} error(s), ${totalWarnings} warning(s).`
  );

  if (lintResult.error || totalErrors > 0) {
    process.exit(1);
  }
}

main();
