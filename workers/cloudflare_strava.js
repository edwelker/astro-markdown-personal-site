const NUMERIC_ID_RE = /^\d+$/;

function timingSafeEqualString(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const encoder = new TextEncoder();
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // 1. Handle Strava Webhook Validation (GET)
    // This is required for the initial handshake and periodic checks.
    if (request.method === 'GET') {
      const mode = url.searchParams.get('hub.mode');
      const token = url.searchParams.get('hub.verify_token');
      const challenge = url.searchParams.get('hub.challenge');

      if (
        mode === 'subscribe' &&
        env.STRAVA_VERIFY_TOKEN &&
        timingSafeEqualString(token, env.STRAVA_VERIFY_TOKEN)
      ) {
        return new Response(JSON.stringify({ 'hub.challenge': challenge }), {
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('Forbidden', { status: 403 });
    }

    // 2. Handle Strava Activity Notification (POST)
    if (request.method === 'POST') {
      if (!env.STRAVA_SUBSCRIPTION_ID || !env.STRAVA_OWNER_ID) {
        return new Response('Webhook verification not configured', { status: 500 });
      }

      try {
        const data = await request.json();

        const subscriptionMatches = timingSafeEqualString(
          String(data?.subscription_id ?? ''),
          String(env.STRAVA_SUBSCRIPTION_ID)
        );
        const ownerMatches = timingSafeEqualString(
          String(data?.owner_id ?? ''),
          String(env.STRAVA_OWNER_ID)
        );

        if (!subscriptionMatches || !ownerMatches) {
          return new Response('Forbidden', { status: 403 });
        }

        // aspect_type 'create' ensures we only trigger for NEW rides, not edits
        if (data.object_type === 'activity' && data.aspect_type === 'create') {
          const objectId = String(data.object_id ?? '');
          if (!NUMERIC_ID_RE.test(objectId)) {
            return new Response('Invalid activity ID', { status: 400 });
          }

          // Fire both the build and discord notification at the same time
          const buildTask = fetch(env.DEPLOY_HOOK_URL, { method: 'POST' });

          const discordTask = fetch(env.DISCORD_WEBHOOK_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              username: 'Strava Bot',
              avatar_url: 'https://strava.com/favicon.ico',
              content: `🚴 **New ride uploaded!**\nWebsite rebuild triggered for activity ID: \`${objectId}\`.\nCheck it out here: https://www.strava.com/activities/${objectId}`,
            }),
          });

          // Wait for both tasks to settle before finishing
          await Promise.allSettled([buildTask, discordTask]);
        }

        return new Response('EVENT_RECEIVED', { status: 200 });
      } catch {
        return new Response('Invalid JSON', { status: 400 });
      }
    }

    return new Response('Not Found', { status: 404 });
  },
};
