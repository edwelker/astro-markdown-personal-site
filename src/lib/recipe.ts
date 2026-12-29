const UNICODE_FRACTIONS: Record<string, number> = {
  '½': 0.5,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '¼': 0.25,
  '¾': 0.75,
  '⅛': 0.125,
  '⅜': 0.375,
  '⅝': 0.625,
  '⅞': 0.875,
};

const CULINARY_FRACTIONS: Array<[number, string]> = [
  [1 / 8, '1/8'],
  [1 / 6, '1/6'],
  [1 / 4, '1/4'],
  [1 / 3, '1/3'],
  [3 / 8, '3/8'],
  [1 / 2, '1/2'],
  [5 / 8, '5/8'],
  [2 / 3, '2/3'],
  [3 / 4, '3/4'],
  [5 / 6, '5/6'],
  [7 / 8, '7/8'],
];

const METRIC_UNIT_RE = /^(?:kg|mg|mL|ml|g)$/i;

const SINGLE_QTY_SRC = String.raw`(?:\d+\s+[1-9]\d*\/[1-9]\d*|\d+\s*[½⅓⅔¼¾⅛⅜⅝⅞]|[½⅓⅔¼¾⅛⅜⅝⅞]|[1-9]\d*\/[1-9]\d*|\d+(?:\.\d+)?)`;
const RANGE_QTY_SRC = String.raw`(${SINGLE_QTY_SRC})(?:\s*(-|to)\s*(${SINGLE_QTY_SRC}))?`;
const LEADING_QTY_RE = new RegExp(
  String.raw`^((?:(?:approx\.?|about)\s+)?)` +
    RANGE_QTY_SRC +
    String.raw`(?=(\s*)(kg|mg|mL|ml|g)?(?:\b|[\s,)/]|$))`,
  'i'
);
const UNIT_LIST =
  'kg|mg|mL|ml|g|cups?|tbsp|tablespoons?|tsp|teaspoons?|lbs?|pounds?|oz|ounces?|cloves?|cans?|packages?|packs?|bottles?|slices?|sticks?|heads?|crowns?|stalks?|ribs?|halves?|thumbs?|bricks?|medium|jalape[nñ]os?';
const UNIT_QTY_RE = new RegExp(
  String.raw`(^|[\s(/+~])` + RANGE_QTY_SRC + String.raw`(\s*)(${UNIT_LIST})\b`,
  'gi'
);

/**
 * Convert an ISO 8601 duration (e.g., "PT1H15M", "PT90M", "PT20M") into a readable string.
 */
export function formatIsoDuration(iso?: string): string {
  if (!iso || typeof iso !== 'string') return '';
  const match = iso.trim().match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
  if (!match) return '';

  const days = Number(match[1] || 0);
  const rawHours = Number(match[2] || 0);
  const rawMins = Number(match[3] || 0);
  if (!match[1] && !match[2] && !match[3] && !match[4]) return '';

  const totalMins = rawHours * 60 + rawMins;
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;

  const parts: string[] = [];
  if (days > 0) parts.push(`${days} ${days === 1 ? 'day' : 'days'}`);
  if (hours > 0) parts.push(`${hours} hr`);
  if (mins > 0) parts.push(`${mins} min`);

  if (parts.length === 0) return '0 min';
  return parts.join(' ');
}

function parseQuantity(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;

  const mixedUnicode = s.match(/^(\d+)\s*([½⅓⅔¼¾⅛⅜⅝⅞])$/);
  if (mixedUnicode) {
    return Number(mixedUnicode[1]) + UNICODE_FRACTIONS[mixedUnicode[2]];
  }

  if (s in UNICODE_FRACTIONS) {
    return UNICODE_FRACTIONS[s];
  }

  const mixedAscii = s.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixedAscii) {
    const den = Number(mixedAscii[3]);
    return den > 0 ? Number(mixedAscii[1]) + Number(mixedAscii[2]) / den : null;
  }

  const frac = s.match(/^(\d+)\/(\d+)$/);
  if (frac) {
    const den = Number(frac[2]);
    return den > 0 ? Number(frac[1]) / den : null;
  }

  const num = Number(s);
  return Number.isFinite(num) ? num : null;
}

function formatScaledValue(value: number, isMetric: boolean): string {
  if (value <= 0) return '0';
  const roundedInt = Math.round(value);
  if (Math.abs(value - roundedInt) < 1e-4) {
    return String(roundedInt);
  }

  if (isMetric) {
    const decimals = value < 10 ? 2 : 1;
    return String(Number(value.toFixed(decimals)));
  }

  const whole = Math.floor(value + 1e-4);
  const fracPart = value - whole;
  if (fracPart < 1e-4) {
    return String(whole);
  }

  for (const [target, label] of CULINARY_FRACTIONS) {
    if (Math.abs(fracPart - target) <= 0.025) {
      return whole > 0 ? `${whole} ${label}` : label;
    }
  }

  return String(Number(value.toFixed(2)));
}

function formatScaledRange(
  startRaw: string,
  sep: string | undefined,
  endRaw: string | undefined,
  factor: number,
  isMetric: boolean
): string | null {
  const startVal = parseQuantity(startRaw);
  if (startVal === null) return null;
  const scaledStart = formatScaledValue(startVal * factor, isMetric);
  if (!sep || !endRaw) return scaledStart;

  const endVal = parseQuantity(endRaw);
  if (endVal === null) return scaledStart;
  const scaledEnd = formatScaledValue(endVal * factor, isMetric);
  const joiner = sep === 'to' ? ' to ' : '-';
  return `${scaledStart}${joiner}${scaledEnd}`;
}

