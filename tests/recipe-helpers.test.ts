import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import {
  formatIsoDuration,
  scaleIngredientLine,
  groupRecipeSections,
  indexRecipeGroups,
} from '../src/lib/recipe';
import { createHeadingSlugger } from '../src/lib/markdown-plugins.mjs';

describe('formatIsoDuration', () => {
  it('formats hours and minutes cleanly', () => {
    expect(formatIsoDuration('PT1H15M')).toBe('1 hr 15 min');
    expect(formatIsoDuration('PT20M')).toBe('20 min');
    expect(formatIsoDuration('PT90M')).toBe('1 hr 30 min');
    expect(formatIsoDuration('PT1H')).toBe('1 hr');
    expect(formatIsoDuration('PT0M')).toBe('0 min');
    expect(formatIsoDuration('P1DT2H')).toBe('1 day 2 hr');
  });

  it('returns empty string for empty or invalid input', () => {
    expect(formatIsoDuration('')).toBe('');
    expect(formatIsoDuration(undefined)).toBe('');
    expect(formatIsoDuration('not-a-duration')).toBe('');
  });
});

describe('scaleIngredientLine', () => {
  it('leaves section headers and 1x scale unchanged', () => {
    expect(scaleIngredientLine('=== Dry Ingredients ===', 2)).toBe('=== Dry Ingredients ===');
    expect(scaleIngredientLine('225g (1 cup + 2 tbsp) granulated sugar', 1)).toBe(
      '225g (1 cup + 2 tbsp) granulated sugar'
    );
  });

  it('scales mixed numbers, unicode fractions, ranges, and metric weights', () => {
    expect(scaleIngredientLine('1 1/2 teaspoons kosher salt', 2)).toBe('3 teaspoons kosher salt');
    expect(scaleIngredientLine('1 1/2 teaspoons kosher salt', 0.5)).toBe(
      '3/4 teaspoons kosher salt'
    );
    expect(scaleIngredientLine('⅓ teaspoon mushroom powder', 2)).toBe(
      '2/3 teaspoon mushroom powder'
    );
    expect(scaleIngredientLine('⅓ teaspoon mushroom powder', 0.5)).toBe(
      '1/6 teaspoon mushroom powder'
    );
    expect(scaleIngredientLine('3-4 green cardamom pods', 2)).toBe('6-8 green cardamom pods');
    expect(scaleIngredientLine('225g (1 cup + 2 tbsp) granulated sugar', 0.5)).toBe(
      '112.5g (1/2 cup + 1 tbsp) granulated sugar'
    );
    expect(scaleIngredientLine('240 mL (1 cup) water', 2)).toBe('480 mL (2 cup) water');
    expect(scaleIngredientLine('4 to 6 cloves garlic, minced', 0.5)).toBe(
      '2 to 3 cloves garlic, minced'
    );
    expect(scaleIngredientLine('1/2-1 jalapeño, stemmed and halved', 2)).toBe(
      '1-2 jalapeño, stemmed and halved'
    );
  });

  it('preserves prefix labels and protects non-scalable measurements', () => {
    expect(scaleIngredientLine('Dough: 1.5 cups flour (all-purpose)', 2)).toBe(
      'Dough: 3 cups flour (all-purpose)'
    );
    expect(scaleIngredientLine('Thickener: 2-3 tsp cornstarch mixed 1:1 with water', 2)).toBe(
      'Thickener: 4-6 tsp cornstarch mixed 1:1 with water'
    );
    expect(scaleIngredientLine('640g bread flour (or 320g for half size)', 0.5)).toBe(
      '320g bread flour (or 320g for half size)'
    );
    expect(scaleIngredientLine('340g (12-oz bag) fresh cranberries, divided (285g + 55g)', 2)).toBe(
      '680g (12-oz bag) fresh cranberries, divided (570g + 110g)'
    );
    expect(scaleIngredientLine('16-18 standard 6-inch corn tortillas', 0.5)).toBe(
      '8-9 standard 6-inch corn tortillas'
    );
    expect(scaleIngredientLine('1 cup plain 0% Greek yogurt', 2)).toBe(
      '2 cup plain 0% Greek yogurt'
    );
  });

  it('protects container sizes while scaling counts and total equivalents', () => {
    // Guards against: double-scaling container sizes like 2 (15 oz) cans -> 4 (30 oz) cans.
    expect(scaleIngredientLine('2 (15 oz) cans black beans', 2)).toBe('4 (15 oz) cans black beans');
    expect(scaleIngredientLine('1 can (15 oz) black or pinto beans, rinsed', 2)).toBe(
      '2 can (15 oz) black or pinto beans, rinsed'
    );
    expect(scaleIngredientLine('1 bag (12 oz / 340g) fresh cranberries', 2)).toBe(
      '2 bag (12 oz / 340g) fresh cranberries'
    );
    expect(scaleIngredientLine('3 cans (6.5 oz each) chopped sea clams', 2)).toBe(
      '6 cans (6.5 oz each) chopped sea clams'
    );
    expect(scaleIngredientLine('2 cans (4 oz each, 225g total) diced green chiles', 2)).toBe(
      '4 cans (4 oz each, 450g total) diced green chiles'
    );
    expect(scaleIngredientLine('1.5 cups (6 oz) shredded Monterey Jack cheese', 2)).toBe(
      '3 cups (12 oz) shredded Monterey Jack cheese'
    );
  });

  it('scales every real recipe ingredient line cleanly at 0.5x and 2x', () => {
    // Guards against: NaN, undefined, or leaked mask tokens in real site recipes.
    const recipesDir = path.resolve(process.cwd(), 'src/content/recipes');
    const files = fs
      .readdirSync(recipesDir)
      .filter((f) => f.endsWith('.md') || f.endsWith('.mdx'))
      .sort();

    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      const { data } = matter(fs.readFileSync(path.join(recipesDir, file), 'utf-8'));
      const ingredients: string[] = Array.isArray(data.recipeIngredient)
        ? data.recipeIngredient
        : [];
      for (const line of ingredients) {
        for (const factor of [0.5, 2]) {
          const scaled = scaleIngredientLine(line, factor);
          expect(scaled, `${file} (${factor}x): ${line}`).not.toMatch(
            /NaN|undefined|\uE000|\uE001/
          );
          expect(scaled.length, `${file} (${factor}x): ${line}`).toBeGreaterThan(0);
        }
      }
    }
  });
});

