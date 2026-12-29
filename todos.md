# Site Backlog (`eddiewelker.com`)

This is the running to-do list for [eddiewelker.com](https://eddiewelker.com). Pick any item below in a new session, follow the steps, and check it off when it ships.

## Useful links and commands

- Live site: [eddiewelker.com](https://eddiewelker.com)
- Monthly digest workflow: [Monthly Ideas Digest on GitHub Actions](https://github.com/edwelker/astro-markdown-personal-site/actions/workflows/ideas-digest.yml)
- Google Search Console: [Performance report](https://search.google.com/search-console?resource_id=sc-domain:eddiewelker.com)
- Google Analytics: [GA4 property 392365637](https://analytics.google.com/analytics/web/#/p392365637/reports/intelligenthome) (Explore data starts Oct 5, 2026 because 14-month event retention was enabled Dec 5, 2026; use Standard Reports like Acquisition -> Traffic acquisition for 12-month history, and full-match regex `.*(github|linkedin|lnkd\.in|greenhouse|ashby|lever).*` in Explore vs. partially matches regex in Standard Reports)
- Microsoft Clarity: [Clarity dashboard](https://clarity.microsoft.com/)
- Run the content audit locally: `npm run audit:content`
- Run the ideas digest locally: `npm run ideas`
- Publish a Flickr photo for a post or recipe: `npm run flickr:public -- <flickr-photo-url>`

## Quick content wins

These come straight from the December 2026 content audit and monthly digest. Each one takes 5 to 20 minutes.

### Publish the "How this site is built" post
- [ ] Publish [how-this-site-is-built.md](src/content/blog/how-this-site-is-built.md) (already clean under `npm run audit:content` and `lint.py`).
  1. Set `draft: false`, update `date`, and commit.
  2. Add a link at the bottom of [wordpress-to-hugo-to-astro.md](src/content/blog/wordpress-to-hugo-to-astro/wordpress-to-hugo-to-astro.md) pointing to the new post.

- [x] Add a 1-line "Cheapest right now: $X.XX at [Station]" summary and `Last updated` timestamp at the top of each `/gas/` region page ([GasRegionItem.astro](src/templates/GasRegionItem.astro)). Over Nov 12 to Dec 12, the 4 region pages had 2,020 combined impressions at avg positions 8 to 10, but only 7 clicks (0.35% CTR).

## Things to check on a phone and in analytics

- [ ] Check recipe results in about 30 days (early January 2027). The [Monthly Ideas Digest](https://github.com/edwelker/astro-markdown-personal-site/actions/workflows/ideas-digest.yml) will automatically compare before and after search numbers for every recipe whose `updatedDate` changed on December 5. Leave `frozen_pelmeni.md` and `irish-boxty.md` alone until then. Early 7-day check (Nov 28 to Dec 4 vs. Dec 5 to Dec 11):
  - `/recipes/frozen_pelmeni/`: 53 to 70 impressions (+32%), weighted avg pos 8.5 to 4.2, 9 to 13 queries, 0 clicks.
  - `/recipes/irish-boxty/`: 15 to 27 impressions (+80%), `boxty wedges` 3 to 9 impressions (pos 6.7 to 7.4), broad `boxty` pos 87.5 to 61.6, 0 clicks.
- [ ] Check December 12 content and `/gas/` updates after January 9, 2027 (compare 28-day pre window Nov 14 to Dec 11 against post window Dec 13 to Jan 9; leave these pages alone until Jan 10 so the comparison stays clean). All 7 pages are logged in [tracked-refreshes.json](ops/ideas/tracked-refreshes.json) (and the 3 recipes also have `updatedDate: 2026-12-12`), so both `npm run stats` and [Monthly Ideas Digest](https://github.com/edwelker/astro-markdown-personal-site/actions/workflows/ideas-digest.yml) / `npm run ideas` calculate their before/after deltas automatically. Baselines (Nov 14 to Dec 11, 2026):
  - `/recipes/instant_pot_chili/`: 1 click, 59 impressions, 1.69% CTR, avg pos 8.5 (retitled for dried beans / no soak, added notes, corn at end).
  - `/recipes/pressure_cooker_pulled_pork/`: 0 clicks, 1 impression, 0% CTR, avg pos 8.0 (added Instant Pot cook-time and sandwich notes).
  - `/recipes/tofu_or_chicken_and_broccoli/`: 0 clicks, 4 impressions, 0% CTR, avg pos 17.0 (retitled to stir-fry, added sauce and 0-min broccoli notes).
  - `/gas/columbia_md/`: 1 click, 301 impressions, 0.33% CTR, avg pos 8.1.
  - `/gas/frederick_md/`: 2 clicks, 547 impressions, 0.37% CTR, avg pos 9.8.
  - `/gas/long_island/`: 1 click, 402 impressions, 0.25% CTR, avg pos 9.6.
  - `/gas/western_ma/`: 3 clicks, 701 impressions, 0.43% CTR, avg pos 10.2.
  - Combined `/gas/` baseline: 7 clicks, 1,951 impressions, 0.36% CTR (added cheapest station summary, `Last updated` timestamp, and price-led meta description).
- [ ] Check December 14 All-City Space Horse update after January 11, 2027 (compare 28-day pre window Nov 16 to Dec 13 against post window Dec 15 to Jan 11; leave `all_city_space_horse.md` alone until Jan 12 so the comparison stays clean). Logged in [tracked-refreshes.json](ops/ideas/tracked-refreshes.json).
  - `/blog/2025/12/05/all_city_space_horse/`: 1 click, 50 impressions, 2.0% CTR, avg pos 11.5 (added tire clearance stats, sizing/fit notes vs. Surly Straggler, and loaded front-rack/Arkel frame bag setup).
- [ ] Check December 16 site-wide recipe structured data fix (`6de55b4`, `bf046e6`) after January 13, 2027 (compare 28-day pre window Nov 18 to Dec 15 against post window Dec 17 to Jan 13). Logged in [tracked-refreshes.json](ops/ideas/tracked-refreshes.json) with `"match": "prefix"` so both `npm run stats` and `npm run ideas` aggregate all `/recipes/*` pages automatically.
  - `/recipes/*` combined baseline (15 pages): 28 clicks, 888 impressions, 3.15% CTR, weighted avg pos 9.3 (added missing `nutrition` frontmatter without bumping recipe `updatedDate`, emitted `HowToStep.name` + `#step-N` URLs, forced fresh Astro content builds, and enabled Adobe structured-data warning checks).
  - Dec 24, 2026: requested re-indexing in GSC URL Inspection for the 3 older recipes not yet recrawled since Nov 19 to Dec 1 (`/recipes/onion-dill-rice/` with stale `Missing field "image"` error, `/recipes/relatively-quick-pizza-from-scratch/`, and `/recipes/pressure_cooker_pulled_pork/`). Confirm all 15 show clean in GSC > Recipes after recrawl.
- [ ] Check December 18 blog/recipe image SEO + Bassi Rachel update after January 15, 2027 (compare 28-day pre window Nov 20 to Dec 17 against post window Dec 19 to Jan 15; leave `bassi_rachel.md` alone until Jan 16 so the comparison stays clean). Logged in [tracked-refreshes.json](ops/ideas/tracked-refreshes.json).
  - `/blog/2026/11/28/bassi_rachel/`: 0 clicks, 27 impressions, 0% CTR, avg pos 9.2 (reworded remaining `$10` mention in intro to stop accidental Product price snippet, plus cover-photo OG/schema alignment).
  - `/blog/*` combined baseline (48 pages): 4 clicks, 930 impressions, 0.43% CTR, weighted avg pos 30.9 (first-party cover photos for `og:image`/`twitter:image`/JSON-LD on blog posts and recipes, `og:type="article"` with `article:*` tags on blog posts, and site-wide `max-image-preview:large`).
- [ ] Check December 20 2014 Corned Beef blog post update after January 17, 2027 (compare 28-day pre window Nov 22 to Dec 19 against post window Dec 21 to Jan 17; leave `st-patricks-day-corned-beef-and-cabbage-irish-soda-bread.md` alone until Jan 18 so the comparison stays clean). Logged in [tracked-refreshes.json](ops/ideas/tracked-refreshes.json).
  - `/blog/2014/03/16/st-patricks-day-corned-beef-and-cabbage-irish-soda-bread/`: 0 clicks, 12 impressions, 0% CTR, avg pos 38.2 (linked to new `/recipes/st-patricks-day-corned-beef-and-cabbage/`, fixed double-apostrophe tag, and reworded `~$10`).
- [ ] Check December 20 `/` and `/about/` clarity update after January 17, 2027 (compare 28-day pre window Nov 22 to Dec 19 against post window Dec 21 to Jan 17; leave `/` intro/meta and `/about/` alone until Jan 18 so the comparison stays clean). Logged in [tracked-refreshes.json](ops/ideas/tracked-refreshes.json).
  - `/`: 3 clicks, 23 impressions, 13.04% CTR, avg pos 14.1 (two-paragraph Staff Software Engineer intro with PubMed scale, updated `HOME.DESCRIPTION`, aligned `Person` JSON-LD).
  - `/about/`: 0 clicks, 20 impressions, 0% CTR, avg pos 21.1 (added employer-free current Staff role line, tightened NCBI paragraph, added public coding-agent/guardrails note, aligned `Person` JSON-LD).
- [ ] Do a quick visual check in [Microsoft Clarity](https://clarity.microsoft.com/) (Heatmaps -> `/` -> Scroll and Click tabs) and [GA4](https://analytics.google.com/analytics/web/#/p392365637/reports/intelligenthome) (Traffic acquisition, and Pages and screens) to see what visitors actually click on the homepage.

## Bigger writing ideas

Concrete, specific posts (bike builds, local spots, real engineering migrations, and vetted recipes) tend to reach page 1 on their own.

- [ ] Write 2 or 3 "show, don't tell" engineering posts. Good candidates: scaling or migrating a legacy stack at 5M requests/day, building an internal developer platform across 47 data sources, or engineering hiring and Git/CI training. See [suggestions.md](suggestions.md) for the full list of draft topics and indie directories.

## Site design and feature ideas

- [ ] Reorder the homepage ([src/pages/index.astro](src/pages/index.astro)) so your own writing (Blog, Recipes, Highlights) sits above the fold ahead of outbound feeds (Flickr, Cycling, Music, Media).
- [ ] Add a picky, curated "Related posts / recipes" block to [BlogPostItem.astro](src/templates/BlogPostItem.astro) and [RecipeItem.astro](src/templates/RecipeItem.astro) (wait until after Jan 15, 2027 so the Dec 16 `/recipes/*` and Dec 18 `/blog/*` tracking windows stay clean).
  - **Curation over auto-matching:** Use explicit `related?: string[]` frontmatter (allowing cross-links between blog posts and recipes) or a tight allowlist of real clusters rather than broad tag overlap. Good clusters: bike builds (`all_city_space_horse` <-> `bassi_rachel`), Fannie Farmer baking/cranberry, Irish cooking (corned beef, soda bread, boxty), Chinese cooking (`panda_gourmet_mar_2025` <-> `szechuan-noodles` / stir-fry), Instant Pot/pressure cooker, and Astro/site migration. Skip broad tags (`programming`, `life`) and dead-end legacy topics (like `microformats` or old IE posts); show nothing on posts without a genuinely strong match.
  - **UI & placement:** 2 to 3 quiet `.data-list` / `.no-underline` rows (`print-hidden`) above `Back to ...`, with year on blog rows and category/time on recipe rows; decide whether to replace chronological `Previous / Next` on recipes.
  - **Guardrails & tracking:** Validate every `related` target in Vitest (no broken paths, self-links, or `draft: true` targets) and add a GA4 click event to see whether readers actually click through.
- [ ] Make one rotating Highlights card for recent work or writing, or let any item be pinned as a highlight (if you want custom notes on pins, store them in a separate data file or table).
- [ ] Review the daily activity sparkline prototype at [/drafts/activity-sparkline/](https://eddiewelker.com/drafts/activity-sparkline/) ([src/pages/drafts/activity-sparkline.astro](src/pages/drafts/activity-sparkline.astro)) and decide whether to place a version on `/` or `/dash/`.
- [ ] Optional `MusicStats.astro` album layout alternative: featured #1 album (`80px` cover with corner play-count pill) above compact `36px` #2 and #3 rows (evaluated as Variant A in Dec 2026; currently using uniform `48px` cover rows).
- [ ] Consider applying the `MusicStats.astro` refactors and visual patterns from [DESIGN.md](DESIGN.md) (shared `music-stats.ts` helpers, daily top artist + top album, clean `48px` album rows, `no-underline` lists, 50/50 grid alignment) to the full `/music/` page ([src/pages/music.astro](src/pages/music.astro)).
- [x] Refresh the [/about/](https://eddiewelker.com/about/) page (both about you and about how the site works).
- [ ] Build a dedicated photo gallery page.
- [ ] Export and visualize your Concert Archives history.
- [ ] Add a Wandrer integration to the cycling section.
- [ ] Look into cross-posting new posts or photos to Instagram and other platforms.
- [x] Refactor CSS to drop Tailwind if you decide to simplify styling later.
- [ ] Add `LISTENBRAINZ_TOKEN` to GitHub Actions Secrets and Cloudflare Dashboard (Build Variables) so 12-month pagination authenticates cleanly, and remove unused `LASTFM_API_KEY` and `LASTFM_USERNAME` secrets from both places.
- [ ] Optional: archive full ListenBrainz listen history (~280k listens) in git using yearly compressed shards (for example `listens-YYYY.ndjson.gz` or `.zst` with compact tuple rows `[ts, artist, album, track, ms]`) so old years never re-commit and the full archive stays around 3 to 7 MB.
- [ ] Clean sister's Taylor Swift listens out of ListenBrainz (via a small `POST /1/delete-listen` script or `elbisaur` on an export), then remove `'taylor swift'` from `EXCLUDED_ARTISTS` in [scripts/music-logic.mjs](scripts/music-logic.mjs) once the account history is clean.

## Build speed and Astro plugins

- [ ] Set up Cloudflare Workers Builds failure notifications (Discord webhook or email via Cloudflare Dashboard -> Notifications -> Workers Builds) so failed deploys alert you right away instead of failing silently.
- [ ] Speed up Cloudflare deploys by 15 to 18 seconds. Right now `npm run build` runs `npm run fetch` on every deploy even though [rebuild.yml](.github/workflows/rebuild.yml) already refreshes `src/data/cache/` every 6 hours. Decide if you want prod builds to read from the cache instead.
- [ ] Add [astro-expressive-code](https://expressive-code.com/) before publishing your next engineering post so code blocks get titles, line highlights, and a copy button.
- [ ] Add [astro-mermaid](https://github.com/joesaby/astro-mermaid) once you write a post that needs architecture diagrams.

## Long-term publishing pipeline ideas

Already shipped: `@astrojs/mdx`, Adobe Structured Data Validator, `astro-og-canvas`, `lychee` link checking, Cloudflare Workers deploys, IndexNow, and Microsoft Clarity. Remaining ideas to add later:

- [x] Add Lighthouse CI in GitHub Actions so SEO, accessibility, best-practices, or speed regressions fail the build (`npm run audit:lighthouse`, `.lighthouserc.json`). (Axe-core remains optional if you ever want deeper a11y checks.)
- [ ] Darken muted gray tokens slightly (`#737373` on `#f5f5f5` is 4.34:1 vs 4.5:1, plus footer/unit grays) to lift Lighthouse Accessibility from ~96 to 100.
- [ ] Add WebSub pings on deploy alongside IndexNow.
- [ ] Monitor backlink health in Ahrefs.
