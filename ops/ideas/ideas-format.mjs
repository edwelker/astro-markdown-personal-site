/**
 * Plain-English digest formatting and safe Discord message splitting for ops/ideas/ideas.mjs.
 */

export const DISCORD_MAX_LENGTH = 1900;

function pluralize(count, singular, plural = `${singular}s`) {
  return count === 1 ? singular : plural;
}

function formatSignedDelta(delta) {
  return delta >= 0 ? `+${delta}` : `${delta}`;
}

/**
 * Format raw seconds into plain human-readable time (e.g. "42 sec", "2 min 15 sec", "17 min").
 * @param {number} seconds
 * @returns {string}
 */
export function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (total < 60) return `${total} sec`;
  if (total < 600) {
    const mins = Math.floor(total / 60);
    const rem = total % 60;
    return rem > 0 ? `${mins} min ${rem} sec` : `${mins} min`;
  }
  if (total < 3600) return `${Math.round(total / 60)} min`;
  const hrs = Math.floor(total / 3600);
  const mins = Math.round((total % 3600) / 60);
  if (mins === 60) return `${hrs + 1} hr`;
  return mins > 0 ? `${hrs} hr ${mins} min` : `${hrs} hr`;
}

/**
 * Translate a decimal Google Search position into plain English.
 * @param {number} position
 * @returns {string}
 */
export function formatGoogleSpot(position) {
  const spot = Math.max(1, Math.round(Number(position) || 1));
  if (spot <= 7) return `spot #${spot} on Google`;
  if (spot <= 10) return `bottom of page 1, #${spot}`;
  if (spot <= 13) return `top of page 2, #${spot}`;
  if (spot <= 20) return `page 2, #${spot}`;
  const page = Math.ceil(spot / 10);
  return `page ${page}, #${spot}`;
}

/**
 * Format impression and click counts without SEO jargon.
 * @param {number} impressions
 * @param {number} clicks
 * @param {{ emphasizeLowClicks?: boolean, includeGoogle?: boolean }} [opts]
 * @returns {string}
 */
export function formatShownAndClicks(
  impressions,
  clicks,
  { emphasizeLowClicks = false, includeGoogle = false } = {}
) {
  const suffix = includeGoogle ? ' on Google' : '';
  const shown = `shown ${impressions} ${pluralize(impressions, 'time')}${suffix}`;
  const clickCount = emphasizeLowClicks && clicks > 0 ? `only ${clicks}` : String(clicks);
  const clicked = `${clickCount} ${pluralize(clicks, 'click')}`;
  return `${shown}, ${clicked}`;
}

function createFormatter(mode) {
  const isDiscord = mode === 'discord';
  return {
    isDiscord,
    header: (text) => (isDiscord ? `**${text}**` : `=== ${text} ===`),
    heading: (text) => (isDiscord ? `**${text}**` : text),
    action: (text) => (isDiscord ? `*What to do: ${text}*` : `  What to do: ${text}`),
    bullet: (text) => (isDiscord ? `- ${text}` : `  - ${text}`),
    path: (p) => (isDiscord ? `\`${p}\`` : p),
    bold: (text) => (isDiscord ? `**${text}**` : text),
  };
}

function makeSection(fmt, title, actionText, bullets) {
  if (bullets.length === 0) return '';
  const lines = [fmt.heading(title)];
  if (actionText) lines.push(fmt.action(actionText));
  for (const item of bullets) lines.push(fmt.bullet(item));
  return lines.join('\n');
}

function buildAnalyticsStatusSections(gsc, ga4, fmt) {
  const sections = [];
  const sameSkip = gsc?.skipped && ga4?.skipped && gsc.skipped === ga4.skipped;
  const sameError = gsc?.error && ga4?.error && gsc.error === ga4.error;
  if (sameSkip) {
    sections.push(
      makeSection(fmt, 'Google Search & Analytics', null, [`Skipped (${gsc.skipped}).`])
    );
    return { sections, skipGa4Status: true };
  }
  if (sameError) {
    sections.push(makeSection(fmt, 'Google Search & Analytics', null, [`Error: ${gsc.error}`]));
    return { sections, skipGa4Status: true };
  }

  if (gsc?.skipped) {
    sections.push(makeSection(fmt, 'Google Search', null, [`Skipped (${gsc.skipped}).`]));
  } else if (gsc?.error) {
    sections.push(makeSection(fmt, 'Google Search', null, [`Error: ${gsc.error}`]));
  }
  return { sections, skipGa4Status: false };
}

