import { z } from 'astro/zod';

const ISO_DURATION_RE = /^P(?=\d|T\d)(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i;

const IsoDurationSchema = z
  .string()
  .regex(ISO_DURATION_RE, 'Expected an ISO 8601 duration such as PT15M, PT1H30M, or P1DT2H');

const RecipeNutritionSchema = z.object({
  calories: z.string().optional(),
  carbohydrateContent: z.string().optional(),
  proteinContent: z.string().optional(),
  fatContent: z.string().optional(),
  sodiumContent: z.string().optional(),
  fiberContent: z.string().optional(),
  sugarContent: z.string().optional(),
  servingSize: z.string().optional(),
});

export const RecipeSchema = z.object({
  title: z.string(),
  slug: z.string().optional(),
  description: z.string(),
  headsUp: z.string().optional(),
  date: z.date(),
  updatedDate: z.coerce.date().optional(),
  coverPhoto: z.string().url().or(z.string().startsWith('/')).optional(),
  prepTime: IsoDurationSchema.optional(),
  cookTime: IsoDurationSchema.optional(),
  totalTime: IsoDurationSchema.optional(),
  recipeYield: z.string().optional(),
  recipeCategory: z.string().optional(),
  recipeCuisine: z.string().optional(),
  keywords: z.array(z.string()).optional(),
  nutrition: RecipeNutritionSchema.optional(),
  recipeIngredient: z.array(z.string()),
  recipeInstructions: z.array(z.string()),
  draft: z.boolean().optional(),
});
