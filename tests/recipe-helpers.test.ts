import { describe, expect, it } from 'vitest';
import { formatIsoDuration, scaleIngredientLine } from '../src/lib/recipe';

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
      '225g (1 cup + 2 tbsp) granulated sugar',
    );
  });

  it('scales mixed numbers, unicode fractions, ranges, and metric weights', () => {
    expect(scaleIngredientLine('1 1/2 teaspoons kosher salt', 2)).toBe('3 teaspoons kosher salt');
    expect(scaleIngredientLine('1 1/2 teaspoons kosher salt', 0.5)).toBe('3/4 teaspoons kosher salt');
    expect(scaleIngredientLine('⅓ teaspoon mushroom powder', 2)).toBe('2/3 teaspoon mushroom powder');
    expect(scaleIngredientLine('⅓ teaspoon mushroom powder', 0.5)).toBe('1/6 teaspoon mushroom powder');
    expect(scaleIngredientLine('3-4 green cardamom pods', 2)).toBe('6-8 green cardamom pods');
    expect(scaleIngredientLine('225g (1 cup + 2 tbsp) granulated sugar', 0.5)).toBe(
      '112.5g (1/2 cup + 1 tbsp) granulated sugar',
    );
    expect(scaleIngredientLine('240 mL (1 cup) water', 2)).toBe('480 mL (2 cup) water');
    expect(scaleIngredientLine('4 to 6 cloves garlic, minced', 0.5)).toBe('2 to 3 cloves garlic, minced');
    expect(scaleIngredientLine('1/2-1 jalapeño, stemmed and halved', 2)).toBe(
      '1-2 jalapeño, stemmed and halved',
    );
  });

  it('preserves prefix labels and protects non-scalable measurements', () => {
    expect(scaleIngredientLine('Dough: 1.5 cups flour (all-purpose)', 2)).toBe(
      'Dough: 3 cups flour (all-purpose)',
    );
    expect(scaleIngredientLine('Thickener: 2-3 tsp cornstarch mixed 1:1 with water', 2)).toBe(
      'Thickener: 4-6 tsp cornstarch mixed 1:1 with water',
    );
    expect(scaleIngredientLine('640g bread flour (or 320g for half size)', 0.5)).toBe(
      '320g bread flour (or 320g for half size)',
    );
    expect(
      scaleIngredientLine('340g (12-oz bag) fresh cranberries, divided (285g + 55g)', 2),
    ).toBe('680g (12-oz bag) fresh cranberries, divided (570g + 110g)');
    expect(scaleIngredientLine('16-18 standard 6-inch corn tortillas', 0.5)).toBe(
      '8-9 standard 6-inch corn tortillas',
    );
    expect(scaleIngredientLine('1 cup plain 0% Greek yogurt', 2)).toBe(
      '2 cup plain 0% Greek yogurt',
    );
  });
});