function getLimits(isDiscord) {
  if (isDiscord) {
    return { ctr: 2, striking: 2, rising: 2, regressions: 2, refreshes: 2, ga4: 2, drafts: 2 };
  }
  return { ctr: 6, striking: 6, rising: 6, regressions: 6, refreshes: 12, ga4: 6, drafts: 6 };
}

function buildGscSections(gsc, fmt, limits) {
  if (!gsc || gsc.skipped || gsc.error) return [];
  const sections = [];

  const quickWins = (gsc.ctrGaps || [])
    .slice(0, limits.ctr)
    .map(
      (r) =>
        `${fmt.path(r.page)} (${formatGoogleSpot(r.position)}): ${formatShownAndClicks(
          r.impressions,
          r.clicks,
          { emphasizeLowClicks: true }
        )}`
    );
  sections.push(
    makeSection(
      fmt,
      'Quick wins (high Google rank, few clicks)',
      'rewrite the title and description.',
      quickWins
    )
  );

  const almostPage1 = (gsc.striking || [])
    .slice(0, limits.striking)
    .map(
      (r) =>
        `"${r.query}" on ${fmt.path(r.page)} (${formatGoogleSpot(r.position)}): ${formatShownAndClicks(
          r.impressions,
          r.clicks
        )}`
    );
  sections.push(
    makeSection(
      fmt,
      'Almost on page 1',
      'use that exact phrase in the intro or a heading.',
      almostPage1
    )
  );

  const gaining = (gsc.rising || [])
    .slice(0, limits.rising)
    .map(
      (r) =>
        `"${r.query}" (${formatGoogleSpot(r.position)}): +${r.delta} ${pluralize(
          r.delta,
          'appearance'
        )} (${r.impressions} total)`
    );
  sections.push(
    makeSection(
      fmt,
      'Gaining attention',
      'expand this post, add photos, or write a follow-up.',
      gaining
    )
  );

  const losing = (gsc.regressions || []).slice(0, limits.regressions).map((r) => {
    const parts = [
      `shown ${r.impressions_prior} to ${r.impressions_current} times (${r.impressions_pct_change}%)`,
    ];
    if (r.clicks_pct_change !== undefined) {
      parts.push(`${r.clicks_prior} to ${r.clicks_current} clicks (${r.clicks_pct_change}%)`);
    }
    return `${fmt.path(r.page)}: ${parts.join(', ')}`;
  });
  sections.push(
    makeSection(
      fmt,
      'Losing search traffic',
      'check if the page is stale or needs an update.',
      losing
    )
  );

  const refreshes = (gsc.refreshes || []).slice(0, limits.refreshes).map((item) => {
    const s = item.summary;
    const spotMove =
      s.position_pre !== null && s.position_post !== null
        ? `, #${Math.round(s.position_pre)} to #${Math.round(s.position_post)}`
        : '';
    return `${fmt.path(item.urlPath)} (${item.daysSinceUpdate}d ago): shown ${s.impressions_pre} to ${s.impressions_post} (${formatSignedDelta(s.impressions_delta)}), ${s.clicks_pre} to ${s.clicks_post} clicks (${formatSignedDelta(s.clicks_delta)})${spotMove}`;
  });
  sections.push(makeSection(fmt, 'Recent page updates', null, refreshes));

  return sections.filter(Boolean);
}

