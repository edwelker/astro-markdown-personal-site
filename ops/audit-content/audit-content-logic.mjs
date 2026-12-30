/**
 * Pure, deterministic helpers for auditing blog posts and recipes (published and drafts).
 */

const DASH_RULES = [
  { rule: 'dash', label: 'em dash', pattern: /\u2014/ },
  { rule: 'dash', label: 'en dash', pattern: /\u2013/ },
  {
    rule: 'dash',
    label: 'HTML dash entity',
    pattern: /&(?:mdash|ndash|#8212|#8211|#x2014|#x2013);/i,
  },
];

const TILDE_APPROX_RE = /(?<!~)~(?=[$€£]?\d)/;
const KOSHER_SALT_RE = /\bkosher\s+salt\b/i;
const SALT_QUALIFIER_RE = /\b(?:diamond\s+crystal|morton)\b|\d+\s*g\b/i;
const SALT_AMOUNT_RE =
  /(?:\d+(?:\.\d+|\/\d+)?)\s*(?:tsp|teaspoons?|tbsp|tablespoons?|cups?|oz|ounces?|lbs?|pounds?)\b/i;
const ISO_DURATION_RE = /^P(?=\d|T\d)(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i;
const PASSIVE_WAIT_RE =
  /\b(?:overnight|cold\s+(?:proof|ferment|retard)|refrigerate\s+for\s+\d+|chill\s+for\s+\d+|soak\s+for\s+\d+|rise\s+for\s+\d+)\b/i;
const CULINARY_BUZZWORD_RE = /\b(?:anchor|binder|mortar)\b/i;
const BACKTICK_MEASURE_RE = /`\d[^`]{0,20}`/;
const SECTION_MARKER_RE = /^===\s*(.+?)\s*===$/;
const RELATED_ASIDE_RE =
  /<aside\b[^>]*class="[^"]*\brecipe-related\b[^"]*"[^>]*>([\s\S]*?)<\/aside>/gi;
const LIST_ITEM_RE = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
const ANCHOR_TAG_RE = /<a\b[^>]*>/gi;

const NUTRITION_UNIT_RULES = {
  calories: /^\d+(?:\.\d+)?\s*(?:calories|kcal)$/i,
  carbohydrateContent: /^\d+(?:\.\d+)?\s*g$/i,
  proteinContent: /^\d+(?:\.\d+)?\s*g$/i,
  fatContent: /^\d+(?:\.\d+)?\s*g$/i,
  fiberContent: /^\d+(?:\.\d+)?\s*g$/i,
  sugarContent: /^\d+(?:\.\d+)?\s*g$/i,
  sodiumContent: /^\d+(?:\.\d+)?\s*mg$/i,
};

/**
 * Parse an ISO 8601 duration string into total minutes, or return null if invalid.
 * @param {string | undefined} iso
 * @returns {number | null}
 */
export function parseIsoDurationMinutes(iso) {
  if (typeof iso !== 'string') return null;
  const match = iso.trim().match(ISO_DURATION_RE);
  if (!match) return null;
  const days = Number(match[1] || 0);
  const hours = Number(match[2] || 0);
  const mins = Number(match[3] || 0);
  const secs = Number(match[4] || 0);
  return days * 1440 + hours * 60 + mins + secs / 60;
}

/**
 * Validate recipe ISO 8601 durations and prep + cook vs totalTime consistency.
 * @param {{ data?: Record<string, any>, instructions?: string[] }} input
 * @returns {{ errors: Array<{ rule: string, message: string }>, warnings: Array<{ rule: string, message: string }> }}
 */
export function findDurationIssues({ data = {}, instructions = [] }) {
  const errors = [];
  const warnings = [];
  const parsed = {};

  for (const field of ['prepTime', 'cookTime', 'totalTime']) {
    const val = data?.[field];
    if (typeof val !== 'string' || !val.trim()) continue;
    const mins = parseIsoDurationMinutes(val);
    if (mins === null) {
      errors.push({
        rule: 'iso-duration',
        message: `frontmatter.${field} "${val}" is not a valid ISO 8601 duration (e.g. PT15M, PT1H30M)`,
      });
    } else {
      parsed[field] = mins;
    }
  }

  if (
    parsed.prepTime !== undefined &&
    parsed.cookTime !== undefined &&
    parsed.totalTime !== undefined
  ) {
    const activeTotal = parsed.prepTime + parsed.cookTime;
    if (parsed.totalTime < activeTotal) {
      errors.push({
        rule: 'duration-math',
        message: `totalTime (${parsed.totalTime} min) is less than prepTime + cookTime (${activeTotal} min)`,
      });
    } else if (parsed.totalTime === activeTotal) {
      const joined = instructions.filter((s) => typeof s === 'string').join(' ');
      if (PASSIVE_WAIT_RE.test(joined)) {
        warnings.push({
          rule: 'inactive-time',
          message:
            'Instructions mention an overnight/chill/soak/rise wait, but totalTime equals prepTime + cookTime',
        });
      }
    }
  }

  return { errors, warnings };
}

/**
 * Validate Schema.org nutrition unit suffixes and Atwater calorie consistency.
 * @param {Record<string, any> | undefined} nutrition
 * @returns {{ errors: Array<{ rule: string, message: string }>, warnings: Array<{ rule: string, message: string }> }}
 */
export function findNutritionIssues(nutrition) {
  const errors = [];
  const warnings = [];
  if (!nutrition || typeof nutrition !== 'object') return { errors, warnings };

  const nums = {};
  for (const [field, pattern] of Object.entries(NUTRITION_UNIT_RULES)) {
    const raw = nutrition[field];
    if (typeof raw !== 'string' || !raw.trim()) continue;
    const trimmed = raw.trim();
    if (!pattern.test(trimmed)) {
      errors.push({
        rule: 'nutrition-unit',
        message: `nutrition.${field} "${raw}" has unexpected unit format`,
      });
      continue;
    }
    const numMatch = trimmed.match(/^\d+(?:\.\d+)?/);
    if (numMatch) nums[field] = Number(numMatch[0]);
  }

  if (
    nums.calories !== undefined &&
    nums.calories > 0 &&
    nums.carbohydrateContent !== undefined &&
    nums.proteinContent !== undefined &&
    nums.fatContent !== undefined
  ) {
    const fiber = Math.min(nums.fiberContent ?? 0, nums.carbohydrateContent);
    const lowAtwater =
      4 * (nums.carbohydrateContent - fiber) + 4 * nums.proteinContent + 9 * nums.fatContent;
    const highAtwater =
      4 * nums.carbohydrateContent + 4 * nums.proteinContent + 9 * nums.fatContent;
    const minOk = lowAtwater * 0.78;
    const maxOk = highAtwater * 1.22;
    if (nums.calories < minOk || nums.calories > maxOk) {
      warnings.push({
        rule: 'nutrition-math',
        message: `nutrition.calories (${nums.calories}) is far from Atwater estimate (${Math.round(lowAtwater)}-${Math.round(highAtwater)} kcal)`,
      });
    }
  }

  return { errors, warnings };
}

/**
 * Find any active 28-day SEO refresh tracking windows matching a given URL path.
 * @param {{ urlPath: string, trackedRefreshes?: Array<Record<string, any>>, now?: Date, windowDays?: number }} input
 * @returns {Array<{ title: string, urlPath: string, updatedDate: string, endsOn: string, daysRemaining: number }>}
 */
export function findActiveRefreshWindows({
  urlPath,
  trackedRefreshes = [],
  now = new Date(),
  windowDays = 28,
}) {
  if (!urlPath || !Array.isArray(trackedRefreshes)) return [];
  const normalized = urlPath.endsWith('/') ? urlPath : `${urlPath}/`;
  const nowMs = now.getTime();
  const windowMs = windowDays * 24 * 60 * 60 * 1000;
  const active = [];

  for (const entry of trackedRefreshes) {
    if (!entry?.urlPath || !entry?.updatedDate) continue;
    const entryPath = entry.urlPath.endsWith('/') ? entry.urlPath : `${entry.urlPath}/`;
    const matches =
      entry.match === 'prefix' ? normalized.startsWith(entryPath) : normalized === entryPath;
    if (!matches) continue;

    const updatedMs = Date.parse(`${entry.updatedDate}T00:00:00Z`);
    if (Number.isNaN(updatedMs)) continue;
    const endMs = updatedMs + windowMs;
    if (nowMs >= updatedMs && nowMs < endMs) {
      const daysRemaining = Math.ceil((endMs - nowMs) / (24 * 60 * 60 * 1000));
      active.push({
        title: entry.title || entryPath,
        urlPath: entryPath,
        updatedDate: entry.updatedDate,
        endsOn: new Date(endMs).toISOString().slice(0, 10),
        daysRemaining,
      });
    }
  }

  return active;
}

/**
 * Strip fenced code blocks and inline code spans from Markdown text before prose checks.
 * @param {string} text
 * @returns {string}
 */
export function stripMarkdownCode(text) {
  const lines = text.split(/\r?\n/);
  const out = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (const line of lines) {
    if (inFence) {
      const trimmed = line.trim();
      if (trimmed.length >= fenceLen && [...trimmed].every((c) => c === fenceChar)) {
        inFence = false;
      }
      out.push('');
      continue;
    }
    const openMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (openMatch) {
      inFence = true;
      fenceChar = openMatch[1][0];
      fenceLen = openMatch[1].length;
      out.push('');
      continue;
    }
    out.push(line.replace(/`+[^`]*`+/g, 'CODE'));
  }

  return out.join('\n');
}

