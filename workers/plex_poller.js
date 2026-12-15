/**
 * workers/plex_poller.js
 *
 * Architecture: 15-Minute Plex Cloud Ratings Poller (Cloudflare Worker + KV)
 * ----------------------------------------------------------------------------
 * 1. Why Polling Instead of Plex Webhooks (`media.rate`):
 *    - Plex Media Server (PMS) webhooks are only emitted by a local PMS instance
 *      when that server directly processes an event.
 *    - With Plex's "Sync My Watch State and Ratings" enabled, modern Plex clients
 *      (TV apps, Plex Web, mobile) route Movie and TV Show/Season ratings directly
 *      to Plex Cloud (`https://community.plex.tv/api` GraphQL `ratingsV2`),
 *      completely bypassing local PMS (`shostakovich`).
 *    - Verified live via `wrangler tail` + PMS API inspection (Nov 2026):
 *        * Music playback & music ratings (`media.play`, `media.stop`, `media.rate`
 *          for `album`) hit `shostakovich` and fired webhooks immediately.
 *        * Movie & TV Season ratings landed immediately in Plex Cloud `ratingsV2`,
 *          left `userRating: undefined` on `shostakovich`, and fired ZERO webhooks.
 *    - Plex Cloud has no webhook egress, WebSocket, or RSS feed for ratings.
 *    - Disabling "Sync My Watch State and Ratings" to force local PMS webhooks
 *      would break the Cloud-first multi-server (`shostakovich` + `stravinsky`)
 *      and streaming/Discover architecture used by `scripts/plex-fetch.mjs`.
 *    - Community tools (PlexTraktSync, WatchState, etc.) hit the exact same wall
 *      and fall back to polling for ratings.
 *
 * 2. Why a Separate Worker From `strava-webhook-bridge`:
 *    - Keeps Strava's pure-push webhook isolated from Plex's cron poller.
 *    - Allows removing the webhook URL from Plex Account Settings so `shostakovich`
 *      doesn't spam play/pause/stop events to Cloudflare.
 *
 * 3. Watermark & Re-Rating Behavior (`PLEX_RATINGS_KV`):
 *    - Stores `last_seen_date` (ISO timestamp of newest processed rating) in KV.
 *    - First run seeds `last_seen_date` without triggering a spurious build.
 *    - Plex updates `date` to `NOW()` whenever an item is re-rated, so re-rating
 *      the same movie/show still advances past `last_seen_date` and triggers a
 *      rebuild + Discord alert.
 *    - Multiple ratings/tweaks within a single 15-minute window naturally batch
 *      into one Cloudflare Pages rebuild and one Discord summary message.
 *
 * 4. Deployment & Secrets:
 *    - Deploy:  npx wrangler deploy --config workers/wrangler.plex.toml
 *    - Secrets: PLEX_TOKEN, DEPLOY_HOOK_URL, DISCORD_WEBHOOK_URL (or DISCORD_PLEX_WEBHOOK_URL)
 */

const CLIENT_ID = 'edwelker-site-poller';
const KV_LAST_SEEN_KEY = 'last_seen_date';
const KV_USER_UUID_KEY = 'plex_user_uuid';

const RATINGS_QUERY = `query GetRatings($userId: ID!) {
  user(id: $userId) {
    ratingsV2(first: 10) {
      nodes {
        rating
        date
        metadataItem {
          id
          title
          year
          type
          parent { title year }
          grandparent { title year }
        }
      }
    }
  }
}`;

export function formatStars(ratingOutOfTen) {
  if (ratingOutOfTen == null) return '';
  const stars = Math.round(Number(ratingOutOfTen) / 2);
  const clamped = Math.max(0, Math.min(5, stars));
  return '★'.repeat(clamped) + '☆'.repeat(5 - clamped);
}

export function formatRatingItem(node) {
  const item = node.metadataItem || {};
  const type = (item.type || 'media').toLowerCase();
  let typeLabel = 'Media';
  let emoji = '🎬';
  let titleString = item.title || 'Untitled';

  if (type === 'movie') {
    typeLabel = 'Movie';
    emoji = '🎬';
    if (item.year) titleString += ` (${item.year})`;
  } else if (type === 'show') {
    typeLabel = 'TV Show';
    emoji = '📺';
    if (item.year) titleString += ` (${item.year})`;
  } else if (type === 'season') {
    typeLabel = 'Season';
    emoji = '📺';
    const show = item.parent?.title ? `${item.parent.title} - ` : '';
    const year = item.year || item.parent?.year;
    titleString = `${show}${item.title || 'Season'}${year ? ` (${year})` : ''}`;
  } else if (type === 'episode') {
    typeLabel = 'Episode';
    emoji = '📺';
    const show = item.grandparent?.title || '';
    const season = item.parent?.title ? ` (${item.parent.title})` : '';
    titleString = show ? `${show}${season}: "${item.title || 'Episode'}"` : item.title || 'Episode';
  }

  const ratingText =
    node.rating != null ? `\`${node.rating}/10\` ${formatStars(node.rating)}`.trim() : 'Unrated';

  return { emoji, typeLabel, titleString, ratingText };
}