function buildGa4Section(ga4, fmt, limit, skipStatus) {
  if (!ga4) return '';
  if (ga4.skipped) {
    return skipStatus
      ? ''
      : makeSection(fmt, 'Reader stats (last 30 days)', null, [`Skipped (${ga4.skipped}).`]);
  }
  if (ga4.error) {
    return skipStatus
      ? ''
      : makeSection(fmt, 'Reader stats (last 30 days)', null, [`Error: ${ga4.error}`]);
  }

  const bullets = [];
  const rows = (ga4.rows || []).slice(0, limit);
  if (rows.length === 0) {
    bullets.push('No engaged page visits recorded yet.');
  } else {
    for (const r of rows) {
      bullets.push(
        `${fmt.path(r.page)}: ${formatDuration(r.engSec)} on page (${formatDuration(r.avgSec >= 120 ? Math.round(r.avgSec / 60) * 60 : r.avgSec)} avg, ${r.views} ${pluralize(r.views, 'view')})`
      );
    }
  }

  const devices = ga4.recipeDevices || [];
  if (devices.length > 0) {
    const total = devices.reduce((sum, d) => sum + d.sessions, 0);
    const split = devices
      .map((d) => {
        const pct = total > 0 ? Math.round((d.sessions / total) * 100) : 0;
        return `${pct}% ${d.device}`;
      })
      .join(', ');
    bullets.push(`Recipe readers: ${split}`);
  }

  const referrers = (ga4.referrers || []).slice(0, fmt.isDiscord ? 2 : 6);
  if (referrers.length > 0) {
    const refs = referrers.map((r) => `${r.source} (${r.sessions})`).join(', ');
    bullets.push(`Top sources: ${refs}`);
  }

  const customEvents = !fmt.isDiscord ? (ga4.customEvents || []).filter((e) => e.count > 0) : [];
  if (customEvents.length > 0) {
    const summary = customEvents.map((e) => `${e.event} (${e.count})`).join(', ');
    bullets.push(`Interactive events: ${summary}`);
  }

  return makeSection(fmt, 'Top pages (last 30 days)', null, bullets);
}

function buildDraftsSection(scoredDrafts, fmt, limit) {
  const sorted = [...(scoredDrafts || [])].sort((a, b) => b.score - a.score);
  if (sorted.length === 0) return '';

  const withDemand = sorted.filter((d) => d.score > 0);
  const chosen = (fmt.isDiscord && withDemand.length > 0 ? withDemand : sorted).slice(0, limit);
  const bullets = chosen.map((d) => {
    if (d.score > 0) {
      const sample = d.suggestions.slice(0, fmt.isDiscord ? 1 : 2).join(', ');
      return `[${d.type}] ${d.title} (${d.score} ${pluralize(d.score, 'match', 'matches')}: ${sample})`;
    }
    return `[${d.type}] ${d.title} (no common Google suggestions yet)`;
  });

  return makeSection(
    fmt,
    'Drafts worth finishing',
    'finish one of these unpublished posts or recipes next.',
    bullets
  );
}

function buildDiscordTopicsSection(topicResults, trendsUrl, fmt) {
  const topSearches = (topicResults || [])
    .slice(0, 3)
    .map((t) => (t.base || [])[0] || t.query)
    .filter(Boolean);
  const bullets = [];
  if (topSearches.length > 0) {
    bullets.push(`Popular searches: ${topSearches.join(', ')}`);
  }
  if (trendsUrl) {
    bullets.push(`[Compare 5-year Google Trends](<${trendsUrl}>)`);
  }
  return makeSection(fmt, 'Topics & trends', null, bullets);
}

function buildCliTopicsSection(topicResults, trendsUrl, fmt) {
  const lines = [fmt.heading('Topic signals & 5-year trends')];
  for (const t of topicResults || []) {
    lines.push(`\n  ${t.query}`);
    lines.push(`    Google suggestions: ${(t.base || []).join(' | ') || '(none)'}`);
    if ((t.angles || []).length > 0) {
      lines.push(`    Comparison / How-To: ${t.angles.join(' | ')}`);
    }
    if ((t.hn || []).length > 0) {
      lines.push('    Hacker News:');
      for (const h of t.hn) {
        lines.push(`      - [${h.points} pts, ${h.comments} comments] ${h.title}`);
      }
    }
    if ((t.gh || []).length > 0) {
      lines.push('    GitHub Issues (top reactions):');
      for (const i of t.gh) {
        lines.push(
          `      - [${i.reactions} reactions, ${i.comments} comments] (${i.repo}) ${i.title}`
        );
      }
    }
  }
  if (trendsUrl) {
    lines.push(`\n  5-year Google Trends: ${trendsUrl}`);
  }
  return lines.join('\n');
}

function buildCliTipsSection() {
  return [
    'Customize your run:',
    '  npm run ideas -- --from-drafts',
    '  npm run ideas -- "astro 7 cloudflare" "surly ogre bikepacking"',
    '  DISCORD_WEBHOOK_URL=... npm run ideas -- --discord',
    '  npm run ideas -- --help',
  ].join('\n');
}