/**
 * Check text for banned dashes, HTML dash entities, and `~` before numbers.
 * @param {string} text
 * @param {string} location
 * @returns {Array<{ rule: string, message: string }>}
 */
export function findPunctuationIssues(text, location) {
  if (!text || typeof text !== 'string') return [];
  const issues = [];
  for (const { rule, label, pattern } of DASH_RULES) {
    if (pattern.test(text)) {
      issues.push({
        rule,
        message: `${location}: found ${label}; replace with comma, colon, parentheses, or plain hyphen`,
      });
    }
  }
  if (TILDE_APPROX_RE.test(text)) {
    issues.push({
      rule: 'tilde-approx',
      message: `${location}: found '~' before number; write 'about', 'roughly', or a plain range`,
    });
  }
  return issues;
}

/**
 * Check a recipe's ingredients, instructions, and body for unqualified kosher salt mentions.
 * @param {{ ingredients?: string[], instructions?: string[], body?: string }} input
 * @returns {Array<{ rule: string, message: string }>}
 */
export function findKosherSaltIssues({ ingredients = [], instructions = [], body = '' }) {
  const issues = [];
  let hasQualifiedIngredient = false;

  for (const item of ingredients) {
    if (typeof item !== 'string' || !KOSHER_SALT_RE.test(item)) continue;
    if (SALT_QUALIFIER_RE.test(item)) {
      hasQualifiedIngredient = true;
    } else {
      issues.push({
        rule: 'kosher-salt',
        message: `recipeIngredient "${item}" mentions kosher salt without brand (Diamond Crystal or Morton) or gram weight`,
      });
    }
  }

  const checkProseLines = (lines, label) => {
    for (const line of lines) {
      if (typeof line !== 'string' || !KOSHER_SALT_RE.test(line)) continue;
      if (SALT_QUALIFIER_RE.test(line)) continue;
      if (SALT_AMOUNT_RE.test(line) || !hasQualifiedIngredient) {
        issues.push({
          rule: 'kosher-salt',
          message: `${label} mentions kosher salt without brand (Diamond Crystal or Morton) or gram weight`,
        });
      }
    }
  };

  checkProseLines(instructions, 'recipeInstructions');
  checkProseLines(stripMarkdownCode(body).split(/\r?\n/), 'body');

  return issues;
}

