import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const SCRIPTS_DIR = path.join(process.cwd(), 'scripts');
const CACHE_DIR = path.join(process.cwd(), 'src', 'data', 'cache');

const ETL_SCRIPTS = fs
  .readdirSync(SCRIPTS_DIR)
  .filter((name) => name.endsWith('-fetch.mjs'))
  .sort();

describe('ETL Script Structure', () => {
  it('discovers ETL fetch scripts dynamically from scripts/', () => {
    expect(ETL_SCRIPTS.length).toBeGreaterThanOrEqual(5);
  });

  ETL_SCRIPTS.forEach((scriptName) => {
    it(`should follow the ETL pattern and have a matching cache file: ${scriptName}`, () => {
      // Guards against: new *-fetch.mjs scripts missing run()/runETL/runIfMain or lacking a git cache fallback.
      const content = fs.readFileSync(path.join(SCRIPTS_DIR, scriptName), 'utf-8');

      expect(content).toMatch(/export async function run\(\)/);
      expect(content).toMatch(/import \{.*runETL.*\} from/);
      expect(content).toMatch(/(?:return\s+|await\s+)runETL\(\{/);
      expect(
        /runIfMain\(import\.meta\.url,\s*run\)/.test(content),
        `${scriptName} should self-execute via runIfMain(import.meta.url, run)`
      ).toBe(true);

      const outFileMatch =
        content.match(/outFile\s*:\s*['"]src\/data\/([^'"]+\.json)['"]/) ||
        content.match(/const\s+outFile\s*=\s*['"]src\/data\/([^'"]+\.json)['"]/);
      expect(
        outFileMatch,
        `${scriptName} should declare an outFile under src/data/`
      ).not.toBeNull();
      const cachePath = path.join(CACHE_DIR, outFileMatch[1]);
      expect(fs.existsSync(cachePath), `Missing cache fallback file: ${cachePath}`).toBe(true);
    });
  });
});
