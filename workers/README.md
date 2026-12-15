# Cloudflare Workers

This folder holds the source code for the standalone Cloudflare Workers that trigger automatic site rebuilds and Discord notifications for external activity.

## 1. Strava Webhook Bridge (`strava-webhook-bridge`)

## How the whole pipeline works

1. You finish a ride (or any new Strava activity, including a walk or run) and it lands on Strava.
2. Strava sends an HTTP `POST` webhook to the `strava-webhook-bridge` Worker in Cloudflare.
3. The Worker verifies that the request's `subscription_id` and `owner_id` match your configured secrets, and checks that it is a new activity (`object_type === "activity"` and `aspect_type === "create"`).
4. The Worker fires two requests in parallel:
   - `DEPLOY_HOOK_URL`: kicks off a fresh Cloudflare build of `eddiewelker-com`. That build runs `npm run fetch`, which pulls your actual cycling stats from **Intervals.icu** (`scripts/cycling-fetch.mjs`), not from Strava.
   - `DISCORD_WEBHOOK_URL`: posts a "New ride uploaded!" message with the activity link to Discord.
5. As a backup, `.github/workflows/rebuild.yml` also refreshes Intervals.icu data every 6 hours even if a webhook is ever missed.

## How deployment works

`workers/cloudflare_strava.js` is **not** auto-deployed by `wrangler.jsonc` (that file only deploys `eddiewelker-com`).

To update the live Worker:
1. Open Cloudflare Dashboard -> **Workers & Pages** -> **`strava-webhook-bridge`**.
2. Click **`</> Edit code`** in the top right.
3. Copy and paste the contents of `workers/cloudflare_strava.js`.
4. Click **Deploy**.

## Cloudflare secrets (Settings -> Runtime variables and secrets)

Store all five of these as **Secrets** (not plain Text variables, so Cloudflare keeps them across deploys and does not nag about syncing `wrangler.jsonc`):

| Secret | What it is |
| --- | --- |
| `DEPLOY_HOOK_URL` | Cloudflare build deploy hook URL for `eddiewelker-com`. |
| `DISCORD_WEBHOOK_URL` | Discord channel webhook URL for ride pings. |
| `STRAVA_VERIFY_TOKEN` | Secret string used during Strava's `GET` webhook handshake (`hub.verify_token`). |
| `STRAVA_SUBSCRIPTION_ID` | Numeric ID Strava assigned when the webhook subscription was created. This proves incoming `POST` requests come from your subscription. |
| `STRAVA_OWNER_ID` | Your numeric Strava athlete ID (the number in `https://www.strava.com/athletes/<id>`). |

**Not needed in Cloudflare:** `STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET`, and `STRAVA_REFRESH_TOKEN`. Those are OAuth credentials for calling Strava's REST API, which this Worker never calls.

If either `STRAVA_SUBSCRIPTION_ID` or `STRAVA_OWNER_ID` is missing, the hardened Worker intentionally returns `500` on `POST` requests (fail closed). Make sure both secrets are saved in Cloudflare before deploying `workers/cloudflare_strava.js`.

## How to find `STRAVA_SUBSCRIPTION_ID` again

Strava moved Standard Tier API access to subscriber-only, so querying `GET https://www.strava.com/api/v3/push_subscriptions` returns `403 Application Status: Inactive` on free accounts even while existing push subscriptions continue delivering webhooks.

If you ever need to read `subscription_id` without Strava's API:
1. In Cloudflare on `strava-webhook-bridge`, enable **Observability** (turn on Logs, Include Invocation logs, and Persist logs to the Workers dashboard).
2. Temporarily add one log line right after `const data = await request.json();` in the live Worker:
   ```js
   console.log('strava_meta', {
     subscription_id: data.subscription_id,
     owner_id: data.owner_id,
   });
   ```
3. Create any Strava activity (a walk or quick manual test activity will trigger it).
4. Read `subscription_id` from Cloudflare **Observability**, save it as `STRAVA_SUBSCRIPTION_ID`, and paste the hardened `workers/cloudflare_strava.js` back into **`</> Edit code`**.

