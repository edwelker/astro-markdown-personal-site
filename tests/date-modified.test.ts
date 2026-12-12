import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';

// Enforce from this baseline forward so legacy migration/bulk-meta commits
// don't retroactively require updatedDate on untouched historical posts.
const BASELINE_ISO = '2026-12-04T12:15:00-05:00';
const BASELINE_MS = Date.parse(BASELINE_ISO);
const CONTENT_DIRS = ['src/content/blog', 'src/content/recipes'];
const DAY_FORMAT = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });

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

function getDirtyFiles(): Set<string> {
  const output = execFileSync('git', ['status', '--porcelain', '--', ...CONTENT_DIRS], {
    encoding: 'utf8',
  });
  const dirty = new Set<string>();
  for (const line of output.split('\n')) {
    if (!line.trim()) continue;
    // Porcelain format: XY <path> (or XY <old> -> <new> for renames)
    const filePart = line.slice(3).split(' -> ').pop()?.trim();
    if (filePart) dirty.add(path.resolve(filePart));
  }
  return dirty;
}

function getCommitDatesSinceBaseline(): Map<string, Date> {
  const output = execFileSync(
    'git',
    ['log', `--since=${BASELINE_ISO}`, '--name-only', '--format=COMMIT:%cI', '--', ...CONTENT_DIRS],
    { encoding: 'utf8' }
  );
  const latestByFile = new Map<string, Date>();
  let currentCommitDate: Date | null = null;

  for (const rawLine of output.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('COMMIT:')) {
      currentCommitDate = new Date(line.slice('COMMIT:'.length));
      continue;
    }
    if (!currentCommitDate || currentCommitDate.getTime() <= BASELINE_MS) continue;
    const absPath = path.resolve(line);
    if (!latestByFile.has(absPath)) {
      latestByFile.set(absPath, currentCommitDate);
    }
  }
  return latestByFile;
}

describe('Content Date Modified Integrity', () => {
  it('ensures published posts and recipes have updatedDate >= last modification date', () => {
    if (isShallowRepo()) {
      return;
    }

    const dirtyFiles = getDirtyFiles();
    const commitDates = getCommitDatesSinceBaseline();
    const stale: string[] = [];

    for (const dir of CONTENT_DIRS) {
      for (const relPath of getMarkdownFiles(dir)) {
        const { data } = matter(fs.readFileSync(relPath, 'utf8'));
        if (data.draft === true) continue;

        const absPath = path.resolve(relPath);
        const lastMod = dirtyFiles.has(absPath)
          ? fs.statSync(absPath).mtime
          : commitDates.get(absPath);

        if (!lastMod || lastMod.getTime() <= BASELINE_MS) continue;

        const effective = new Date(data.updatedDate ?? data.date);
        const effectiveDay = toDay(effective);
        const lastModDay = toDay(lastMod);

        if (effectiveDay < lastModDay) {
          stale.push(`${relPath} (frontmatter: ${effectiveDay}, modified: ${lastModDay})`);
        }
      }
    }

    expect(
      stale,
      `Published content modified without bumping updatedDate:\n- ${stale.join('\n- ')}`
    ).toEqual([]);
  });
});
