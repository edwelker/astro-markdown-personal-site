import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { describe, it, expect } from 'vitest';
import { HtmlValidate, FileSystemConfigLoader } from 'html-validate';
import WebAutoExtractor from '@marbec/web-auto-extractor';
import Validator from '@adobe/structured-data-validator';
import { PERSON_ID, PERSON_SAME_AS } from '../../src/lib/schema';

const DIST_CLIENT_DIR = path.resolve(process.cwd(), 'dist/client');
const SCHEMA_ORG_PATH = path.resolve(process.cwd(), 'tests/fixtures/schemaorg-all-https.jsonld');
const SITE_ORIGIN = 'https://eddiewelker.com';

function walkHtmlFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkHtmlFiles(fullPath));
    } else if (entry.name.endsWith('.html')) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function resolveBuiltUrl(rawUrl: string): boolean {
  if (!rawUrl.startsWith(SITE_ORIGIN)) return true;
  const parsed = new URL(rawUrl);
  // Fragment-only entity IDs on root (e.g. https://eddiewelker.com/#person)
  if (parsed.pathname === '/' && parsed.hash) {
    return fs.existsSync(path.join(DIST_CLIENT_DIR, 'index.html'));
  }
  const rel = parsed.pathname.replace(/^\/+/, '');
  if (!rel) return fs.existsSync(path.join(DIST_CLIENT_DIR, 'index.html'));
  const direct = path.join(DIST_CLIENT_DIR, rel);
  const asDirIndex = path.join(DIST_CLIENT_DIR, rel, 'index.html');
  return fs.existsSync(direct) || fs.existsSync(asDirIndex);
}

const NOINDEX_RE = /<meta\s+name="robots"\s+content="noindex/i;

/**
 * Optional Google Rich Results warnings from `@adobe/structured-data-validator`
 * that we intentionally accept on indexable pages. Any warning outside this set
 * fails the build so newly missing recommended fields (nutrition, HowToStep
 * name/url, prep/cook times, keywords, etc.) are caught automatically.
 */
const ALLOWED_SCHEMA_WARNINGS = new Set([
  'Recipe.Recipe.aggregateRating', // No reader rating UI; self-assigned ratings violate Google guidelines
  'Recipe.Recipe.video', // No recipe videos
  'Recipe.HowToStep.image', // No per-step photos
  'Recipe.HowToStep.video', // No per-step videos
  'Recipe.HowToStep.itemListElement', // Steps use `text` instead of nested HowToDirection/HowToTip sub-steps
  'Review.Review.datePublished', // Plex decade archives omit datePublished when rating dates are unavailable
]);

function getSchemaWarningKeys(issue: {
  rootType?: string;
  fieldNames?: string[];
  path?: Array<{ type?: string }>;
}): string[] {
  const rootType = issue.rootType || 'Unknown';
  const targetType = issue.path?.[issue.path.length - 1]?.type || rootType;
  const fields = issue.fieldNames?.length ? issue.fieldNames : ['unknown'];
  return fields.map((field) => `${rootType}.${targetType}.${field}`);
}

