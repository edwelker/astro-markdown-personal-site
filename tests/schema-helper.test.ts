import { describe, expect, it } from 'vitest';
import {
  PERSON_ID,
  PERSON_SAME_AS,
  buildRecipeJsonLd,
  getAuthorSchema,
  safeJsonForScript,
} from '../src/lib/schema';

describe('schema helpers', () => {
  it('getAuthorSchema returns canonical author metadata with default and custom site URLs', () => {
    const defaultAuthor = getAuthorSchema();
    expect(defaultAuthor).toEqual({
      '@type': 'Person',
      '@id': PERSON_ID,
      name: 'Eddie Welker',
      url: 'https://eddiewelker.com/',
      sameAs: [...PERSON_SAME_AS],
    });

    const customAuthor = getAuthorSchema(new URL('https://preview.eddiewelker.com/'));
    expect(customAuthor.url).toBe('https://preview.eddiewelker.com/');
    expect(customAuthor.sameAs).not.toBe(PERSON_SAME_AS);
  });

  it('safeJsonForScript escapes script-breaking characters and preserves JSON round-trip', () => {
    const payload = {
      title: 'Soup & Bread </script><script>alert(1)</script>',
      notes: 'Line\u2028sep\u2029para > all',
    };

    const serialized = safeJsonForScript(payload);

    expect(serialized).not.toContain('</script>');
    expect(serialized).not.toContain('<');
    expect(serialized).not.toContain('>');
    expect(serialized).not.toContain('&');
    expect(serialized).not.toContain('\u2028');
    expect(serialized).not.toContain('\u2029');
    expect(JSON.parse(serialized)).toEqual(payload);
    expect(safeJsonForScript(undefined)).toBe('null');
  });

  it('buildRecipeJsonLd emits mainEntityOfPage, nutrition, and strips section headers without aggregateRating', () => {
    const ldJson = buildRecipeJsonLd({
      slug: 'st-patricks-day-corned-beef-and-cabbage',
      site: new URL('https://eddiewelker.com/'),
      data: {
        title: "St. Patrick's Day Corned Beef and Cabbage",
        description: 'Gentle 200F simmer method.',
        date: new Date('2026-03-24T00:24:00-04:00'),
        coverPhoto: 'https://live.staticflickr.com/65535/55153683662_9cd91a373c_b.jpg',
        prepTime: 'PT15M',
        cookTime: 'PT3H15M',
        totalTime: 'PT3H30M',
        recipeYield: '6 servings',
        recipeCategory: 'Dinner',
        recipeCuisine: 'Irish-American',
        keywords: ['corned beef', 'cabbage'],
        nutrition: {
          calories: '650 kcal',
          proteinContent: '45 g',
        },
        recipeIngredient: ['=== Beef ===', '3 lbs flat-cut corned beef brisket'],
        recipeInstructions: ['Simmer gently.', 'Rest and slice.'],
      },
    });

    expect(ldJson.url).toBe(
      'https://eddiewelker.com/recipes/st-patricks-day-corned-beef-and-cabbage/'
    );
    expect(ldJson.mainEntityOfPage).toEqual({
      '@type': 'WebPage',
      '@id': 'https://eddiewelker.com/recipes/st-patricks-day-corned-beef-and-cabbage/',
    });
    expect(ldJson.nutrition).toEqual({
      '@type': 'NutritionInformation',
      calories: '650 kcal',
      proteinContent: '45 g',
    });
    expect(ldJson).not.toHaveProperty('aggregateRating');
    expect(ldJson.recipeIngredient).toEqual(['3 lbs flat-cut corned beef brisket']);
    expect(ldJson.recipeInstructions).toEqual([
      { '@type': 'HowToStep', text: 'Simmer gently.' },
      { '@type': 'HowToStep', text: 'Rest and slice.' },
    ]);
  });

  it('buildRecipeJsonLd handles sectioned instructions, fallback image, and omits empty nutrition', () => {
    const ldJson = buildRecipeJsonLd({
      slug: 'two-sauces',
      data: {
        title: 'Two Sauces',
        description: 'Desc',
        date: new Date('2026-11-20T12:00:00Z'),
        updatedDate: new Date('2026-11-25T12:00:00Z'),
        recipeIngredient: ['1 lb cranberries'],
        recipeInstructions: ['=== Sauce 1 ===', 'Boil berries.'],
      },
    });

    expect(ldJson.image).toBe('https://eddiewelker.com/social-card.png');
    expect(ldJson.dateModified).toBe('2026-11-25');
    expect(ldJson).not.toHaveProperty('nutrition');
    expect(ldJson.recipeInstructions).toEqual([
      {
        '@type': 'HowToSection',
        name: 'Sauce 1',
        itemListElement: [{ '@type': 'HowToStep', text: 'Boil berries.' }],
      },
    ]);
  });
});
