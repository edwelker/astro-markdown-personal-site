import { z } from 'astro/zod';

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
  date: z.date(),
  updatedDate: z.coerce.date().optional(),
  coverPhoto: z.string().url().or(z.string().startsWith('/')).optional(),
  prepTime: z.string().optional(),
  cookTime: z.string().optional(),
  totalTime: z.string().optional(),
  recipeYield: z.string().optional(),
  recipeCategory: z.string().optional(),
  recipeCuisine: z.string().optional(),
  keywords: z.array(z.string()).optional(),
  nutrition: RecipeNutritionSchema.optional(),
  recipeIngredient: z.array(z.string()),
  recipeInstructions: z.array(z.string()),
  draft: z.boolean().optional(),
});