export function buildDiscordPayload(newNodes) {
  const formatted = newNodes.map(formatRatingItem);

  if (formatted.length === 1) {
    const { emoji, typeLabel, titleString, ratingText } = formatted[0];
    const summary = `**${titleString}**\n⭐ **Rating:** ${ratingText}`;
    return {
      username: 'Plex Bot',
      content: `${emoji} **New ${typeLabel} Rating!**\n${summary}`,
      embeds: [
        {
          title: `${emoji} New ${typeLabel} Rating`,
          description: `${summary}\n🚀 Website rebuild triggered.`,
          color: 0xe5a00d,
          timestamp: new Date().toISOString(),
          footer: { text: 'Plex Ratings Poller' },
        },
      ],
    };
  }

  const lines = formatted.map((f) => `${f.emoji} **${f.titleString}** — ${f.ratingText}`);
  const summary = lines.join('\n');
  return {
    username: 'Plex Bot',
    content: `🎬 **${formatted.length} New Plex Ratings!**\n${summary}`,
    embeds: [
      {
        title: `🎬 ${formatted.length} New Plex Ratings`,
        description: `${summary}\n\n🚀 Website rebuild triggered.`,
        color: 0xe5a00d,
        timestamp: new Date().toISOString(),
        footer: { text: 'Plex Ratings Poller' },
      },
    ],
  };
}

async function getPlexUserUuid(env) {
  const cached = await env.PLEX_RATINGS_KV.get(KV_USER_UUID_KEY);
  if (cached) return cached;

  const res = await fetch('https://plex.tv/api/v2/user', {
    headers: {
      Accept: 'application/json',
      'X-Plex-Token': env.PLEX_TOKEN,
      'X-Plex-Client-Identifier': CLIENT_ID,
    },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Plex user UUID: HTTP ${res.status}`);
  }
  const user = await res.json();
  if (!user.uuid) throw new Error('Plex user response missing uuid');

  await env.PLEX_RATINGS_KV.put(KV_USER_UUID_KEY, user.uuid);
  return user.uuid;
}

async function fetchLatestRatings(env, userUuid) {
  const res = await fetch('https://community.plex.tv/api', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-plex-token': env.PLEX_TOKEN,
      'X-Plex-Client-Identifier': CLIENT_ID,
    },
    body: JSON.stringify({
      query: RATINGS_QUERY,
      variables: { userId: userUuid },
    }),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Plex Cloud ratings: HTTP ${res.status}`);
  }
  const json = await res.json();
  if (json.errors?.length) {
    throw new Error(`Plex GraphQL error: ${json.errors[0].message}`);
  }
  return json.data?.user?.ratingsV2?.nodes || [];
}

export async function pollPlexRatings(env) {
  const userUuid = await getPlexUserUuid(env);
  const nodes = await fetchLatestRatings(env, userUuid);

  if (!nodes.length) {
    return { status: 'NO_RATINGS', count: 0 };
  }

  // Sort newest first defensively
  const sorted = [...nodes].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  const newestDate = sorted[0].date;

  const lastSeenDate = await env.PLEX_RATINGS_KV.get(KV_LAST_SEEN_KEY);

  // First run ever: seed the watermark without triggering a spurious build
  if (!lastSeenDate) {
    await env.PLEX_RATINGS_KV.put(KV_LAST_SEEN_KEY, newestDate);
    console.log(`Seeded last_seen_date to ${newestDate}`);
    return { status: 'SEEDED', lastSeenDate: newestDate };
  }

  const lastSeenMs = new Date(lastSeenDate).getTime();
  const allowedTypes = env.PLEX_ALLOWED_TYPES
    ? env.PLEX_ALLOWED_TYPES.split(',').map((t) => t.trim().toLowerCase())
    : ['movie', 'show', 'season', 'episode'];

  const newNodes = sorted.filter((node) => {
    const nodeMs = new Date(node.date).getTime();
    const nodeType = (node.metadataItem?.type || '').toLowerCase();
    return nodeMs > lastSeenMs && allowedTypes.includes(nodeType);
  });

  // Always advance watermark if any newer rating existed (even if filtered out)
  if (new Date(newestDate).getTime() > lastSeenMs) {
    await env.PLEX_RATINGS_KV.put(KV_LAST_SEEN_KEY, newestDate);
  }

  if (!newNodes.length) {
    return { status: 'NO_NEW_RATINGS', count: 0 };
  }

  console.log(`Found ${newNodes.length} new Plex rating(s); triggering build and Discord alert.`);

  const buildTask = env.DEPLOY_HOOK_URL
    ? fetch(env.DEPLOY_HOOK_URL, { method: 'POST' })
    : Promise.resolve();

  const discordUrl = env.DISCORD_PLEX_WEBHOOK_URL || env.DISCORD_WEBHOOK_URL;
  const discordTask = discordUrl
    ? fetch(discordUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildDiscordPayload(newNodes)),
      })
    : Promise.resolve();

  await Promise.allSettled([buildTask, discordTask]);

  return { status: 'TRIGGERED', count: newNodes.length, lastSeenDate: newestDate };
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(pollPlexRatings(env));
  },

  async fetch() {
    return new Response('plex-ratings-poller is running on a 15-minute cron schedule.', {
      status: 200,
    });
  },
};
