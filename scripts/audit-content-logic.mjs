/**
 * Pure, deterministic helpers for auditing published blog posts and recipes.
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
      if (
        trimmed.length >= fenceLen &&
        [...trimmed].every((c) => c === fenceChar)
      ) {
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
 * Audit a single parsed recipe entry.
 * @param {{ file: string, data: Record<string, any>, body?: string }} entry
 */
export function auditRecipeEntry({ file, data, body = '' }) {
  if (data?.draft === true) {
    return { file, skipped: true, needsLintPy: false, errors: [], warnings: [] };
  }

  const errors = [];
  const warnings = [];

  for (const field of ['prepTime', 'cookTime', 'totalTime', 'recipeYield', 'description']) {
    const val = data?.[field];
    if (typeof val !== 'string' || !val.trim()) {
      errors.push({ rule: 'missing-frontmatter', message: `Missing required recipe field: ${field}` });
    }
  }

  if (typeof data?.coverPhoto !== 'string' || !data.coverPhoto.trim()) {
    warnings.push({ rule: 'missing-cover-photo', message: 'Missing coverPhoto' });
  }

  for (const field of ['title', 'description', 'recipeYield']) {
    if (typeof data?.[field] === 'string') {
      errors.push(...findPunctuationIssues(data[field], `frontmatter.${field}`));
    }
  }

  const ingredients = Array.isArray(data?.recipeIngredient) ? data.recipeIngredient : [];
  const instructions = Array.isArray(data?.recipeInstructions) ? data.recipeInstructions : [];

  ingredients.forEach((item, idx) => {
    if (typeof item === 'string') {
      errors.push(...findPunctuationIssues(item, `recipeIngredient[${idx}]`));
    }
  });

  instructions.forEach((step, idx) => {
    if (typeof step === 'string') {
      errors.push(...findPunctuationIssues(step, `recipeInstructions[${idx}]`));
    }
  });

  const cleanBody = stripMarkdownCode(body);
  errors.push(...findPunctuationIssues(cleanBody, 'body'));
  errors.push(...findKosherSaltIssues({ ingredients, instructions, body }));

  return { file, skipped: false, needsLintPy: true, errors, warnings };
}

/**
 * Audit a single parsed blog post entry.
 * Legacy posts (before 2024) only get basic frontmatter checks to avoid noisy false positives.
 * @param {{ file: string, data: Record<string, any>, body?: string, modernYear?: number }} entry
 */
export function auditBlogEntry({ file, data, body = '', modernYear = 2024 }) {
  if (data?.draft === true) {
    return { file, skipped: true, needsLintPy: false, errors: [], warnings: [] };
  }

  const errors = [];
  const warnings = [];

  for (const field of ['title', 'slug']) {
    const val = data?.[field];
    if (typeof val !== 'string' || !val.trim()) {
      errors.push({ rule: 'missing-frontmatter', message: `Missing required blog field: ${field}` });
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
      errors.push({ rule: 'missing-frontmatter', message: 'Missing required blog field: description' });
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
