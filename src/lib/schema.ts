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
  resolvedImage?: string;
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

const STEP_LABEL_RE = /^([A-Za-z][A-Za-z0-9 '&/-]{1,40}):\s+/;
const STEP_SENTENCE_BREAK_RE = /(?<!\d)[.!?;](?:\s+|$)/;
const TRAILING_PUNCT_RE = /[,:(\-–—\s]+$/;
const TRAILING_CONNECTOR_RE =
  /\s+(?:a|an|the|to|of|in|on|at|for|with|and|or|then|into|over|from|by|as|so)$/i;
const MAX_STEP_NAME_LENGTH = 60;

/** Derive a concise Schema.org HowToStep name from an instruction line. */
export function deriveRecipeStepName(text: string, stepNumber: number): string {
  const trimmed = text.trim();
  if (!trimmed) return `Step ${stepNumber}`;

  const labelMatch = trimmed.match(STEP_LABEL_RE);
  if (labelMatch) return labelMatch[1].trim();

  const firstClause = trimmed.split(STEP_SENTENCE_BREAK_RE)[0]?.trim() || trimmed;
  if (firstClause.length <= MAX_STEP_NAME_LENGTH) return firstClause;

  const slice = firstClause.slice(0, MAX_STEP_NAME_LENGTH);
  const lastSpace = slice.lastIndexOf(' ');
  let shortened = (lastSpace >= 20 ? slice.slice(0, lastSpace) : slice)
    .replace(/\s*\([^)]*$/, '')
    .replace(TRAILING_PUNCT_RE, '')
    .trim();

  while (TRAILING_CONNECTOR_RE.test(shortened)) {
    shortened = shortened.replace(TRAILING_CONNECTOR_RE, '').replace(TRAILING_PUNCT_RE, '').trim();
  }

  return shortened || `Step ${stepNumber}`;
}

function buildHowToStep(text: string, stepNumber: number, recipeUrl: string) {
  return {
    '@type': 'HowToStep',
    name: deriveRecipeStepName(text, stepNumber),
    text,
    url: `${recipeUrl}#step-${stepNumber}`,
  };
}

/** Build Schema.org Recipe JSON-LD for a recipe page. */
export function buildRecipeJsonLd({ slug, site, ogImage, resolvedImage, data }: RecipeJsonLdInput) {
  const baseSite = site ?? new URL('https://eddiewelker.com/');
  const recipeUrl = new URL(`/recipes/${slug}/`, baseSite).href;
  const instructionGroups = groupRecipeSections(data.recipeInstructions);
  const hasInstructionSections = instructionGroups.some((g) => g.header !== null);
  const nutritionEntries = Object.entries(data.nutrition ?? {}).filter(
    ([, value]) => typeof value === 'string' && value.trim().length > 0
  );
  let stepNumber = 0;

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
    image: resolvedImage
      ? new URL(resolvedImage, baseSite).href
      : data.coverPhoto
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
          itemListElement: g.items.map((text) => buildHowToStep(text, ++stepNumber, recipeUrl)),
        }))
      : data.recipeInstructions.map((text) => buildHowToStep(text, ++stepNumber, recipeUrl)),
  };
}