## Backup plan if Strava ever shuts off free webhooks

Your cycling stats already come from **Intervals.icu** (`scripts/cycling-fetch.mjs`), so the site itself does not depend on Strava. If Strava ever stops sending webhook events to free accounts, replace this trigger with one of two free Intervals.icu options:
- **Intervals.icu `ACTIVITY_UPLOADED` webhook:** Instant and free, as long as rides sync straight from Garmin Connect to Intervals.icu (Intervals.icu cannot emit webhooks for activities imported from Strava).
- **Cloudflare Cron poller (every 5 minutes):** Same pattern as `plex-ratings-poller`. Polls Intervals.icu using `INTERVALS_API_KEY`, stores the last seen activity ID in Cloudflare KV, and calls `DEPLOY_HOOK_URL` + `DISCORD_WEBHOOK_URL` when a new activity shows up.

## Tests

Run the unit tests after any edit to the workers:

```bash
npx vitest run tests/cloudflare-strava.test.mjs tests/plex-poller.test.mjs
```

---

## 2. Plex Ratings Poller (`plex-ratings-poller` / `plex_poller.js`)

* **Config:** `wrangler.plex.toml`
* **Trigger:** Cloudflare Cron Trigger (`*/15 * * * *`) polling Plex Cloud (`https://community.plex.tv/api` GraphQL `ratingsV2`).
* **State:** Cloudflare KV namespace `PLEX_RATINGS_KV` storing `last_seen_date` and cached `plex_user_uuid`.
* **Secrets:**
  * `PLEX_TOKEN`
  * `DEPLOY_HOOK_URL`
  * `DISCORD_WEBHOOK_URL` *(or `DISCORD_PLEX_WEBHOOK_URL` to route Plex alerts to a separate Discord channel)*
* **Deploy:**
  ```bash
  npx wrangler deploy --config workers/wrangler.plex.toml
  ```

### Why Plex Uses Polling Instead of Webhooks (Research Notes)

We investigated and live-tested Plex Webhooks (`media.rate`) against `shostakovich` before choosing polling. **Do not try to switch Movies/TV ratings back to Plex Webhooks unless Plex adds Cloud webhooks:**

1. **Plex Webhooks only fire from local Plex Media Server (PMS).**
   * Confirmed via `wrangler tail`: `shostakovich` had `WebHooksEnabled: true`, Lifetime Plex Pass active, and the webhook registered under Plex Account Settings.
   * Playback events (`media.play`, `media.pause`, `media.stop`) and **music** ratings (`media.rate` for `album`) hit `shostakovich` and fired webhooks immediately.
2. **Movie & TV ratings bypass PMS when "Sync My Watch State and Ratings" is enabled.**
   * Tested live by rating both a TV Season (*The Hawk - Season 1*) and a Movie (*The End of Oak Street*).
   * Both ratings landed immediately in Plex Cloud (`community.plex.tv` `ratingsV2`), left `userRating: undefined` on `shostakovich`, and fired **zero** webhooks.
3. **Plex Cloud has no push mechanism for ratings.**
   * `community.plex.tv` exposes no webhooks, no WebSockets, and no RSS feed for ratings (RSS exists only for Watchlists).
   * Disabling "Sync My Watch State and Ratings" would break the Cloud-first multi-server (`shostakovich` + `stravinsky`) + streaming/Discover architecture in `scripts/plex-fetch.mjs`.
   * Major community tools (PlexTraktSync, WatchState, Tautulli) hit the same limitation and fall back to polling for ratings.
4. **How `last_seen_date` handles re-ratings & batching:**
   * Plex sets `date` to `NOW()` whenever you rate *or re-rate* an item, so re-rating the same movie/show still triggers a rebuild and Discord notice.
   * Multiple rating tweaks within a 15-minute window collapse into a single Pages rebuild and one Discord message.
   * The KV watermark prevents boundary misses or double-triggers from cron jitter.
