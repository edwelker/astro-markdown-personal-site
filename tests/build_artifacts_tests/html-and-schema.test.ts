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

  it('passes Adobe Structured Data Validator and cross-page graph checks', async () => {
    const schemaOrg = JSON.parse(fs.readFileSync(SCHEMA_ORG_PATH, 'utf8'));
    const validator = new Validator(schemaOrg);
    const extractor = new WebAutoExtractor({
      addLocation: true,
      embedSource: ['rdfa', 'microdata'],
    });

    const schemaErrors: string[] = [];
    const graphErrors: string[] = [];
    const personDefs = new Map<string, { name?: string; sameAs: string[] }>();

    for (const file of htmlFiles) {
      const rel = path.relative(DIST_CLIENT_DIR, file);
      const html = fs.readFileSync(file, 'utf8');
      const extracted = extractor.parse(html);
      const issues = await validator.validate(extracted);

      for (const issue of issues) {
        if (issue.severity === 'ERROR') {
          schemaErrors.push(
            `${rel}: ${issue.issueMessage} (${issue.fieldNames?.join(', ') || ''})`
          );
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

          for (const field of ['url', 'image']) {
            const val = item[field];
            if (typeof val === 'string' && !resolveBuiltUrl(val)) {
              graphErrors.push(`${rel}: ${type}.${field} points to missing built asset ${val}`);
            }
          }
        }
      }
    }

    expect(personDefs.has(PERSON_ID)).toBe(true);
    expect(schemaErrors, schemaErrors.slice(0, 30).join('\n')).toEqual([]);
    expect(graphErrors, graphErrors.slice(0, 30).join('\n')).toEqual([]);
  }, 60_000);
});

interface BuiltRecipePage {
  slug: string;
  html: string;
  recipe: Record<string, any>;
}

