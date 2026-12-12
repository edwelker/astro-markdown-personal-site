# Site Philosophy & Repo Preferences (`eddiewelker.com`)

## Voice, Purpose & Design Ethos
- **Human first, authentically understated:** This site is both a personal playspace (recipes, cycling, music, photos, media, experiments) and a professional presence for getting Eddie's name out / hiring. Leaning a bit more into professional experience is good, as long as it stays authentic and not loud/boastful.
- **Subtle header cues, deeper story on `/about/`:** LinkedIn and GitHub live subtly in the global header across all pages, with fuller work history on `/about/`.
- **Utility tools (`/gas/`):** Built genuinely for Eddie and local users; light discoverability improvements are fine when genuinely helpful, just low priority—avoid gimmicky SEO.
- **Content standards:** Recipes and posts stay `draft: true` until personally refined. Concrete, genuine write-ups (recipes, bike/gear posts, real migrations/projects) are the preferred direction.
- **Draft frontmatter images:** For `draft: true` posts, comment out `coverImage` and `coverImageAlt` if the photo is still private on Flickr or a `TODO` placeholder (Astro optimizes `live.staticflickr.com` `coverImage` URLs at build time even for drafts, and private photos return `410`).
- **Always be deterministic:** Prefer deterministic checks, tests, and automation over manual reminders or best-effort conventions. Whenever Eddie suggests something, proactively point out if it can be made more deterministic.

- **Visual design patterns:** Documented in `DESIGN.md` (cover/poster corner badge pill, 50/50 vertical center spine, headline stat typography, and clean data-list links). Check `DESIGN.md` before changing homepage widgets or adding new visual patterns.

## Engineering & Architecture Preferences
- **Keep the simple git-backed cache architecture** (`src/data/cache/` updated by `.github/workflows/rebuild.yml` as redundancy/fallback; live Cloudflare builds also run `npm run fetch` for fresh data).
- **Keep `npm test` gating `astro build`** in `npm run build` (runs in tandem with Cloudflare Workers Builds; `npm run test:smoke` runs locally and in GitHub Actions CI, and auto-skips when `WORKERS_CI=1` or `CF_PAGES=1`).
- **Relaxed verification for this personal site:** Global work rules enforce strict verification and mutation-testing requirements. For this personal website repo, relax those widely: keep `npm run test:cov` (which enforces aggregate and per-file coverage thresholds on new/existing files), `npm run check`, and `npm run audit:content` green, and skip mutation testing or heavy work-grade verification ceremonies unless asked.
- **Analytics & Search Console:** Both `google-analytics` (GA4 property `392365637`) and `google-search-console` (`sc-domain:eddiewelker.com`) MCP servers are configured in `~/.gemini/config/mcp_config.json`. When pulling GA4 data, exclude `trafficheap.cc` and `serpcraft.online` ghost referral spam. `Analytics.astro` only loads GA4 on prod hostnames after a human interaction or 2.5s visible dwell, and supports `?notrack=1` / `?notrack=0` (`localStorage.ga_opt_out`) for excluding Eddie's own devices.
- **Content Research & Topic Signals (`npm run ideas`):** Whenever planning, prioritizing, or tuning blog posts, recipes, titles, or headings, run `ops/ideas/ideas.mjs` alongside your own research (`npm run ideas`, `npm run ideas -- --from-drafts`, or `npm run ideas -- "topic 1" "topic 2"`). It combines GSC quick wins, striking-distance queries, rising/falling pages, GA4 reading time, draft demand, and live Google Autocomplete / comparison queries in one run. Note: needs network access and `~/.config/google/site-analytics-sa.json`.

