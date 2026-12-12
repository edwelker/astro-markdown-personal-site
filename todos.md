# Site Backlog (`eddiewelker.com`)

This is the running to-do list for [eddiewelker.com](https://eddiewelker.com). Pick any item below in a new session, follow the steps, and check it off when it ships.

## Useful links and commands

- Live site: [eddiewelker.com](https://eddiewelker.com)
- Monthly digest workflow: [Monthly Ideas Digest on GitHub Actions](https://github.com/edwelker/astro-markdown-personal-site/actions/workflows/ideas-digest.yml)
- Google Search Console: [Performance report](https://search.google.com/search-console?resource_id=sc-domain:eddiewelker.com)
- Google Analytics: [GA4 property 392365637](https://analytics.google.com/analytics/web/#/p392365637/reports/intelligenthome)
- Microsoft Clarity: [Clarity dashboard](https://clarity.microsoft.com/)
- Run the content audit locally: `npm run audit:content`
- Run the ideas digest locally: `npm run ideas`
- Publish a Flickr photo for a post or recipe: `npm run flickr:public -- <flickr-photo-url>`

## Quick content wins

These come straight from the December 2026 content audit and monthly digest. Each one takes 5 to 20 minutes.

### Publish the "How this site is built" post
- [ ] Clean up and publish [how-this-site-is-built.md](src/content/blog/how-this-site-is-built.md).
  1. Run `python3 ~/.gemini/config/skills/writing-style/lint.py src/content/blog/how-this-site-is-built.md`.
  2. Rewrite the bold-label bullet lists under "Build-Time Data Fetching" and "Tests and Guardrails" into plain prose or `###` headings.
  3. Set `draft: false`, update `date`, and commit.
  4. Add a link at the bottom of [wordpress-to-hugo-to-astro.md](src/content/blog/wordpress-to-hugo-to-astro/wordpress-to-hugo-to-astro.md) pointing to the new post.

### Add a cover photo to Onion-Dill Rice
- [x] Give [onion-dill-rice.md](src/content/recipes/onion-dill-rice.md) a `coverPhoto`. It's the only published recipe that `npm run audit:content` flags for missing a photo, so it shows a placeholder icon on [/recipes/](https://eddiewelker.com/recipes/).
  1. Next time you make it, snap a photo and upload it to Flickr.
  2. Run `npm run flickr:public -- <photo-url> --title "Onion-Dill Rice" --tags "food,recipe,rice"`.
  3. Paste the returned `live.staticflickr.com` URL into `coverPhoto` in [onion-dill-rice.md](src/content/recipes/onion-dill-rice.md).

- [ ] Add a 1-line "Cheapest right now: $X.XX at [Station]" summary and `Last updated` timestamp at the top of each `/gas/` region page. Over Nov 12 to Dec 12, the 4 region pages had 2,020 combined impressions at avg positions 8 to 10, but only 7 clicks (0.35% CTR).

### Check why `/music/` lost search traffic
- [x] Look at [/music/](https://eddiewelker.com/music/) (source in [src/pages/music.astro](src/pages/music.astro)). Checked Dec 12: nothing broke; over the prior 60 days its only search query was `sophia jani` (12 impressions), which tapered off after mid-November as recent listening rotated.

## Things to check on a phone and in analytics

- [ ] Test the new mobile recipe layout on your iPhone. Open a recipe like [Instant Pot Chili](https://eddiewelker.com/recipes/instant_pot_chili/) and try the "Keep screen awake" switch, tapping ingredients to check them off, tapping steps to dim them, the floating "Ingredients" drawer while scrolled down, and the `0.5x` / `1x` / `2x` scaler. Template lives in [RecipeItem.astro](src/templates/RecipeItem.astro).
- [ ] Check recipe results in about 30 days (early January 2027). The [Monthly Ideas Digest](https://github.com/edwelker/astro-markdown-personal-site/actions/workflows/ideas-digest.yml) will automatically compare before and after search numbers for every recipe whose `updatedDate` changed on December 5. Leave `frozen_pelmeni.md` and `irish-boxty.md` alone until then. Early 7-day check (Nov 28 to Dec 4 vs. Dec 5 to Dec 11):
  - `/recipes/frozen_pelmeni/`: 53 to 70 impressions (+32%), weighted avg pos 8.5 to 4.2, 9 to 13 queries, 0 clicks.
  - `/recipes/irish-boxty/`: 15 to 27 impressions (+80%), `boxty wedges` 3 to 9 impressions (pos 6.7 to 7.4), broad `boxty` pos 87.5 to 61.6, 0 clicks.
- [x] Verify engagement time in [GA4](https://analytics.google.com/analytics/web/#/p392365637/reports/intelligenthome) looks normal now that Partytown is gone (`trafficheap.cc` referral exclusion is now added). Verified Dec 12: Google organic sessions jumped from 18% engaged (305s) to 45% engaged (1,694s, ~51s/session) over the last 14 days, and Bing/Yahoo/DuckDuckGo stopped reporting 0s.
- [x] Save dated snapshots (for example `ops/analytics/cache/YYYY-MM-DD.json`) in [ops/analytics/fetch.py](ops/analytics/fetch.py) on each fetch so we keep our own historical archive for long-term trends.
- [ ] Do a quick visual check in [Microsoft Clarity](https://clarity.microsoft.com/) (Heatmaps -> `/` -> Scroll and Click tabs) and [GA4](https://analytics.google.com/analytics/web/#/p392365637/reports/intelligenthome) (Traffic acquisition, and Pages and screens) to see what visitors actually click on the homepage.

## Bigger writing ideas

Concrete, specific posts (bike builds, local spots, real engineering migrations, and vetted recipes) tend to reach page 1 on their own.

- [ ] Write 2 or 3 "show, don't tell" engineering posts. Good candidates: scaling or migrating a legacy stack at 5M requests/day, building an internal developer platform across 47 data sources, or engineering hiring and Git/CI training. See [suggestions.md](suggestions.md) for the full list of draft topics and indie directories.

## Site design and feature ideas

- [ ] Reorder the homepage ([src/pages/index.astro](src/pages/index.astro)) so your own writing (Blog, Recipes, Highlights) sits above the fold ahead of outbound feeds (Flickr, Cycling, Music, Media).
- [ ] Make one rotating Highlights card for recent work or writing, or let any item be pinned as a highlight (if you want custom notes on pins, store them in a separate data file or table).
- [ ] Add a small daily activity sparkline to the homepage, since it already works like a `/now` page.
- [ ] Optional `MusicStats.astro` album layout alternative: featured #1 album (`80px` cover with corner play-count pill) above compact `36px` #2 and #3 rows (evaluated as Variant A in Dec 2026; currently using uniform `48px` cover rows).
- [ ] Consider applying the `MusicStats.astro` refactors and visual patterns from [DESIGN.md](DESIGN.md) (shared `music-stats.ts` helpers, daily top artist + top album, clean `48px` album rows, `no-underline` lists, 50/50 grid alignment) to the full `/music/` page ([src/pages/music.astro](src/pages/music.astro)).
- [ ] Refresh the [/about/](https://eddiewelker.com/about/) page (both about you and about how the site works).
- [ ] Build a dedicated photo gallery page.
- [ ] Export and visualize your Concert Archives history.
- [ ] Add a Wandrer integration to the cycling section.
- [ ] Look into cross-posting new posts or photos to Instagram and other platforms.
- [ ] Refactor CSS to drop Tailwind if you decide to simplify styling later.

## Build speed and Astro plugins

- [ ] Set up Cloudflare Workers Builds failure notifications (Discord webhook or email via Cloudflare Dashboard -> Notifications -> Workers Builds) so failed deploys alert you right away instead of failing silently.
- [ ] Speed up Cloudflare deploys by 15 to 18 seconds. Right now `npm run build` runs `npm run fetch` on every deploy even though [rebuild.yml](.github/workflows/rebuild.yml) already refreshes `src/data/cache/` every 6 hours. Decide if you want prod builds to read from the cache instead.
- [ ] Add a plain-text [`src/pages/llms.txt.ts`](https://llmstxt.org/) endpoint so AI tools can read your site cleanly (excluding drafts and `/dash/`). Zero dependencies.
- [ ] Add [rehype-autolink-headings](https://github.com/rehypejs/rehype-autolink-headings) and [rehype-external-links](https://github.com/rehypejs/rehype-external-links) in [astro.config.mjs](astro.config.mjs) for clickable heading anchors and safe external links.
- [ ] Add [astro-expressive-code](https://expressive-code.com/) before publishing your next engineering post so code blocks get titles, line highlights, and a copy button.
- [ ] Add [astro-mermaid](https://github.com/joesaby/astro-mermaid) once you write a post that needs architecture diagrams.

## Cloudflare Dashboard settings

Worker observability (`wrangler.jsonc`) and `/sports` edge caching (`src/middleware.ts`) are in git. These zone-level settings are configured in the Cloudflare Dashboard:

- [x] Add a WAF rate-limiting rule for `POST /api/matrix` (Security -> WAF -> Rate limiting rules: 10 requests per 10 seconds per IP -> Block) to protect the `ORS_API_KEY` quota.
- [x] Verify **Browser Cache TTL** is set to **Respect Existing Headers** (Caching -> Configuration) and turn on **Smart Tiered Cache** (Caching -> Tiered Cache).
- [x] Verify SSL/TLS mode is **Full (strict)**, and turn on **Always Use HTTPS** and **HSTS** (6-month max-age, SSL/TLS -> Edge Certificates).
- [x] **Bot Fight Mode** enabled (Security -> Bots). Note: challenges `curl` and some automated bots with `403 cf-mitigated: challenge`; disable here if RSS readers or prod link checks get blocked.

## Long-term publishing pipeline idea

A rough sketch of the automated pipeline to grow toward over time:

1. Write in MDX, validate structured data with `schema-dts`, and generate preview cards with `astro-og-canvas`.
2. Build with `astro build` and verify internal links with `astro-link-check` (or `lychee`).
3. Audit in GitHub Actions with Lighthouse CI and Axe-core so accessibility or speed regressions fail the build.
4. Deploy to Cloudflare Workers and ping IndexNow and WebSub.
5. Monitor behavior in [Clarity](https://clarity.microsoft.com/) and backlink health in Ahrefs.
