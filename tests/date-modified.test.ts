import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { hasContentChange, isUpdatedDateBumped } from '../src/lib/content-diff';

// Enforce from this baseline forward so legacy migration/bulk-meta commits
// don't retroactively require updatedDate on untouched historical posts.
const BASELINE_ISO = '2026-12-04T12:15:00-05:00';
const BASELINE_MS = Date.parse(BASELINE_ISO);
// Enforce "no updatedDate bump on HTML/CSS-only edits" from this baseline forward.
const NO_SPURIOUS_BUMP_BASELINE_ISO = '2026-12-12T19:00:00-05:00';
const NO_SPURIOUS_BUMP_BASELINE_MS = Date.parse(NO_SPURIOUS_BUMP_BASELINE_ISO);
// Commits intentionally exempted from requiring an updatedDate bump (e.g. minor typo fixes).
const EXEMPT_COMMITS = new Set(['b4be556']);
const CONTENT_DIRS = ['src/content/blog', 'src/content/recipes'];
const DAY_FORMAT = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });

interface CommitEntry {
  hash: string;
  date: Date;
  files: string[];
}

function toDay(date: Date): string {
  return DAY_FORMAT.format(date);
}

function getMarkdownFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...getMarkdownFiles(fullPath));
    } else if (entry.name.endsWith('.md') || entry.name.endsWith('.mdx')) {
      results.push(fullPath);
    }
  }
  return results;
}

function isShallowRepo(): boolean {
  try {
    return (
      execFileSync('git', ['rev-parse', '--is-shallow-repository'], { encoding: 'utf8' }).trim() ===
      'true'
    );
  } catch {
    return true;
  }
}