/**
 * Format the site digest in plain English for Discord or CLI.
 * @param {{
 *   gsc?: object,
 *   ga4?: object,
 *   scoredDrafts?: Array<object>,
 *   topicResults?: Array<object>,
 *   trendsUrl?: string,
 * }} data
 * @param {{ mode?: 'discord' | 'cli' }} [opts]
 * @returns {string}
 */
export function formatDigest(data, { mode = 'discord' } = {}) {
  const fmt = createFormatter(mode);
  const limits = getLimits(fmt.isDiscord);
  const title = fmt.isDiscord ? 'Monthly Site Digest' : 'Monthly Site Digest (eddiewelker.com)';

  const parts = [fmt.header(title)];
  const { sections: statusSections, skipGa4Status } = buildAnalyticsStatusSections(
    data.gsc,
    data.ga4,
    fmt
  );
  parts.push(...statusSections);
  parts.push(...buildGscSections(data.gsc, fmt, limits));
  parts.push(buildGa4Section(data.ga4, fmt, limits.ga4, skipGa4Status));
  parts.push(buildDraftsSection(data.scoredDrafts, fmt, limits.drafts));
  parts.push(
    fmt.isDiscord
      ? buildDiscordTopicsSection(data.topicResults, data.trendsUrl, fmt)
      : buildCliTopicsSection(data.topicResults, data.trendsUrl, fmt)
  );
  if (!fmt.isDiscord) {
    parts.push(buildCliTipsSection());
  }

  return parts.filter(Boolean).join('\n\n');
}

function splitLongLine(line, maxLength) {
  const chunks = [];
  let rest = line;
  while (rest.length > maxLength) {
    let cut = rest.lastIndexOf(' ', maxLength);
    if (cut <= 0) cut = maxLength;
    chunks.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest.length > 0) chunks.push(rest);
  return chunks;
}

function appendLinesWithLimit(chunks, current, lines, maxLength) {
  let buf = current;
  for (const line of lines) {
    if (line.length > maxLength) {
      if (buf) {
        chunks.push(buf);
        buf = '';
      }
      const lineParts = splitLongLine(line, maxLength);
      chunks.push(...lineParts.slice(0, -1));
      buf = lineParts[lineParts.length - 1] || '';
      continue;
    }
    const candidate = buf ? `${buf}\n${line}` : line;
    if (candidate.length <= maxLength) {
      buf = candidate;
    } else {
      if (buf) chunks.push(buf);
      buf = line;
    }
  }
  return buf;
}

/**
 * Split a Discord message cleanly on paragraph/line boundaries so no chunk exceeds maxLength.
 * @param {string} text
 * @param {number} [maxLength]
 * @returns {string[]}
 */
export function splitDiscordMessages(text, maxLength = DISCORD_MAX_LENGTH) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxLength) return [trimmed];

  const blocks = trimmed.split(/\n{2,}/);
  const chunks = [];
  let current = '';

  for (const block of blocks) {
    const candidate = current ? `${current}\n\n${block}` : block;
    if (candidate.length <= maxLength) {
      current = candidate;
      continue;
    }
    if (block.length <= maxLength) {
      if (current) chunks.push(current);
      current = block;
      continue;
    }
    if (current) {
      chunks.push(current);
      current = '';
    }
    current = appendLinesWithLimit(chunks, current, block.split('\n'), maxLength);
  }

  if (current) chunks.push(current);
  return chunks;
}

/**
 * Send one or more plain-Markdown messages to a Discord webhook without truncating.
 * @param {string} hookUrl
 * @param {string} content
 * @param {{ fetchImpl?: typeof fetch, maxLength?: number }} [opts]
 * @returns {Promise<{ sent: number, chunks: string[] }>}
 */
export async function postToDiscord(
  hookUrl,
  content,
  { fetchImpl = fetch, maxLength = DISCORD_MAX_LENGTH } = {}
) {
  const chunks = splitDiscordMessages(content, maxLength);
  for (const chunk of chunks) {
    const res = await fetchImpl(hookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: chunk }),
    });
    if (!res.ok) {
      throw new Error(`Discord webhook failed: HTTP ${res.status}`);
    }
  }
  return { sent: chunks.length, chunks };
}