/**
 * Check `.recipe-related` callouts with 2+ links so each link sits on its own `<li>` line.
 * @param {string} body
 * @returns {Array<{ rule: string, message: string }>}
 */
export function findRelatedCalloutIssues(body) {
  if (!body || typeof body !== 'string') return [];
  const issues = [];

  for (const match of body.matchAll(RELATED_ASIDE_RE)) {
    const inner = match[1];
    const links = inner.match(ANCHOR_TAG_RE) ?? [];
    if (links.length < 2) continue;

    const listItems = [...inner.matchAll(LIST_ITEM_RE)].map((m) => m[1]);
    const outsideListItems = inner.replace(LIST_ITEM_RE, '');
    const hasBareLink = ANCHOR_TAG_RE.test(outsideListItems);
    ANCHOR_TAG_RE.lastIndex = 0;
    const hasMultiLinkItem = listItems.some((item) => (item.match(ANCHOR_TAG_RE) ?? []).length > 1);

    if (hasBareLink || hasMultiLinkItem) {
      issues.push({
        rule: 'recipe-related-multiline',
        message:
          'body: recipe-related callout with multiple links must place each link in its own <li> inside a <ul>',
      });
    }
  }

  return issues;
}

/**
 * Audit a single parsed recipe entry.
 * @param {{ file: string, data: Record<string, any>, body?: string }} entry
 */