function loadPublishedBuiltRecipes(): BuiltRecipePage[] {
  const recipesDir = path.join(DIST_CLIENT_DIR, 'recipes');
  const extractor = new WebAutoExtractor({ addLocation: false });
  const pages: BuiltRecipePage[] = [];

  for (const entry of fs.readdirSync(recipesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const htmlPath = path.join(recipesDir, entry.name, 'index.html');
    if (!fs.existsSync(htmlPath)) continue;
    const html = fs.readFileSync(htmlPath, 'utf8');
    if (/<meta\s+name="robots"\s+content="noindex/i.test(html)) continue;
    const extracted = extractor.parse(html);
    const recipe = extracted.jsonld?.Recipe?.[0];
    if (recipe) {
      pages.push({ slug: entry.name, html, recipe });
    }
  }

  return pages.sort((a, b) => a.slug.localeCompare(b.slug));
}

describe('Published Recipe JSON-LD ("Improve item appearance" coverage)', () => {
  const publishedRecipes = loadPublishedBuiltRecipes();
  const flatRecipes = publishedRecipes.filter(
    ({ recipe }) =>
      Array.isArray(recipe.recipeInstructions) &&
      recipe.recipeInstructions.every((step: any) => step['@type'] === 'HowToStep')
  );
  const sectionedRecipes = publishedRecipes.filter(
    ({ recipe }) =>
      Array.isArray(recipe.recipeInstructions) &&
      recipe.recipeInstructions.some((step: any) => step['@type'] === 'HowToSection')
  );

  it('finds both flat and sectioned published recipe pages in dist', () => {
    expect(publishedRecipes.length).toBeGreaterThan(0);
    expect(flatRecipes.length).toBeGreaterThan(0);
    expect(sectionedRecipes.length).toBeGreaterThan(0);
  });

  // Guards against: missing nutrition frontmatter or stale .astro/data-store.json dropping nutrition from built HTML.
  it('emits NutritionInformation with calories and recipeYield on every published recipe', () => {
    const failures: string[] = [];

    for (const { slug, recipe } of publishedRecipes) {
      if (recipe.nutrition?.['@type'] !== 'NutritionInformation') {
        failures.push(`${slug}: missing nutrition NutritionInformation`);
      }
      if (typeof recipe.nutrition?.calories !== 'string' || !recipe.nutrition.calories.trim()) {
        failures.push(`${slug}: missing nutrition.calories`);
      }
      if (typeof recipe.recipeYield !== 'string' || !recipe.recipeYield.trim()) {
        failures.push(`${slug}: missing recipeYield (required alongside nutrition.calories)`);
      }
    }

    expect(failures).toEqual([]);
  });

  // Guards against: flat recipeInstructions HowToStep missing name or url, or url hash not matching an HTML anchor.
  it('emits non-empty name and matching HTML #step-N url on every flat recipeInstructions HowToStep', () => {
    const failures: string[] = [];

    for (const { slug, html, recipe } of flatRecipes) {
      const expectedBase = `${SITE_ORIGIN}/recipes/${slug}/`;
      recipe.recipeInstructions.forEach((step: any, idx: number) => {
        const stepNum = idx + 1;
        if (typeof step.name !== 'string' || !step.name.trim()) {
          failures.push(`${slug} step ${stepNum}: missing HowToStep.name`);
        }
        const expectedUrl = `${expectedBase}#step-${stepNum}`;
        if (step.url !== expectedUrl) {
          failures.push(`${slug} step ${stepNum}: expected url ${expectedUrl}, got ${step.url}`);
        }
        if (!html.includes(`id="step-${stepNum}"`)) {
          failures.push(`${slug} step ${stepNum}: built HTML missing anchor id="step-${stepNum}"`);
        }
      });
    }

    expect(failures).toEqual([]);
  });

  // Guards against: sectioned recipeInstructions.itemListElement HowToStep missing name, sequential url, or HTML anchor.
  it('emits non-empty name and sequential matching #step-N url on every sectioned HowToSection.itemListElement step', () => {
    const failures: string[] = [];

    for (const { slug, html, recipe } of sectionedRecipes) {
      const expectedBase = `${SITE_ORIGIN}/recipes/${slug}/`;
      let stepNum = 0;

      for (const section of recipe.recipeInstructions) {
        if (section['@type'] !== 'HowToSection' || !Array.isArray(section.itemListElement)) {
          failures.push(`${slug}: expected HowToSection with itemListElement`);
          continue;
        }
        for (const step of section.itemListElement) {
          stepNum += 1;
          if (typeof step.name !== 'string' || !step.name.trim()) {
            failures.push(`${slug} step ${stepNum}: missing itemListElement HowToStep.name`);
          }
          const expectedUrl = `${expectedBase}#step-${stepNum}`;
          if (step.url !== expectedUrl) {
            failures.push(
              `${slug} step ${stepNum}: expected itemListElement url ${expectedUrl}, got ${step.url}`
            );
          }
          if (!html.includes(`id="step-${stepNum}"`)) {
            failures.push(
              `${slug} step ${stepNum}: built HTML missing anchor id="step-${stepNum}"`
            );
          }
        }
      }
    }

    expect(failures).toEqual([]);
  });

  // Guards against: emitting fabricated self-assigned aggregateRating or keeping dead aggregateRating frontmatter.
  it('intentionally omits aggregateRating from published recipe JSON-LD and recipe frontmatter', () => {
    const jsonLdFailures = publishedRecipes
      .filter(({ recipe }) => 'aggregateRating' in recipe)
      .map(({ slug }) => `${slug}: unexpected aggregateRating in JSON-LD`);

    const contentDir = path.resolve(process.cwd(), 'src/content/recipes');
    const frontmatterFailures = fs
      .readdirSync(contentDir)
      .filter((file) => file.endsWith('.md'))
      .filter(
        (file) =>
          'aggregateRating' in matter(fs.readFileSync(path.join(contentDir, file), 'utf8')).data
      )
      .map((file) => `${file}: dead aggregateRating in frontmatter`);

    expect([...jsonLdFailures, ...frontmatterFailures]).toEqual([]);
  });

  // Guards against: fabricating video or duplicating the cover photo onto HowToStep items without step media.
  it('intentionally omits video and step-level image/video when recipes have no video or per-step photos', () => {
    const failures: string[] = [];

    for (const { slug, recipe } of publishedRecipes) {
      if ('video' in recipe) {
        failures.push(`${slug}: unexpected Recipe.video`);
      }

      const steps = recipe.recipeInstructions.flatMap((entry: any) =>
        entry['@type'] === 'HowToSection' ? (entry.itemListElement ?? []) : [entry]
      );
      steps.forEach((step: any, idx: number) => {
        if ('image' in step) {
          failures.push(`${slug} step ${idx + 1}: unexpected HowToStep.image`);
        }
        if ('video' in step) {
          failures.push(`${slug} step ${idx + 1}: unexpected HowToStep.video`);
        }
      });
    }

    expect(failures).toEqual([]);
  });
});