/**
 * Scale numeric quantities and metric weights/volumes in an ingredient line by `factor`.
 */
export function scaleIngredientLine(line: string, factor: number): string {
  if (!line || factor === 1 || !Number.isFinite(factor) || factor <= 0) {
    return line;
  }
  if (/^===\s*.+?\s*===$/.test(line.trim())) {
    return line;
  }

  let prefix = '';
  let body = line;
  const prefixMatch = line.match(/^([A-Za-z][A-Za-z ()/]{1,30}:\s+)(.+)$/);
  if (prefixMatch) {
    prefix = prefixMatch[1];
    body = prefixMatch[2];
  }

  // Protect non-scalable tokens like "(or 320g for half size)", "1:1", "82.5%", "12-oz", "6-inch",
  // and fixed container sizes like "2 (15 oz) cans", "1 can (15 oz)", or "3 cans (6.5 oz each)".
  const preserved: string[] = [];
  const maskToken = (m: string) => {
    const idx = preserved.length;
    preserved.push(m);
    return `\uE000${idx}\uE001`;
  };
  const mask = (str: string, re: RegExp) => str.replace(re, maskToken);

  const containerNoun =
    '(?:cans?|jars?|bottles?|packages?|packs?|bags?|boxes?|cartons?|tins?|containers?|pouches?|bricks?)';
  const sizeMeas = String.raw`\d+(?:\.\d+)?\s*(?:fl\s+oz|oz|ounces?|g|kg|ml|mL|lbs?|pounds?|inch|inches|qt|quarts?)`;
  const perEachRe = new RegExp(String.raw`\b${sizeMeas}\s+each\b`, 'gi');
  const preContainerSizeRe = new RegExp(
    String.raw`\(\s*${sizeMeas}(?:\s*\/\s*${sizeMeas})?\s*\)(?=\s+${containerNoun}\b)`,
    'gi'
  );
  const postContainerSizeRe = new RegExp(
    String.raw`(\b${containerNoun}\s+)(\(\s*${sizeMeas}(?:\s*\/\s*${sizeMeas})?\s*\))`,
    'gi'
  );

  let masked = mask(body, /\(or\b[^)]*\bfor\s+(?:half|double)\b[^)]*\)/gi);
  masked = mask(masked, /\b\d+\s*:\s*\d+\b/g);
  masked = mask(masked, /\b\d+(?:\.\d+)?%/g);
  masked = mask(
    masked,
    /(?:\b\d+\s+\d+\/\d+|\b\d+\/\d+|\b\d+(?:\.\d+)?)(?:-(?:\d+\/\d+|\d+(?:\.\d+)?))?-(?:oz|inch|inches|qt|quart|cm|mm|less)\b/gi
  );
  masked = mask(masked, perEachRe);
  masked = mask(masked, preContainerSizeRe);
  masked = masked.replace(
    postContainerSizeRe,
    (_, container: string, sizeParen: string) => `${container}${maskToken(sizeParen)}`
  );

  let leadLength = 0;
  const leadMatch = masked.match(LEADING_QTY_RE);
  if (leadMatch) {
    const [fullLead, leadPrefix, startRaw, sep, endRaw, , maybeMetric] = leadMatch;
    const isMetric = Boolean(maybeMetric && METRIC_UNIT_RE.test(maybeMetric));
    const scaled = formatScaledRange(startRaw, sep, endRaw, factor, isMetric);
    if (scaled !== null) {
      const replacement = `${leadPrefix}${scaled}`;
      masked = replacement + masked.slice(fullLead.length);
      leadLength = replacement.length;
    }
  }

  const head = masked.slice(0, leadLength);
  const tail = masked
    .slice(leadLength)
    .replace(UNIT_QTY_RE, (full, pre, startRaw, sep, endRaw, space, unit) => {
      const isMetric = METRIC_UNIT_RE.test(unit);
      const scaled = formatScaledRange(startRaw, sep, endRaw, factor, isMetric);
      if (scaled === null) return full;
      return `${pre}${scaled}${space}${unit}`;
    });

  const restored = (head + tail).replace(/\uE000(\d+)\uE001/g, (_, idx) => preserved[Number(idx)]);
  return `${prefix}${restored}`;
}

interface RecipeSectionGroup {
  header: string | null;
  items: string[];
}

interface IndexedRecipeSectionGroup {
  header: string | null;
  slug: string | null;
  items: Array<{ text: string; index: number }>;
}

/**
 * Split recipe ingredient or instruction lines on `=== Section ===` dividers.
 */
export function groupRecipeSections(lines: string[]): RecipeSectionGroup[] {
  const groups: RecipeSectionGroup[] = [];
  for (const line of lines) {
    const match = line.match(/^===\s*(.+?)\s*===$/);
    if (match) {
      groups.push({ header: match[1], items: [] });
    } else if (groups.length > 0) {
      groups[groups.length - 1].items.push(line);
    } else {
      groups.push({ header: null, items: [line] });
    }
  }
  return groups;
}

/**
 * Assign flat item indices and unique heading slugs to grouped recipe sections.
 */
export function indexRecipeGroups(
  groups: RecipeSectionGroup[],
  slugger?: { slug: (text: string) => string }
): IndexedRecipeSectionGroup[] {
  let index = 0;
  return groups.map((group) => ({
    header: group.header,
    slug: group.header && slugger ? slugger.slug(group.header) || null : null,
    items: group.items.map((text) => ({ text, index: index++ })),
  }));
}