export function auditRecipeEntry({ file, data, body = '' }) {
  const isDraft = data?.draft === true;
  const errors = [];
  const warnings = [];

  for (const field of ['prepTime', 'cookTime', 'totalTime', 'recipeYield', 'description']) {
    const val = data?.[field];
    if (typeof val !== 'string' || !val.trim()) {
      errors.push({
        rule: 'missing-frontmatter',
        message: `Missing required recipe field: ${field}`,
      });
    }
  }

  if (!isDraft && (typeof data?.coverPhoto !== 'string' || !data.coverPhoto.trim())) {
    warnings.push({ rule: 'missing-cover-photo', message: 'Missing coverPhoto' });
  }

  if (
    isDraft &&
    typeof data?.coverPhoto === 'string' &&
    data.coverPhoto.includes('live.staticflickr.com')
  ) {
    warnings.push({
      rule: 'draft-flickr-cover',
      message:
        'Draft recipe has an uncommented live.staticflickr.com coverPhoto; private Flickr photos fail Astro builds with 410',
    });
  }

  for (const field of ['title', 'description', 'headsUp', 'recipeYield']) {
    if (typeof data?.[field] === 'string') {
      errors.push(...findPunctuationIssues(data[field], `frontmatter.${field}`));
    }
  }

  const ingredients = Array.isArray(data?.recipeIngredient) ? data.recipeIngredient : [];
  const instructions = Array.isArray(data?.recipeInstructions) ? data.recipeInstructions : [];

  const durationResult = findDurationIssues({ data, instructions });
  errors.push(...durationResult.errors);
  warnings.push(...durationResult.warnings);

  const nutritionResult = findNutritionIssues(data?.nutrition);
  errors.push(...nutritionResult.errors);
  warnings.push(...nutritionResult.warnings);

  ingredients.forEach((item, idx) => {
    if (typeof item === 'string') {
      errors.push(...findPunctuationIssues(item, `recipeIngredient[${idx}]`));
      const secMatch = item.match(SECTION_MARKER_RE);
      if (secMatch) {
        const header = secMatch[1];
        if (header === header.toUpperCase() && /[A-Z]{3}/.test(header)) {
          warnings.push({
            rule: 'section-header-caps',
            message: `recipeIngredient[${idx}] uses ALL-CAPS section header "${header}"; prefer Title Case`,
          });
        }
      }
      if (BACKTICK_MEASURE_RE.test(item)) {
        warnings.push({
          rule: 'backtick-measure',
          message: `recipeIngredient[${idx}] wraps a measurement in backticks; use plain text`,
        });
      }
    }
  });

  instructions.forEach((step, idx) => {
    if (typeof step === 'string') {
      errors.push(...findPunctuationIssues(step, `recipeInstructions[${idx}]`));
      const secMatch = step.match(SECTION_MARKER_RE);
      if (secMatch) {
        const header = secMatch[1];
        if (header === header.toUpperCase() && /[A-Z]{3}/.test(header)) {
          warnings.push({
            rule: 'section-header-caps',
            message: `recipeInstructions[${idx}] uses ALL-CAPS section header "${header}"; prefer Title Case`,
          });
        }
      }
      if (BACKTICK_MEASURE_RE.test(step)) {
        warnings.push({
          rule: 'backtick-measure',
          message: `recipeInstructions[${idx}] wraps a measurement in backticks; use plain text`,
        });
      }
      if (CULINARY_BUZZWORD_RE.test(step)) {
        warnings.push({
          rule: 'culinary-buzzword',
          message: `recipeInstructions[${idx}] uses banned culinary buzzword (anchor/binder/mortar); use plain cooking language`,
        });
      }
    }
  });

  const cleanBody = stripMarkdownCode(body);
  errors.push(...findPunctuationIssues(cleanBody, 'body'));
  errors.push(...findKosherSaltIssues({ ingredients, instructions, body }));
  errors.push(...findRelatedCalloutIssues(cleanBody));
  if (BACKTICK_MEASURE_RE.test(body)) {
    warnings.push({
      rule: 'backtick-measure',
      message: 'body wraps a measurement in backticks; use plain text',
    });
  }
  if (CULINARY_BUZZWORD_RE.test(cleanBody)) {
    warnings.push({
      rule: 'culinary-buzzword',
      message:
        'body uses banned culinary buzzword (anchor/binder/mortar); use plain cooking language',
    });
  }

  return { file, skipped: false, needsLintPy: true, errors, warnings };
}