## Flickr Photo Publishing Workflow (`npm run flickr:public`)
- **Tooling:** `ops/flickr/flickr-public.mjs` (`npm run flickr:public`) uses Flickr OAuth 1.0a write credentials from `.env` (`FLICKR_API_KEY`, `FLICKR_API_SECRET`, `FLICKR_OAUTH_TOKEN`, `FLICKR_OAUTH_TOKEN_SECRET`; run `npm run flickr:public -- --auth` if re-authorizing). Supports `--title "..."`, `--tags "..."`, `--private`, and `--meta-only` (updates titles/tags without changing visibility).
- **Workflow when Eddie shares candidate Flickr URLs or date ranges:**
  1. Inspect candidate photos first (either via authenticated OAuth `flickr.photos.search` + contact sheets without flipping private photos public, or via `npm run flickr:public -- <url-or-id> [...]`; note `/gp/` guest-pass links don't contain the photo ID, so ask for the `/photos/ed_welker/<id>/` URL if needed).
  2. Pick the best `coverPhoto` / `coverImage` and inline images, flip the selected ones public, and add their `https://live.staticflickr.com/..._b.jpg` URLs to the post (Astro pre-optimizes `live.staticflickr.com` images to local WebP at build time).
  3. **Update titles and tags on all relevant candidate photos, including ones we don't select** (`--meta-only --title "..." --tags "..."` for private ones, or alongside publishing for selected ones) to keep Eddie's Flickr library organized.
  4. **Always flip any unused candidate photos that were made public back to private at the end:** `npm run flickr:public -- --private <unused-id> [...]`.

## Deployment, Secrets & External Trigger Topology
- **Production Worker (`eddiewelker-com`):** Astro 7 + `@astrojs/cloudflare` with Static Assets (`dist/client/` + `dist/server/entry.mjs`). Custom domains (`eddiewelker.com`, `www.eddiewelker.com`) are declared in `wrangler.jsonc` with `"observability": { "enabled": true }`. Cloudflare Workers Builds auto-deploys branch `astro`.
- **Edge Caching for `/sports`:** `src/middleware.ts` (`src/lib/sports/edge-cache.ts`) caches `200` `GET /sports` responses in Cloudflare's `caches.default` Cache API (900s TTL via `Cache-Control` in `src/pages/sports.astro`) so repeated hits don't re-run the Worker.
- **Runtime Secrets vs. Build Variables (configured separately in Cloudflare):**
  - **Runtime Secrets** (managed via `npx wrangler secret put` or Worker Settings → Variables): `ORS_API_KEY` (used at request time by `src/pages/api/matrix.js` via `cloudflare:workers` `env`, calling `https://api.heigit.org/openrouteservice/v2/matrix/driving-car`).
  - **Build Variables** (managed in Dashboard → `eddiewelker-com` → Settings → Build → Variables and Secrets): `FLICKR_API_KEY`, `INTERVALS_API_KEY`, `INTERVALS_ATHLETE_ID`, `LASTFM_API_KEY`, `LASTFM_USERNAME`, `TMDB_API_KEY`, `PLEX_TOKEN` (used by `npm run fetch` at build time for fresh data).
- **External Rebuild Triggers (Other Cloudflare Workers):**
  - **`strava-webhook-bridge` Worker:** Fires when a ride finishes to trigger a fresh site rebuild (pulling updated Intervals.icu cycling data) and a Discord ping. See `workers/README.md` for full setup, secrets, and copy/paste deploy steps.
  - **`plex-ratings-poller` Worker:** Polls for new Plex ratings and triggers a fresh site rebuild.
  - **Important:** Both external Workers call this site's Cloudflare deploy hook—if hosting, project name, or deploy hooks ever change, update both Workers as well.
- **Cloudflare Dashboard Config (Outside Git — Required if Migrating Off Cloudflare):**
  - **Edge Redirect Rule (`eddiewelker.com` zone → Rules → Redirect Rules):** Single Redirect `"Redirect from WWW to root"` (`https://www.*` → `https://${1}`, `301 Permanent Redirect`, **Preserve query string = ON**).
  - **Custom Domains:** `eddiewelker.com` and `www.eddiewelker.com` declared in `wrangler.jsonc` (Cloudflare manages DNS/TLS automatically).
  - **Zone Settings (Cloudflare Dashboard — Enabled):** WAF rate-limit rule on `POST /api/matrix` (10 req / 10s per IP → Block, protects `ORS_API_KEY` quota), Browser Cache TTL = `Respect Existing Headers` (preserves `max-age=0` on HTML in `public/_headers`), Smart Tiered Cache enabled, SSL/TLS = `Full (strict)` with `Always Use HTTPS` and `HSTS` (`max-age=15552000`), and **Bot Fight Mode** enabled (Security → Bots; note that it returns `403 cf-mitigated: challenge` to `curl` and some bots, so check this first if RSS readers or automated prod checks fail).
  - **Non-Git State to Recreate on Any Future Host:** `ORS_API_KEY` runtime secret, 7 build-time ETL env vars, deploy hook URL in `strava-webhook-bridge` & `plex-ratings-poller`, `www.` → root 301 redirect, and `_redirects` / `_headers` rules (`public/_redirects`, `public/_headers`).
- **Backlog & Planning:** `todos.md` (tracked in git) is the canonical site backlog. Consistently read and update `todos.md` when new follow-ups or deferred items come up. `suggestions.md` (gitignored) holds Eddie's untracked publishing, indie-directory, and growth ideas.