describe('Built HTML5 and JSON-LD validation', () => {
  const htmlFiles = walkHtmlFiles(DIST_CLIENT_DIR);

  it('finds built HTML files to validate', () => {
    expect(htmlFiles.length).toBeGreaterThan(0);
  });

  it('passes html-validate HTML5 spec checks across all built pages', async () => {
    const loader = new FileSystemConfigLoader();
    const validator = new HtmlValidate(loader);
    const failures: string[] = [];

    for (const file of htmlFiles) {
      const report = await validator.validateFile(file);
      if (!report.valid) {
        const rel = path.relative(DIST_CLIENT_DIR, file);
        for (const result of report.results) {
          for (const msg of result.messages) {
            if (msg.severity === 2) {
              failures.push(`${rel}:${msg.line}:${msg.column} [${msg.ruleId}] ${msg.message}`);
            }
          }
        }
      }
    }

    expect(failures, failures.slice(0, 30).join('\n')).toEqual([]);
  }, 60_000);

  it('passes Adobe Structured Data Validator (errors + warnings allowlist) and cross-page graph checks', async () => {
    const schemaOrg = JSON.parse(fs.readFileSync(SCHEMA_ORG_PATH, 'utf8'));
    const validator = new Validator(schemaOrg);
    const extractor = new WebAutoExtractor({
      addLocation: true,
      embedSource: ['rdfa', 'microdata'],
    });

    const schemaErrors: string[] = [];
    const schemaWarnings: string[] = [];
    const graphErrors: string[] = [];
    const personDefs = new Map<string, { name?: string; sameAs: string[] }>();

    for (const file of htmlFiles) {
      const rel = path.relative(DIST_CLIENT_DIR, file);
      const html = fs.readFileSync(file, 'utf8');
      const isNoIndex = NOINDEX_RE.test(html);
      const extracted = extractor.parse(html);
      const issues = await validator.validate(extracted);

      for (const issue of issues) {
        if (issue.severity === 'ERROR') {
          schemaErrors.push(
            `${rel}: ${issue.issueMessage} (${issue.fieldNames?.join(', ') || ''})`
          );
        } else if (issue.severity === 'WARNING' && !isNoIndex) {
          const keys = getSchemaWarningKeys(issue);
          const disallowed = keys.filter((key) => !ALLOWED_SCHEMA_WARNINGS.has(key));
          if (disallowed.length > 0) {
            schemaWarnings.push(`${rel}: ${issue.issueMessage} [${disallowed.join(', ')}]`);
          }
        }
      }

      const jsonld = extracted.jsonld ?? {};
      for (const [type, items] of Object.entries(jsonld) as [string, any[]][]) {
        for (const item of items) {
          if (type === 'Person' && item['@id']) {
            const sameAs = Array.isArray(item.sameAs) ? [...item.sameAs].sort() : [];
            const prev = personDefs.get(item['@id']);
            if (prev) {
              if (
                prev.name !== item.name ||
                JSON.stringify(prev.sameAs) !== JSON.stringify(sameAs)
              ) {
                graphErrors.push(`${rel}: conflicting Person definition for ${item['@id']}`);
              }
            } else {
              personDefs.set(item['@id'], { name: item.name, sameAs });
            }
          }

          if (type === 'BlogPosting' || type === 'Recipe') {
            const author = item.author;
            if (!author || author['@id'] !== PERSON_ID) {
              graphErrors.push(`${rel}: ${type}.author missing @id ${PERSON_ID}`);
            }
            const authorSameAs = Array.isArray(author?.sameAs) ? [...author.sameAs].sort() : [];
            if (JSON.stringify(authorSameAs) !== JSON.stringify([...PERSON_SAME_AS].sort())) {
              graphErrors.push(`${rel}: ${type}.author.sameAs does not match PERSON_SAME_AS`);
            }
          }

          if (type === 'Recipe' && Array.isArray(item.recipeInstructions)) {
            const steps = item.recipeInstructions.flatMap((entry: any) =>
              entry['@type'] === 'HowToSection' ? (entry.itemListElement ?? []) : [entry]
            );
            for (const step of steps) {
              if (typeof step?.url !== 'string') continue;
              const hash = new URL(step.url).hash.replace(/^#/, '');
              if (!hash || !html.includes(`id="${hash}"`)) {
                graphErrors.push(`${rel}: HowToStep.url ${step.url} missing matching DOM anchor`);
              }
            }
          }

          for (const field of ['url', 'image']) {
            const val = item[field];
            if (typeof val === 'string' && !resolveBuiltUrl(val)) {
              graphErrors.push(`${rel}: ${type}.${field} points to missing built asset ${val}`);
            }
          }

          if ((type === 'BlogPosting' || type === 'Recipe') && typeof item.image === 'string') {
            if (item.image.startsWith('https://live.staticflickr.com/')) {
              graphErrors.push(
                `${rel}: ${type}.image still points to raw Flickr URL (${item.image}) instead of first-party /_astro/ asset`
              );
            }
            if (item.image.startsWith(`${SITE_ORIGIN}/_astro/`)) {
              const pathname = new URL(item.image).pathname;
              if (!html.includes(`src="${pathname}"`)) {
                graphErrors.push(
                  `${rel}: ${type}.image (${pathname}) does not match any rendered <img src> on the page`
                );
              }
            }
          }
        }
      }
    }

    expect(personDefs.has(PERSON_ID)).toBe(true);
    expect(schemaErrors, schemaErrors.slice(0, 30).join('\n')).toEqual([]);
    expect(schemaWarnings, schemaWarnings.slice(0, 30).join('\n')).toEqual([]);
    expect(graphErrors, graphErrors.slice(0, 30).join('\n')).toEqual([]);
  }, 60_000);

  // Guards against dead aggregateRating YAML sneaking back into recipe markdown frontmatter.
  it('keeps unused aggregateRating out of recipe frontmatter', () => {
    const contentDir = path.resolve(process.cwd(), 'src/content/recipes');
    const failures = fs
      .readdirSync(contentDir)
      .filter((file) => file.endsWith('.md'))
      .filter(
        (file) =>
          'aggregateRating' in matter(fs.readFileSync(path.join(contentDir, file), 'utf8')).data
      )
      .map((file) => `${file}: dead aggregateRating in frontmatter`);

    expect(failures).toEqual([]);
  });
});