function gitShow(spec: string): string | null {
  try {
    return execFileSync('git', ['show', spec], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

function getDirtyFiles(): Map<string, string> {
  const output = execFileSync('git', ['status', '--porcelain', '--', ...CONTENT_DIRS], {
    encoding: 'utf8',
  });
  const dirty = new Map<string, string>();
  for (const line of output.split('\n')) {
    if (!line.trim()) continue;
    // Porcelain format: XY <path> (or XY <old> -> <new> for renames)
    const filePart = line.slice(3).split(' -> ').pop()?.trim();
    if (filePart) dirty.set(path.resolve(filePart), filePart);
  }
  return dirty;
}

function getCommitsSinceBaseline(): CommitEntry[] {
  const output = execFileSync(
    'git',
    [
      'log',
      `--since=${BASELINE_ISO}`,
      '--name-only',
      '--format=COMMIT:%H|%cI',
      '--',
      ...CONTENT_DIRS,
    ],
    { encoding: 'utf8' }
  );

  const commits: CommitEntry[] = [];
  let current: CommitEntry | null = null;

  for (const rawLine of output.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('COMMIT:')) {
      const [hash, iso] = line.slice('COMMIT:'.length).split('|');
      const date = new Date(iso);
      current = date.getTime() > BASELINE_MS ? { hash, date, files: [] } : null;
      if (current) commits.push(current);
      continue;
    }
    if (current && (line.endsWith('.md') || line.endsWith('.mdx'))) {
      current.files.push(line);
    }
  }
  return commits;
}

function effectiveDayOf(raw: string): string {
  const { data } = matter(raw);
  return toDay(new Date(String(data.updatedDate ?? data.date)));
}

function findPriorContentMod(
  relPath: string,
  commits: CommitEntry[],
  startIndex: number
): Date | undefined {
  for (let i = startIndex; i < commits.length; i++) {
    const commit = commits[i];
    if (!commit.files.includes(relPath)) continue;
    const afterRaw = gitShow(`${commit.hash}:${relPath}`);
    const beforeRaw = gitShow(`${commit.hash}^:${relPath}`);
    if (afterRaw === null || beforeRaw === null) continue;
    if (hasContentChange(beforeRaw, afterRaw)) {
      return commit.date;
    }
  }
  return undefined;
}

function isValidBackfill(
  beforeRaw: string,
  afterRaw: string,
  priorContentMod: Date | undefined
): boolean {
  if (!priorContentMod) return false;
  const lastModDay = toDay(priorContentMod);
  return effectiveDayOf(beforeRaw) < lastModDay && effectiveDayOf(afterRaw) <= lastModDay;
}

describe('Content Date Modified Integrity', () => {
  it('ensures published posts and recipes have updatedDate >= last content modification date', () => {
    if (isShallowRepo()) {
      return;
    }

    const dirtyFiles = getDirtyFiles();
    const publishedAbsPaths = new Set<string>();
    const publishedFiles: Array<{
      relPath: string;
      absPath: string;
      data: Record<string, unknown>;
    }> = [];

    for (const dir of CONTENT_DIRS) {
      for (const relPath of getMarkdownFiles(dir)) {
        const { data } = matter(fs.readFileSync(relPath, 'utf8'));
        if (data.draft === true) continue;
        const absPath = path.resolve(relPath);
        publishedAbsPaths.add(absPath);
        publishedFiles.push({ relPath, absPath, data });
      }
    }

    const latestContentModByFile = new Map<string, Date>();

    for (const commit of getCommitsSinceBaseline()) {
      if (EXEMPT_COMMITS.has(commit.hash.slice(0, 7))) continue;
      for (const relPath of commit.files) {
        const absPath = path.resolve(relPath);
        if (!publishedAbsPaths.has(absPath) || latestContentModByFile.has(absPath)) continue;

        const afterRaw = gitShow(`${commit.hash}:${relPath}`);
        const beforeRaw = gitShow(`${commit.hash}^:${relPath}`);
        if (afterRaw === null) continue;
        // Brand-new file creation uses `date`; only subsequent content edits require bumping `updatedDate`.
        if (beforeRaw === null) continue;

        if (hasContentChange(beforeRaw, afterRaw)) {
          latestContentModByFile.set(absPath, commit.date);
        }
      }
    }

    const stale: string[] = [];

    for (const { relPath, absPath, data } of publishedFiles) {
      let lastMod = latestContentModByFile.get(absPath);

      if (dirtyFiles.has(absPath)) {
        const headRaw = gitShow(`HEAD:${relPath}`);
        const workingRaw = fs.readFileSync(relPath, 'utf8');
        if (headRaw !== null && hasContentChange(headRaw, workingRaw)) {
          lastMod = fs.statSync(absPath).mtime;
        }
      }

      if (!lastMod || lastMod.getTime() <= BASELINE_MS) continue;

      const effective = new Date(String(data.updatedDate ?? data.date));
      const effectiveDay = toDay(effective);
      const lastModDay = toDay(lastMod);

      if (effectiveDay < lastModDay) {
        stale.push(`${relPath} (frontmatter: ${effectiveDay}, content modified: ${lastModDay})`);
      }
    }

    expect(
      stale,
      `Published content modified without bumping updatedDate:\n- ${stale.join('\n- ')}`
    ).toEqual([]);
  });

  it('prevents bumping updatedDate on HTML/CSS-only edits of published posts and recipes', () => {
    if (isShallowRepo()) {
      return;
    }

    const spurious: string[] = [];
    const commits = getCommitsSinceBaseline();

    for (let i = 0; i < commits.length; i++) {
      const commit = commits[i];
      if (commit.date.getTime() <= NO_SPURIOUS_BUMP_BASELINE_MS) continue;
      for (const relPath of commit.files) {
        const afterRaw = gitShow(`${commit.hash}:${relPath}`);
        const beforeRaw = gitShow(`${commit.hash}^:${relPath}`);
        if (afterRaw === null || beforeRaw === null) continue;
        if (matter(afterRaw).data.draft === true) continue;

        if (!hasContentChange(beforeRaw, afterRaw) && isUpdatedDateBumped(beforeRaw, afterRaw)) {
          const priorMod = findPriorContentMod(relPath, commits, i + 1);
          if (!isValidBackfill(beforeRaw, afterRaw, priorMod)) {
            spurious.push(`${relPath} in commit ${commit.hash.slice(0, 7)}`);
          }
        }
      }
    }

    for (const [absPath, relPath] of getDirtyFiles()) {
      if (!fs.existsSync(absPath)) continue;
      const headRaw = gitShow(`HEAD:${relPath}`);
      if (headRaw === null) continue;
      const workingRaw = fs.readFileSync(absPath, 'utf8');
      if (matter(workingRaw).data.draft === true) continue;

      if (!hasContentChange(headRaw, workingRaw) && isUpdatedDateBumped(headRaw, workingRaw)) {
        const priorMod = findPriorContentMod(relPath, commits, 0);
        if (!isValidBackfill(headRaw, workingRaw, priorMod)) {
          spurious.push(`${relPath} (uncommitted working-tree edit)`);
        }
      }
    }

    expect(
      spurious,
      `updatedDate was bumped for HTML/CSS-only edits (updatedDate is for content updates only):\n- ${spurious.join('\n- ')}`
    ).toEqual([]);
  });
});