/**
 * Audit a single parsed blog post entry.
 * Legacy posts (before 2024) only get basic frontmatter checks to avoid noisy false positives.
 * @param {{ file: string, data: Record<string, any>, body?: string, modernYear?: number }} entry
 */
export function auditBlogEntry({ file, data, body = '', modernYear = 2024 }) {
  const errors = [];
  const warnings = [];

  for (const field of ['title', 'slug']) {
    const val = data?.[field];
    if (typeof val !== 'string' || !val.trim()) {
      errors.push({
        rule: 'missing-frontmatter',
        message: `Missing required blog field: ${field}`,
      });
    }
  }

  const parsedDate = data?.date ? new Date(data.date) : null;
  const hasValidDate = Boolean(parsedDate && !Number.isNaN(parsedDate.valueOf()));
  if (!hasValidDate) {
    errors.push({ rule: 'missing-frontmatter', message: 'Missing or invalid blog field: date' });
  }

  const year = hasValidDate ? parsedDate.getUTCFullYear() : 0;
  const isModern = year >= modernYear;

  if (isModern) {
    if (typeof data?.description !== 'string' || !data.description.trim()) {
      errors.push({
        rule: 'missing-frontmatter',
        message: 'Missing required blog field: description',
      });
    }
    for (const field of ['title', 'description']) {
      if (typeof data?.[field] === 'string') {
        errors.push(...findPunctuationIssues(data[field], `frontmatter.${field}`));
      }
    }
    errors.push(...findPunctuationIssues(stripMarkdownCode(body), 'body'));
  }

  return { file, skipped: false, needsLintPy: isModern, errors, warnings };
}

/**
 * Parse `lint.py` stdout (`path:line: [rule] message`) into a map keyed by normalized relative path.
 * @param {string} output
 * @returns {Map<string, Array<{ rule: string, message: string }>>}
 */
export function parseLintPyOutput(output) {
  const byFile = new Map();
  if (!output) return byFile;

  for (const rawLine of output.split(/\r?\n/)) {
    const match = rawLine.match(/^(.+?):(\d+):\s+\[([^\]]+)\]\s+(.+)$/);
    if (!match) continue;
    const [, filePath, lineNo, rule, message] = match;
    const normalized = filePath.replace(/\\/g, '/');
    if (!byFile.has(normalized)) byFile.set(normalized, []);
    byFile.get(normalized).push({
      rule: `lint:${rule}`,
      message: `line ${lineNo}: ${message}`,
    });
  }

  return byFile;
}
