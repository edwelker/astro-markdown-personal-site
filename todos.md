# Backlog (`eddiewelker.com`)

Ongoing backlog for site features, content updates, and maintenance. Use this file consistently across sessions to track open todos and mark items done.

## Content & Recipes (From Audits & Monthly Digest)

- [ ] **Publish `src/content/blog/how-this-site-is-built.md`:** Clean up the bold-label bullet lists under "Build-Time Data Fetching" and "Tests and Guardrails" with `lint.py`, publish when ready, and link to it from the bottom of `src/content/blog/wordpress-to-hugo-to-astro/wordpress-to-hugo-to-astro.md`.
- [ ] **Add `coverPhoto` to `src/content/recipes/onion-dill-rice.md`:** Only published recipe currently flagged by `npm run audit:content` for a missing photo.
- [ ] **Add starting amounts to `src/content/recipes/szechuan-noodles.md`:** Give rough amounts for chili oil, five spice, and noodles so someone else can cook it from scratch.
- [ ] **Improve titles and descriptions for high-rank, low-click recipes:**
  - `src/content/recipes/frozen_pelmeni.md` (consider a clearer search title like "How to Cook Frozen Pelmeni (Boil or Pan-Fry)")
  - `src/content/recipes/no-knead-dutch-oven-bread.md`
  - `src/content/recipes/instant_pot_chili.md`
- [ ] **Nudge `src/content/recipes/irish-boxty.md` onto page 1:** Mention "boxty wedges" naturally in the intro or a heading.
- [ ] **Check `/music/` search drop:** Dropped 62.5% in Google appearances over the last 28 days; check if anything is stale or broken.
- [ ] **Medium-term writing:** 2-3 "show, don't tell" technical posts (e.g., scaling/migrating a legacy stack at 5M req/day, building an IDP across 47 data sources, engineering hiring / Git & CI training). Concrete, specific posts (bike gear/builds, local spots, real engineering migrations, and refined recipes) naturally reach page 1.

## Site Features & Design

- [ ] **Test new mobile recipe UX on a real phone:** Check Wake Lock toggle, checkable ingredients/steps, sticky Ingredients drawer, and `0.5x/1x/2x` scaler in `src/templates/RecipeItem.astro`.
- [ ] **Homepage layout:** Consider reordering the homepage so on-site content (Blog, Recipes, Highlights) appears above the fold ahead of outbound activity feeds (Flickr, Cycling, Music, Media).
- [ ] **Rotating Highlights card:** Consider using one rotating `Highlights` card for recent work/writing, or allow anything to be pinnable as a highlight (separate table if comments are wanted).
- [ ] **Homepage sparkline:** Homepage is basically a `/now` page; consider a small kitty-like sparkline for activity per day over time.
- [ ] **About me / about site** updates.
- [ ] **Create a photo gallery.**
- [ ] **Concert Archives** export and visualization.
- [ ] **Wandrer** integration.
- [ ] **Cross-posting:** Post to Instagram and other places?
- [ ] **Refactor CSS** to remove Tailwind.

## Infrastructure, Plugins & Build

- [ ] **Faster prod deploys:** Consider having `npm run build` hydrate from `src/data/cache/` instead of re-running `npm run fetch` on Cloudflare (`rebuild.yml` already fetches every 6h; saves ~15-18s per deploy).
- [ ] **Plugin candidates:**
  - `src/pages/llms.txt.ts` (zero-dep native endpoint for AI assistants, excluding drafts/dash)
  - `rehype-autolink-headings` + `rehype-external-links` (clickable heading anchors + safe external markdown links)
  - `astro-expressive-code` (upgraded code blocks with titles, highlights, and copy button for engineering posts)
  - `astro-og-canvas` (per-post/recipe dynamic OG cards; needs `canvaskit-wasm` + `cacheDir: './node_modules/.astro/astro-og-canvas'`)
  - `astro-mermaid` (defer until writing a post with architecture diagrams)

## Analytics & Periodic Checks

- [ ] **Post-refresh check (~30 days):** Review the next Monthly Ideas Digest to see if the updated recipes lifted clicks or rank.
- [ ] **GA4 cleanup:** Validate GA4 engagement time after removing Partytown and add a `trafficheap.cc` filter in the GA4 UI.
- [ ] **Periodic analytics check:** Clarity (Heatmaps -> `/` -> Scroll & Click tabs) and GA4 (Reports -> Acquisition -> Traffic acquisition, and Engagement -> Pages and screens).

## Reference Pipeline Idea

- **Code:** Write in MDX -> `schema-dts` validates data -> `astro-og-canvas` makes images.
- **Build:** `astro build` runs -> `astro-link-check` validates internal paths.
- **Audit:** GitHub Action runs Lighthouse CI & Axe-core -> fails if quality drops.
- **Deploy:** Push to host -> script triggers IndexNow & WebSub.
- **Monitor:** Check Clarity for user behavior & Ahrefs for backlink health.
