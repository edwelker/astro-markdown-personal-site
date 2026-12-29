import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { RecipeSchema } from '../src/schemas/recipe';

function collectMarkdownFiles(dir: string, baseDir: string = dir): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectMarkdownFiles(fullPath, baseDir));
    } else if (entry.name.endsWith('.md') || entry.name.endsWith('.mdx')) {
      results.push(path.relative(baseDir, fullPath));
    }
  }
  return results.sort();
}

const RECIPES_DIR = path.resolve(process.cwd(), 'src/content/recipes');
const recipeFiles = collectMarkdownFiles(RECIPES_DIR);

describe('Recipe Schema', () => {
  it('validates every real recipe file in src/content/recipes/ against RecipeSchema', () => {
    // Guards against: frontmatter drift in real recipe markdown files passing unnoticed in unit tests.
    expect(recipeFiles.length).toBeGreaterThan(0);
    for (const file of recipeFiles) {
      const { data } = matter(fs.readFileSync(path.join(RECIPES_DIR, file), 'utf-8'));
      const result = RecipeSchema.safeParse(data);
      expect(
        result.success,
        `RecipeSchema failed for ${file}: ${!result.success ? JSON.stringify(result.error.flatten().fieldErrors) : ''}`
      ).toBe(true);
    }
  });

  it('validates a correct recipe', () => {
    const validRecipe = {
      title: 'Test Recipe',
      description: 'A tasty test',
      date: new Date(),
      recipeIngredient: ['Ingredient 1', 'Ingredient 2'],
      recipeInstructions: ['Step 1', 'Step 2'],
    };

    const result = RecipeSchema.safeParse(validRecipe);
    expect(result.success).toBe(true);
  });

  it('validates a full recipe with optional fields', () => {
    const fullRecipe = {
      title: 'Full Recipe',
      slug: 'full-recipe',
      description: 'Everything included',
      date: new Date(),
      coverPhoto: 'https://example.com/photo.jpg',
      headsUp: 'Plan ahead for a 12-hour overnight fridge proof.',
      prepTime: 'PT10M',
      cookTime: 'PT20M',
      totalTime: 'PT30M',
      recipeYield: '4 servings',
      recipeCategory: 'Dinner',
      recipeCuisine: 'American',
      keywords: ['tasty', 'food'],
      nutrition: {
        calories: '450 kcal',
        carbohydrateContent: '30 g',
        proteinContent: '25 g',
        fatContent: '20 g',
        sodiumContent: '800 mg',
      },
      recipeIngredient: ['Item'],
      recipeInstructions: ['Do it'],
      draft: false,
    };

    const result = RecipeSchema.safeParse({
      ...fullRecipe,
      aggregateRating: { ratingValue: '5', reviewCount: '1' },
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.nutrition?.calories).toBe('450 kcal');
      expect(result.data).not.toHaveProperty('aggregateRating');
    }
  });

  it('fails on missing required fields', () => {
    const invalidRecipe = {
      title: 'Bad Recipe',
      // missing description, date, ingredients, instructions
    };

    const result = RecipeSchema.safeParse(invalidRecipe);
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = result.error.flatten().fieldErrors;
      expect(errors.description).toBeDefined();
      expect(errors.date).toBeDefined();
      expect(errors.recipeIngredient).toBeDefined();
      expect(errors.recipeInstructions).toBeDefined();
    }
  });

  it('validates coverPhoto format', () => {
    const badUrl = {
      title: 'Test',
      description: 'Desc',
      date: new Date(),
      recipeIngredient: ['a'],
      recipeInstructions: ['b'],
      coverPhoto: 'not-a-url-or-path',
    };

    const result = RecipeSchema.safeParse(badUrl);
    expect(result.success).toBe(false);
  });

  it('allows relative path for coverPhoto', () => {
    const relativePhoto = {
      title: 'Test',
      description: 'Desc',
      date: new Date(),
      recipeIngredient: ['a'],
      recipeInstructions: ['b'],
      coverPhoto: '/images/recipe.jpg',
    };

    const result = RecipeSchema.safeParse(relativePhoto);
    expect(result.success).toBe(true);
  });

  it('rejects non-ISO 8601 duration strings', () => {
    for (const bad of ['10m', '20 minutes', 'PT', 'P']) {
      const result = RecipeSchema.safeParse({
        title: 'Test',
        description: 'Desc',
        date: new Date(),
        prepTime: bad,
        recipeIngredient: ['a'],
        recipeInstructions: ['b'],
      });
      expect(result.success, `Expected "${bad}" to fail ISO 8601 check`).toBe(false);
    }
  });
});
