import { groupRecipeSections } from './recipe';

export const PERSON_ID = 'https://eddiewelker.com/#person';

export const PERSON_SAME_AS = [
  'https://github.com/edwelker',
  'https://www.linkedin.com/in/edwardwelker/',
  'https://bsky.app/profile/edwelker.bsky.social',
  'https://instagram.com/edwelker',
  'https://www.strava.com/athletes/43444098',
  'https://listenbrainz.org/user/edwelker/',
  'https://www.last.fm/user/edwelker',
  'https://www.flickr.com/photos/ed_welker/',
  'https://open.spotify.com/user/edwelker',
] as const;

/** Shared Person author object for BlogPosting and Recipe JSON-LD. */
export function getAuthorSchema(site?: URL) {
  return {
    '@type': 'Person',
    '@id': PERSON_ID,
    name: 'Eddie Welker',
    url: site?.href ?? 'https://eddiewelker.com/',
    sameAs: [...PERSON_SAME_AS],
  };
}

/**
 * Serialize data as JSON safe to inline inside an HTML <script> tag.
 * Escapes characters that could break out of </script> or invalidate JS parsers.
 */
export function safeJsonForScript(data: unknown): string {
  return (JSON.stringify(data) ?? 'null')
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

interface RecipeJsonLdInput {
  slug: string;
  site?: URL;
  ogImage?: string;
  data: {
    title: string;
    description: string;
    date: Date;
    updatedDate?: Date;
    coverPhoto?: string;
    prepTime?: string;
    cookTime?: string;
    totalTime?: string;
    recipeYield?: string;
    recipeCategory?: string;
    recipeCuisine?: string;
    keywords?: string[];
    nutrition?: Record<string, string | undefined>;
    recipeIngredient: string[];
    recipeInstructions: string[];
  };
}

/** Build Schema.org Recipe JSON-LD for a recipe page. */
export function buildRecipeJsonLd({ slug, site, ogImage, data }: RecipeJsonLdInput) {
  const baseSite = site ?? new URL('https://eddiewelker.com/');
  const recipeUrl = new URL(`/recipes/${slug}/`, baseSite).href;
  const instructionGroups = groupRecipeSections(data.recipeInstructions);
  const hasInstructionSections = instructionGroups.some((g) => g.header !== null);
  const nutritionEntries = Object.entries(data.nutrition ?? {}).filter(
    ([, value]) => typeof value === 'string' && value.trim().length > 0
  );

  return {
    '@context': 'https://schema.org/',
    '@type': 'Recipe',
    name: data.title,
    url: recipeUrl,
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': recipeUrl,
    },
    author: getAuthorSchema(site),
    datePublished: data.date.toISOString().split('T')[0],
    dateModified: (data.updatedDate ?? data.date).toISOString().split('T')[0],
    description: data.description,
    image: data.coverPhoto
      ? new URL(data.coverPhoto, baseSite).href
      : new URL(ogImage || '/social-card.png', baseSite).href,
    prepTime: data.prepTime,
    cookTime: data.cookTime,
    totalTime: data.totalTime,
    recipeYield: data.recipeYield,
    recipeCategory: data.recipeCategory,
    recipeCuisine: data.recipeCuisine,
    keywords: data.keywords?.join(', '),
    ...(nutritionEntries.length > 0
      ? {
          nutrition: {
            '@type': 'NutritionInformation',
            ...Object.fromEntries(nutritionEntries),
          },
        }
      : {}),
    recipeIngredient: data.recipeIngredient.filter((line) => !/^===\s*.+?\s*===$/.test(line)),
    recipeInstructions: hasInstructionSections
      ? instructionGroups.map((g) => ({
          '@type': 'HowToSection',
          name: g.header || 'Instructions',
          itemListElement: g.items.map((text) => ({ '@type': 'HowToStep', text })),
        }))
      : data.recipeInstructions.map((text) => ({ '@type': 'HowToStep', text })),
  };
}
