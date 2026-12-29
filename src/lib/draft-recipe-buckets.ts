type DraftRecipeBucketId = 'bread' | 'ethnic' | 'instant-pot' | 'cranberry' | 'other';

interface DraftRecipeBucketMeta {
  id: DraftRecipeBucketId;
  label: string;
}

interface DraftRecipeClassifierInput {
  title: string;
  recipeCategory?: string;
  recipeCuisine?: string;
  keywords?: string[];
}

interface DraftRecipeBucketGroup<T> {
  id: DraftRecipeBucketId;
  label: string;
  recipes: T[];
}

export const DRAFT_RECIPE_BUCKETS: readonly DraftRecipeBucketMeta[] = [
  { id: 'bread', label: 'Bread' },
  { id: 'ethnic', label: 'Ethnic' },
  { id: 'instant-pot', label: 'Instant Pot' },
  { id: 'cranberry', label: 'Cranberry' },
  { id: 'other', label: 'Other' },
];

const BREAD_RE = /\b(bread|boule|sourdough|focaccia|brioche|baguette|challah|loaf)\b/;
const INSTANT_POT_RE = /\b(instant pot|pressure cooker)\b/;
const CRANBERRY_RE = /\bcranberr(y|ies)\b/;

interface NormalizedRecipeMeta {
  category: string;
  cuisine: string;
  searchable: string[];
}

function normalizeRecipeMeta(data: DraftRecipeClassifierInput): NormalizedRecipeMeta {
  const title = data.title.trim().toLowerCase();
  const category = (data.recipeCategory ?? '').trim().toLowerCase();
  const cuisine = (data.recipeCuisine ?? '').trim().toLowerCase();
  const keywords = (data.keywords ?? []).map((kw) => kw.trim().toLowerCase()).filter(Boolean);
  return { category, cuisine, searchable: [title, ...keywords] };
}

function matchesAny(values: readonly string[], pattern: RegExp): boolean {
  return values.some((value) => pattern.test(value));
}

function isEthnicCuisine(cuisine: string): boolean {
  return Boolean(cuisine) && cuisine !== 'american' && !cuisine.endsWith('-american');
}

const BUCKET_RULES: ReadonlyArray<{
  id: DraftRecipeBucketId;
  matches: (meta: NormalizedRecipeMeta) => boolean;
}> = [
  {
    id: 'bread',
    matches: (meta) => meta.category === 'bread' || matchesAny(meta.searchable, BREAD_RE),
  },
  {
    id: 'instant-pot',
    matches: (meta) => matchesAny(meta.searchable, INSTANT_POT_RE),
  },
  {
    id: 'cranberry',
    matches: (meta) => matchesAny(meta.searchable, CRANBERRY_RE),
  },
  {
    id: 'ethnic',
    matches: (meta) => isEthnicCuisine(meta.cuisine),
  },
];

const BUCKET_LABEL_BY_ID = new Map<DraftRecipeBucketId, string>(
  DRAFT_RECIPE_BUCKETS.map((bucket) => [bucket.id, bucket.label])
);

export function classifyDraftRecipe(data: DraftRecipeClassifierInput): DraftRecipeBucketId {
  const meta = normalizeRecipeMeta(data);
  const matched = BUCKET_RULES.find((rule) => rule.matches(meta));
  return matched ? matched.id : 'other';
}

export function groupDraftRecipes<T extends { data: DraftRecipeClassifierInput }>(
  recipes: readonly T[]
): DraftRecipeBucketGroup<T>[] {
  const grouped = new Map<DraftRecipeBucketId, T[]>(
    DRAFT_RECIPE_BUCKETS.map((bucket) => [bucket.id, []])
  );

  for (const recipe of recipes) {
    const bucketId = classifyDraftRecipe(recipe.data);
    grouped.get(bucketId)!.push(recipe);
  }

  return DRAFT_RECIPE_BUCKETS.map((bucket) => ({
    id: bucket.id,
    label: bucket.label,
    recipes: grouped.get(bucket.id)!,
  })).filter((bucket) => bucket.recipes.length > 0);
}

export function buildDraftRecipeSearchText(data: DraftRecipeClassifierInput): string {
  const bucketId = classifyDraftRecipe(data);
  const bucketLabel = BUCKET_LABEL_BY_ID.get(bucketId) ?? bucketId;
  return [
    data.title,
    data.recipeCategory ?? '',
    data.recipeCuisine ?? '',
    ...(data.keywords ?? []),
    bucketLabel,
  ]
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean)
    .join(' ');
}

export function matchesDraftRecipeQuery(searchText: string, query: string): boolean {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = searchText.toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}
