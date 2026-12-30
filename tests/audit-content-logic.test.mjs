import { describe, it, expect } from 'vitest';
import {
  auditBlogEntry,
  auditRecipeEntry,
  findActiveRefreshWindows,
  findDurationIssues,
  findKosherSaltIssues,
  findNutritionIssues,
  findPunctuationIssues,
  findRelatedCalloutIssues,
  parseIsoDurationMinutes,
  parseLintPyOutput,
  stripMarkdownCode,
} from '../ops/audit-content/audit-content-logic.mjs';

describe('audit-content-logic', () => {
  it('strips fenced code blocks and inline code before prose punctuation checks', () => {
    const md = [
      'Normal text with `—` inline code.',
      '```js',
      'const s = "10–20 ~5";',
      '```',
      'Clean ending.',
    ].join('\n');
    expect(findPunctuationIssues(stripMarkdownCode(md), 'body')).toEqual([]);
  });

  it('flags em dashes, en dashes, HTML dash entities, and ~ before numbers', () => {
    const issues = findPunctuationIssues(
      'Cook 12–18 min—at ~75°F &mdash; done',
      'recipeInstructions[0]'
    );
    expect(issues.map((i) => i.rule)).toEqual(['dash', 'dash', 'dash', 'tilde-approx']);
  });

  it('flags kosher salt without brand or gram weight in ingredients and prose', () => {
    expect(
      findKosherSaltIssues({
        ingredients: ['1-2 tbsp kosher salt'],
        instructions: ['Season well.'],
      })
    ).toHaveLength(1);

    expect(
      findKosherSaltIssues({
        ingredients: ['2 tsp (12g) kosher salt'],
        instructions: ['Sprinkle evenly with the kosher salt.'],
      })
    ).toEqual([]);

    expect(
      findKosherSaltIssues({
        ingredients: ['1.5 tsp Diamond Crystal kosher salt'],
        instructions: ['Add 1 tsp kosher salt at the end.'],
      })
    ).toHaveLength(1);
  });

  it('audits published recipes for required frontmatter, warning on missing coverPhoto, and YAML array punctuation', () => {
    const res = auditRecipeEntry({
      file: 'src/content/recipes/test.md',
      data: {
        title: 'Test',
        description: 'Desc',
        totalTime: 'PT20M',
        recipeYield: '2 servings',
        recipeIngredient: ['1 tbsp kosher salt'],
        recipeInstructions: ['Simmer 10–15 min.'],
        draft: false,
      },
      body: 'Simple body.',
    });

    expect(res.skipped).toBe(false);
    expect(res.warnings).toHaveLength(1);
    expect(res.warnings[0].rule).toBe('missing-cover-photo');
    expect(res.errors.map((e) => e.rule)).toEqual([
      'missing-frontmatter',
      'missing-frontmatter',
      'dash',
      'kosher-salt',
    ]);
  });

  it('audits draft recipes and draft blogs while skipping coverPhoto warnings on drafts and pre-2024 blog lint', () => {
    const draftRecipe = auditRecipeEntry({
      file: 'src/content/recipes/draft.md',
      data: {
        title: 'Draft Recipe',
        description: 'Desc',
        prepTime: 'PT10M',
        cookTime: 'PT15M',
        totalTime: 'PT25M',
        recipeYield: '4 servings',
        recipeIngredient: ['1 tsp kosher salt'],
        recipeInstructions: ['Stir well.'],
        draft: true,
      },
      body: 'Draft notes.',
    });
    expect(draftRecipe.skipped).toBe(false);
    expect(draftRecipe.needsLintPy).toBe(true);
    expect(draftRecipe.warnings).toEqual([]);
    expect(draftRecipe.errors.map((e) => e.rule)).toEqual(['kosher-salt']);

    const draftBlog = auditBlogEntry({
      file: 'src/content/blog/draft.md',
      data: {
        title: 'Draft Post',
        description: 'Draft desc',
        date: '2026-07-02T10:51:30-04:00',
        slug: '2026/07/02/draft',
        draft: true,
      },
      body: 'Bad — dash',
    });
    expect(draftBlog.skipped).toBe(false);
    expect(draftBlog.needsLintPy).toBe(true);
    expect(draftBlog.errors.map((e) => e.rule)).toEqual(['dash']);

    const legacyBlog = auditBlogEntry({
      file: 'src/content/blog/old.md',
      data: { title: 'Old', date: '2011-04-06T00:00:00', slug: '2011/04/06/old' },
      body: 'Legacy — text ~10',
    });
    expect(legacyBlog.needsLintPy).toBe(false);
    expect(legacyBlog.errors).toEqual([]);

    const modernBlog = auditBlogEntry({
      file: 'src/content/blog/new.md',
      data: { title: 'New', date: '2025-01-01T00:00:00', slug: '2025/01/01/new' },
      body: 'Clean body.',
    });
    expect(modernBlog.needsLintPy).toBe(true);
    expect(modernBlog.errors).toHaveLength(1);
    expect(modernBlog.errors[0].rule).toBe('missing-frontmatter');
  });

  it('parses lint.py output grouped by normalized path', () => {
    const parsed = parseLintPyOutput('src/content/blog/post.md:60: [contrastive-reframe] bad\n');
    expect(parsed.get('src/content/blog/post.md')).toEqual([
      { rule: 'lint:contrastive-reframe', message: 'line 60: bad' },
    ]);
  });

  it('parses ISO 8601 durations and flags invalid formats, impossible totals, and missing inactive time', () => {
    expect(parseIsoDurationMinutes('PT15M')).toBe(15);
    expect(parseIsoDurationMinutes('PT1H30M')).toBe(90);
    expect(parseIsoDurationMinutes('P1DT2H')).toBe(1560);
    expect(parseIsoDurationMinutes('20 minutes')).toBeNull();
    expect(parseIsoDurationMinutes('PT')).toBeNull();

    const invalid = findDurationIssues({
      data: { prepTime: '15m', cookTime: 'PT10M', totalTime: 'PT25M' },
    });
    expect(invalid.errors.map((e) => e.rule)).toEqual(['iso-duration']);

    const tooShort = findDurationIssues({
      data: { prepTime: 'PT20M', cookTime: 'PT30M', totalTime: 'PT40M' },
    });
    expect(tooShort.errors.map((e) => e.rule)).toEqual(['duration-math']);

    const missingWait = findDurationIssues({
      data: { prepTime: 'PT20M', cookTime: 'PT30M', totalTime: 'PT50M' },
      instructions: ['Cover and refrigerate for 12 hours overnight.'],
    });
    expect(missingWait.errors).toEqual([]);
    expect(missingWait.warnings.map((w) => w.rule)).toEqual(['inactive-time']);

    const includesWait = findDurationIssues({
      data: { prepTime: 'PT20M', cookTime: 'PT30M', totalTime: 'PT14H' },
      instructions: ['Cover and refrigerate for 12 hours overnight.'],
    });
    expect(includesWait.errors).toEqual([]);
    expect(includesWait.warnings).toEqual([]);
  });

  it('validates nutrition units and fiber-adjusted Atwater calorie consistency', () => {
    const clean = findNutritionIssues({
      calories: '110 calories',
      proteinContent: '4.6 g',
      carbohydrateContent: '22.3 g',
      fiberContent: '2.9 g',
      fatContent: '0.7 g',
      sodiumContent: '245 mg',
    });
    expect(clean.errors).toEqual([]);
    expect(clean.warnings).toEqual([]);

    const badUnits = findNutritionIssues({
      calories: '110',
      sodiumContent: '245 g',
    });
    expect(badUnits.errors.map((e) => e.rule)).toEqual(['nutrition-unit', 'nutrition-unit']);

    const badAtwater = findNutritionIssues({
      calories: '450 calories',
      proteinContent: '5 g',
      carbohydrateContent: '20 g',
      fatContent: '2 g',
    });
    expect(badAtwater.errors).toEqual([]);
    expect(badAtwater.warnings.map((w) => w.rule)).toEqual(['nutrition-math']);
  });

  it('detects active 28-day refresh tracking windows for exact and prefix matches', () => {
    const trackedRefreshes = [
      {
        title: 'Plov Refresh',
        urlPath: '/recipes/instant-pot-plov/',
        updatedDate: '2026-04-10',
      },
      {
        title: 'All Recipes Meta',
        urlPath: '/recipes/',
        match: 'prefix',
        updatedDate: '2026-04-15',
      },
      {
        title: 'Expired Refresh',
        urlPath: '/recipes/old-one/',
        updatedDate: '2026-02-01',
      },
    ];

    const now = new Date('2026-04-20T12:00:00Z');
    const active = findActiveRefreshWindows({
      urlPath: '/recipes/instant-pot-plov',
      trackedRefreshes,
      now,
    });
    expect(active).toHaveLength(2);
    expect(active.map((a) => a.title)).toEqual(['Plov Refresh', 'All Recipes Meta']);

    const expired = findActiveRefreshWindows({
      urlPath: '/recipes/old-one/',
      trackedRefreshes,
      now,
    });
    expect(expired.map((a) => a.title)).toEqual(['All Recipes Meta']);
  });

  it('flags draft Flickr covers, ALL-CAPS headers, backtick measures, culinary buzzwords, and headsUp punctuation', () => {
    const res = auditRecipeEntry({
      file: 'src/content/recipes/draft-check.md',
      data: {
        title: 'Draft Check',
        description: 'Clean desc.',
        headsUp: 'Chill overnight—plan ahead.',
        coverPhoto: 'https://live.staticflickr.com/65535/12345_b.jpg',
        prepTime: 'PT10M',
        cookTime: 'PT10M',
        totalTime: 'PT20M',
        recipeYield: '2 servings',
        recipeIngredient: ['=== DRY MIX ===', '`225g` flour'],
        recipeInstructions: ['=== PREP STEP ===', 'Stir in `10g` salt to form a binder paste.'],
        draft: true,
      },
      body: 'Use `50g` slices as an anchor for breakfast.',
    });

    expect(res.errors.map((e) => e.rule)).toEqual(['dash']);
    expect(res.warnings.map((w) => w.rule)).toEqual([
      'draft-flickr-cover',
      'section-header-caps',
      'backtick-measure',
      'section-header-caps',
      'backtick-measure',
      'culinary-buzzword',
      'backtick-measure',
      'culinary-buzzword',
    ]);
  });

  it('requires recipe-related callouts with multiple links to put each link in its own <li>', () => {
    const singleLink = `
      <aside class="not-prose recipe-related">
        <span>More:</span> <a href="/recipes/a/">Recipe A</a>
      </aside>
    `;
    expect(findRelatedCalloutIssues(singleLink)).toEqual([]);

    const multilineList = `
      <aside class="not-prose recipe-related">
        <span>More:</span>
        <ul>
          <li><a href="/recipes/a/">Recipe A</a></li>
          <li><a href="/recipes/b/">Recipe B</a></li>
        </ul>
      </aside>
    `;
    expect(findRelatedCalloutIssues(multilineList)).toEqual([]);

    const inlineMultiple = `
      <aside class="not-prose recipe-related">
        <span>More:</span> <a href="/recipes/a/">Recipe A</a> or <a href="/recipes/b/">Recipe B</a>
      </aside>
    `;
    expect(findRelatedCalloutIssues(inlineMultiple).map((i) => i.rule)).toEqual([
      'recipe-related-multiline',
    ]);

    const sharedListItem = `
      <aside class="not-prose recipe-related">
        <span>More:</span>
        <ul>
          <li><a href="/recipes/a/">Recipe A</a> or <a href="/recipes/b/">Recipe B</a></li>
        </ul>
      </aside>
    `;
    expect(findRelatedCalloutIssues(sharedListItem).map((i) => i.rule)).toEqual([
      'recipe-related-multiline',
    ]);
  });
});
