import { describe, it, expect } from 'vitest';
import {
  auditBlogEntry,
  auditRecipeEntry,
  findKosherSaltIssues,
  findPunctuationIssues,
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
});
