import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

function collectBundleFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectBundleFiles(fullPath));
    } else if (entry.name.endsWith('.mjs') || entry.name.endsWith('.js')) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

// Pure-JS Node built-ins supported by Cloudflare Workers `nodejs_compat` without filesystem/process access.
const ALLOWED_WORKERS_NODE_BUILTINS = new Set([
  'node:assert',
  'node:async_hooks',
  'node:buffer',
  'node:crypto',
  'node:diagnostics_channel',
  'node:events',
  'node:path',
  'node:path/posix',
  'node:stream',
  'node:string_decoder',
  'node:timers',
  'node:url',
  'node:util',
  'node:zlib',
]);

describe('Cloudflare Worker Bundle', () => {
  it('only uses Cloudflare Workers-compatible node:* built-ins across all server chunks and enables nodejs_compat', () => {
    // Guards against: unsupported Node built-ins (e.g. node:fs, node:child_process) leaking into
    // dist/server/entry.mjs or any code-split chunk, or removing nodejs_compat from wrangler.jsonc
    // while a worker chunk still imports node:* built-ins.
    const serverDir = path.join(process.cwd(), 'dist', 'server');
    const legacyWorkerDir = path.join(process.cwd(), 'dist', '_worker.js');

    let bundleFiles: string[] = [];
    if (fs.existsSync(serverDir) && fs.statSync(serverDir).isDirectory()) {
      bundleFiles = collectBundleFiles(serverDir);
    } else if (fs.existsSync(legacyWorkerDir)) {
      bundleFiles = fs.statSync(legacyWorkerDir).isDirectory()
        ? collectBundleFiles(legacyWorkerDir)
        : [legacyWorkerDir];
    }

    expect(
      bundleFiles.length,
      `Cloudflare worker bundle not found in dist/server/ or dist/_worker.js. Run 'astro build' first.`
    ).toBeGreaterThan(0);

    const nodeImportRegex =
      /from\s+["'](node:[^"']+)["']|import\s*\(\s*["'](node:[^"']+)["']\s*\)/g;
    const foundBuiltins = new Set<string>();
    const disallowed: string[] = [];

    for (const filePath of bundleFiles) {
      const content = fs.readFileSync(filePath, 'utf-8');
      const rel = path.relative(process.cwd(), filePath);
      for (const match of content.matchAll(nodeImportRegex)) {
        const mod = match[1] || match[2];
        foundBuiltins.add(mod);
        if (!ALLOWED_WORKERS_NODE_BUILTINS.has(mod)) {
          disallowed.push(`${rel}: ${mod}`);
        }
      }
    }

    expect(
      disallowed,
      'Found unsupported Node.js built-ins in Cloudflare Worker bundle chunks.'
    ).toEqual([]);

    if (foundBuiltins.size > 0) {
      const wrangler = fs.readFileSync(path.join(process.cwd(), 'wrangler.jsonc'), 'utf-8');
      expect(
        wrangler,
        `Worker chunks import ${[...foundBuiltins].join(', ')} so wrangler.jsonc must enable nodejs_compat`
      ).toMatch(/"compatibility_flags"\s*:\s*\[[^\]]*"nodejs_compat"/);
    }
  });
});
