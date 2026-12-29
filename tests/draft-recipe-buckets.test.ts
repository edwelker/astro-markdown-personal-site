import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { describe, expect, it } from 'vitest';
import {
  buildDraftRecipeSearchText,
  classifyDraftRecipe,
  DRAFT_RECIPE_BUCKETS,
  groupDraftRecipes,
  matchesDraftRecipeQuery,
} from '../src/lib/draft-recipe-buckets';

describe('draft-recipe-buckets', () => {
  it('classifies each bucket type and respects priority order', () => {
    // Guards against: mis-bucketing recipes that span bread/instant-pot/cranberry/ethnic signals.
    expect(
      classifyDraftRecipe({
        title: 'Cultured 70% Spelt-Rye Irish Soda Bread',
        recipeCategory: 'Bread',
        recipeCuisine: 'Irish',
        keywords: ['soda bread', 'spelt'],
      })
    ).toBe('bread');

    expect(
      classifyDraftRecipe({
        title: 'Oat, Cracked Rye & Flax Porridge Boule',
        recipeCategory: 'Baked Goods',
        recipeCuisine: 'American',
      })
    ).toBe('bread');

    expect(
      classifyDraftRecipe({
        title: 'Instant Pot Salsa Verde Shredded Chicken Chili',
        recipeCategory: 'Soup',
        recipeCuisine: 'Mexican',
        keywords: ['instant pot', 'chicken thighs'],
      })
    ).toBe('instant-pot');

    expect(
      classifyDraftRecipe({
        title: 'Weeknight Pulled Pork',
        recipeCategory: 'Main Dish',
        keywords: ['pressure cooker', 'pork'],
      })
    ).toBe('instant-pot');

    expect(
      classifyDraftRecipe({
        title: 'High-Shear Cranberry-Citrus-Ginger Shrub',
        recipeCategory: 'Beverage',
        recipeCuisine: 'American',
        keywords: ['shrub', 'cranberries'],
      })
    ).toBe('cranberry');

    expect(
      classifyDraftRecipe({
        title: 'Bukharan Beef Plov',
        recipeCategory: 'Main Dish',
        recipeCuisine: 'Uzbek',
        keywords: ['plov', 'uzbek plov'],
      })
    ).toBe('ethnic');

    expect(
      classifyDraftRecipe({
        title: 'Rustic Polish Kapusta z Grochem',
        recipeCategory: 'Side Dish',
        recipeCuisine: 'Polish',
      })
    ).toBe('ethnic');

    expect(
      classifyDraftRecipe({
        title: 'The East Hampton Clam Chowder',
        recipeCategory: 'Soup',
        recipeCuisine: 'American',
      })
    ).toBe('other');

    expect(
      classifyDraftRecipe({
        title: 'Weeknight Pizza',
        recipeCategory: 'Main Dish',
        recipeCuisine: 'Italian-American',
      })
    ).toBe('other');
  });

  it('groups recipes in canonical bucket order, preserves intra-bucket order, and drops empty buckets', () => {
    const recipes = [
      { id: 'plov', data: { title: 'Bukharan Beef Plov', recipeCuisine: 'Uzbek' } },
      { id: 'boule-new', data: { title: 'Country Boule', recipeCategory: 'Bread' } },
      { id: 'boule-old', data: { title: 'Porridge Boule', recipeCategory: 'Bread' } },
      { id: 'shrub', data: { title: 'Cranberry Shrub', keywords: ['cranberries'] } },
    ];

    const grouped = groupDraftRecipes(recipes);
    expect(grouped.map((g) => g.id)).toEqual(['bread', 'ethnic', 'cranberry']);
    expect(grouped[0].recipes.map((r) => r.id)).toEqual(['boule-new', 'boule-old']);
    expect(DRAFT_RECIPE_BUCKETS.map((b) => b.id)).toEqual([
      'bread',
      'ethnic',
      'instant-pot',
      'cranberry',
      'other',
    ]);
  });

  it('builds searchable text from title, category, cuisine, keywords, and bucket and matches multi-word queries', () => {
    const text = buildDraftRecipeSearchText({
      title: 'Rustic Polish Kapusta z Grochem',
      recipeCategory: 'Side Dish',
      recipeCuisine: 'Polish',
      keywords: ['Wigilia', 'sauerkraut', 'yellow split peas'],
    });

    expect(matchesDraftRecipeQuery(text, '')).toBe(true);
    expect(matchesDraftRecipeQuery(text, '   ')).toBe(true);
    expect(matchesDraftRecipeQuery(text, 'polish split pea')).toBe(true);
    expect(matchesDraftRecipeQuery(text, 'wigilia ethnic')).toBe(true);
    expect(matchesDraftRecipeQuery(text, 'polish instant pot')).toBe(false);
  });

  it('places current repository draft recipes into the expected buckets', () => {
    const recipesDir = path.resolve(process.cwd(), 'src/content/recipes');
    const draftEntries = fs
      .readdirSync(recipesDir)
      .filter((f) => f.endsWith('.md'))
      .map((file) => {
        const parsed = matter(fs.readFileSync(path.join(recipesDir, file), 'utf8'));
        return {
          file,
          data: {
            title: String(parsed.data.title ?? ''),
            recipeCategory: parsed.data.recipeCategory as string | undefined,
            recipeCuisine: parsed.data.recipeCuisine as string | undefined,
            keywords: parsed.data.keywords as string[] | undefined,
            draft: Boolean(parsed.data.draft),
          },
        };
      })
      .filter((entry) => entry.data.draft);

    const byFile = new Map(draftEntries.map((e) => [e.file, classifyDraftRecipe(e.data)]));

    expect(byFile.get('country-fresh-milled-boule.md')).toBe('bread');
    expect(byFile.get('cultured-spelt-rye-soda-bread.md')).toBe('bread');
    expect(byFile.get('bukharan-beef-plov.md')).toBe('ethnic');
    expect(byFile.get('kapusta-z-grochem.md')).toBe('ethnic');
    expect(byFile.get('instant-pot-salsa-verde-chicken-chili.md')).toBe('instant-pot');
    expect(byFile.get('instant-pot-split-pea-and-turkey-stew.md')).toBe('instant-pot');
    expect(byFile.get('instant-pot-tuscan-turkey-bean-kale-stew.md')).toBe('instant-pot');
    expect(byFile.get('cranberry-citrus-ginger-shrub.md')).toBe('cranberry');
    expect(byFile.get('raw-cranberry-orange-ginger-relish.md')).toBe('cranberry');
    expect(byFile.get('east-hampton-clam-chowder.md')).toBe('other');
  });
});
