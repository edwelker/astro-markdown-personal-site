import { describe, expect, it } from 'vitest';
import {
  PERSON_ID,
  PERSON_SAME_AS,
  buildRecipeJsonLd,
  deriveRecipeStepName,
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

  it('deriveRecipeStepName extracts colon labels, short sentences, word-bounded summaries, and step fallbacks', () => {
    expect(deriveRecipeStepName('Prep the bowl: Compose all ingredients.', 1)).toBe(
      'Prep the bowl'
    );
    expect(deriveRecipeStepName('Cut pork into large pieces.', 1)).toBe(
      'Cut pork into large pieces'
    );
    expect(deriveRecipeStepName('Cook on high pressure for 1.5 hours.', 6)).toBe(
      'Cook on high pressure for 1.5 hours'
    );
    expect(
      deriveRecipeStepName(
        'Shell the seeds from 3-4 green cardamom pods and grind them finely in a spice grinder',
        1
      )
    ).toBe('Shell the seeds from 3-4 green cardamom pods and grind them');
    expect(
      deriveRecipeStepName(
        'Bring 240 mL (1 cup) water and 225g granulated sugar to a rolling boil over medium heat.',
        2
      )
    ).toBe('Bring 240 mL (1 cup) water and 225g granulated sugar');
    expect(
      deriveRecipeStepName(
        'Add the navel orange wedges, Fresno chili (leave seeds in for extra kick), and zest.',
        5
      )
    ).toBe('Add the navel orange wedges, Fresno chili');
    expect(deriveRecipeStepName('   ', 3)).toBe('Step 3');
  });

  it('buildRecipeJsonLd emits mainEntityOfPage, nutrition, step name/url, and omits aggregateRating/video/step image', () => {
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
        recipeInstructions: ['Simmer gently.', 'Rest: Tent with foil and slice.'],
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
    expect(ldJson).not.toHaveProperty('video');
    expect(ldJson.recipeIngredient).toEqual(['3 lbs flat-cut corned beef brisket']);
    expect(ldJson.recipeInstructions).toEqual([
      {
        '@type': 'HowToStep',
        name: 'Simmer gently',
        text: 'Simmer gently.',
        url: 'https://eddiewelker.com/recipes/st-patricks-day-corned-beef-and-cabbage/#step-1',
      },
      {
        '@type': 'HowToStep',
        name: 'Rest',
        text: 'Rest: Tent with foil and slice.',
        url: 'https://eddiewelker.com/recipes/st-patricks-day-corned-beef-and-cabbage/#step-2',
      },
    ]);
  });

  it('buildRecipeJsonLd numbers sectioned HowToStep urls sequentially across sections and omits empty nutrition', () => {
    const ldJson = buildRecipeJsonLd({
      slug: 'two-sauces',
      data: {
        title: 'Two Sauces',
        description: 'Desc',
        date: new Date('2026-11-20T12:00:00Z'),
        updatedDate: new Date('2026-11-25T12:00:00Z'),
        recipeIngredient: ['1 lb cranberries'],
        recipeInstructions: [
          '=== Sauce 1 ===',
          'Boil berries.',
          'Cool completely.',
          '=== Sauce 2 ===',
          'Pulse relish.',
        ],
      },
    });

    expect(ldJson.image).toBe('https://eddiewelker.com/social-card.png');
    expect(ldJson.dateModified).toBe('2026-11-25');
    expect(ldJson).not.toHaveProperty('nutrition');
    expect(ldJson.recipeInstructions).toEqual([
      {
        '@type': 'HowToSection',
        name: 'Sauce 1',
        itemListElement: [
          {
            '@type': 'HowToStep',
            name: 'Boil berries',
            text: 'Boil berries.',
            url: 'https://eddiewelker.com/recipes/two-sauces/#step-1',
          },
          {
            '@type': 'HowToStep',
            name: 'Cool completely',
            text: 'Cool completely.',
            url: 'https://eddiewelker.com/recipes/two-sauces/#step-2',
          },
        ],
      },
      {
        '@type': 'HowToSection',
        name: 'Sauce 2',
        itemListElement: [
          {
            '@type': 'HowToStep',
            name: 'Pulse relish',
            text: 'Pulse relish.',
            url: 'https://eddiewelker.com/recipes/two-sauces/#step-3',
          },
        ],
      },
    ]);
  });

  it('buildRecipeJsonLd prefers first-party resolvedImage over raw external coverPhoto', () => {
    const ldJson = buildRecipeJsonLd({
      slug: 'instant_pot_chili',
      site: new URL('https://eddiewelker.com/'),
      resolvedImage: '/_astro/chili.hash.webp',
      data: {
        title: 'Instant Pot Chili',
        description: 'Chili',
        date: new Date('2025-11-10T00:00:00Z'),
        coverPhoto: 'https://live.staticflickr.com/65535/54959162585_e3e7e32263_c.jpg',
        recipeIngredient: ['1 lb turkey'],
        recipeInstructions: ['Cook it.'],
      },
    });

    expect(ldJson.image).toBe('https://eddiewelker.com/_astro/chili.hash.webp');
  });
});
