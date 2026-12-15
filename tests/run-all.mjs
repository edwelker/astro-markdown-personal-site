import fs from 'node:fs/promises';
import path from 'node:path';
import { run as runCycling } from '../scripts/cycling-fetch.mjs';
import { run as runMusic } from '../scripts/music-fetch.mjs';
import { run as runPlex } from '../scripts/plex-fetch.mjs';
import { run as runFlickr } from '../scripts/flickr-fetch.mjs';
import { run as runGas } from '../scripts/gas-fetch.mjs';

function parseArgs(argv) {
  let reportPath = null;
  let failOnError = false;

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--report' && argv[i + 1]) {
      reportPath = argv[++i];
    } else if (argv[i] === '--fail-on-error') {
      failOnError = true;
    }
  }

  return { reportPath, failOnError };
}

function formatMarkdownSummary(results, durationSeconds) {
  const rows = [
    '### ETL Run Summary',
    '',
    '| ETL | Status | Source | Details |',
    '| --- | --- | --- | --- |',
  ];

  for (const r of results) {
    const status = r.ok ? 'OK' : `FAIL (${r.error?.kind || 'upstream'})`;
    const detail = r.ok ? (r.changed ? 'cache updated' : 'unchanged') : r.error?.message || '';
    rows.push(`| ${r.name} | ${status} | ${r.source} | ${detail.replace(/\|/g, '\\|')} |`);
  }

  rows.push('', `Finished in ${durationSeconds.toFixed(2)}s.`, '');
  return rows.join('\n');
}

async function runAll() {
  const { reportPath, failOnError } = parseArgs(process.argv.slice(2));
  console.log('🔥 Starting all data fetch scripts...');
  const start = Date.now();

  // Run all fetchers concurrently
  // Each fetcher uses runETL which handles caching/fallback internally
  const results = await Promise.all([runCycling(), runMusic(), runPlex(), runFlickr(), runGas()]);

  const durationSeconds = (Date.now() - start) / 1000;
  const failures = results.filter((r) => !r.ok);

  console.log('\n📊 ETL Summary:');
  for (const r of results) {
    const icon = r.ok ? '✅' : '❌';
    const extra = r.ok
      ? r.changed
        ? 'updated'
        : 'unchanged'
      : `[${r.error?.kind}] ${r.error?.message}`;
    console.log(`  ${icon} ${r.name}: ${r.source} (${extra})`);
  }

  if (reportPath) {
    const report = {
      ranAt: new Date().toISOString(),
      durationSeconds: Number(durationSeconds.toFixed(2)),
      results,
    };
    await fs.mkdir(path.dirname(path.resolve(reportPath)), { recursive: true });
    await fs.writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  }

  if (process.env.GITHUB_STEP_SUMMARY) {
    await fs.appendFile(
      process.env.GITHUB_STEP_SUMMARY,
      formatMarkdownSummary(results, durationSeconds)
    );
  }

  console.log(`\n🎉 All scripts finished in ${durationSeconds.toFixed(2)}s.`);

  if (failOnError && failures.length > 0) {
    console.error(`❌ ${failures.length} ETL(s) failed (--fail-on-error set).`);
    process.exitCode = 1;
  }
}

runAll();