describe('groupRecipeSections and indexRecipeGroups', () => {
  /**
   * Guards against: duplicate heading IDs when Ingredients, Instructions, or Markdown notes share section names.
   */
  it('groups === Section === dividers and assigns unique slugs across sections', () => {
    const slugger = createHeadingSlugger();
    slugger.markUsed('ingredients');
    slugger.markUsed('instructions');
    slugger.markUsed('notes');

    const ingredientGroups = groupRecipeSections([
      '=== For the Sauce ===',
      '1 cup stock',
      '=== Notes ===',
      '1 pinch salt',
    ]);
    const instructionGroups = groupRecipeSections([
      '=== For the Sauce ===',
      'Simmer for 10 minutes.',
      'Serve warm.',
    ]);

    const indexedIngredients = indexRecipeGroups(ingredientGroups, slugger);
    const indexedInstructions = indexRecipeGroups(instructionGroups, slugger);

    expect(indexedIngredients).toEqual([
      {
        header: 'For the Sauce',
        slug: 'for-the-sauce',
        items: [{ text: '1 cup stock', index: 0 }],
      },
      {
        header: 'Notes',
        slug: 'notes-1',
        items: [{ text: '1 pinch salt', index: 1 }],
      },
    ]);
    expect(indexedInstructions).toEqual([
      {
        header: 'For the Sauce',
        slug: 'for-the-sauce-1',
        items: [
          { text: 'Simmer for 10 minutes.', index: 0 },
          { text: 'Serve warm.', index: 1 },
        ],
      },
    ]);
  });

  /**
   * Guards against: dropping leading items or assigning slugs when a recipe has no === Section === dividers.
   */
  it('handles ungrouped lines cleanly with null header and null slug', () => {
    const slugger = createHeadingSlugger();
    const groups = groupRecipeSections(['2 eggs', '1 cup flour']);
    const indexed = indexRecipeGroups(groups, slugger);

    expect(indexed).toEqual([
      {
        header: null,
        slug: null,
        items: [
          { text: '2 eggs', index: 0 },
          { text: '1 cup flour', index: 1 },
        ],
      },
    ]);
  });
});
