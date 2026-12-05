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
- [ ] Give [onion-dill-rice.md](src/content/recipes/onion-dill-rice.md) a `coverPhoto`. It's the only published recipe that `npm run audit:content` flags for missing a photo, so it shows a placeholder icon on [/recipes/](https://eddiewelker.com/recipes/).
  1. Next time you make it, snap a photo and upload it to Flickr.
  2. Run `npm run flickr:public -- <photo-url> --title "Onion-Dill Rice" --tags "food,recipe,rice"`.
  3. Paste the returned `live.staticflickr.com` URL into `coverPhoto` in [onion-dill-rice.md](src/content/recipes/onion-dill-rice.md).

### Add starting amounts to Szechuan Noodles
- [ ] Add rough starting amounts for chili oil, five spice, and noodles in [szechuan-noodles.md](src/content/recipes/szechuan-noodles.md) ([live page](https://eddiewelker.com/recipes/szechuan-noodles/)). Right now a reader can't easily cook it from scratch without guessing.

### Rewrite titles and descriptions on three recipes that rank well but get few clicks
Google already shows these near the top of page 1, but people scroll past them. Sharper titles and descriptions make them easier to pick.

- [ ] [frozen_pelmeni.md](src/content/recipes/frozen_pelmeni.md) ([live page](https://eddiewelker.com/recipes/frozen_pelmeni/)): Shown 183 times on Google at spot #5, with only 3 clicks. Try a clearer title like "How to Cook Frozen Pelmeni (Boil or Pan-Fry)" and a description that mentions the 10-minute cook time.
- [ ] [no-knead-dutch-oven-bread.md](src/content/recipes/no-knead-dutch-oven-bread.md) ([live page](https://eddiewelker.com/recipes/no-knead-dutch-oven-bread/)): Shown 80 times at spot #4, with 1 click. Make the title and description mention the overnight rise and Dutch oven crust.
- [ ] [instant_pot_chili.md](src/content/recipes/instant_pot_chili.md) ([live page](https://eddiewelker.com/recipes/instant_pot_chili/)): Shown 42 times at spot #4, with 0 clicks (yet people who do land on it stay for 17 minutes). Make the description sound more inviting.

### Nudge Irish Boxty onto page 1
- [ ] Edit [irish-boxty.md](src/content/recipes/irish-boxty.md) ([live page](https://eddiewelker.com/recipes/irish-boxty/)). Google shows it at spot #10 for "boxty wedges" (70 appearances, 0 clicks). Work the phrase "boxty wedges" naturally into the intro or a subheading.

### Check why `/music/` lost search traffic
- [ ] Look at [/music/](https://eddiewelker.com/music/) (source in [src/pages/music.astro](src/pages/music.astro)). Google appearances dropped from 40 to 15 over the last 28 days (-62.5%). Open the [Search Console Performance report](https://search.google.com/search-console?resource_id=sc-domain:eddiewelker.com), filter by `/music/`, and check whether the page broke, lost Last.fm data, or just cooled off seasonally.

## Things to check on a phone and in analytics

- [ ] Test the new mobile recipe layout on your iPhone. Open a recipe like [Instant Pot Chili](https://eddiewelker.com/recipes/instant_pot_chili/) and try the "Keep screen awake" switch, tapping ingredients to check them off, tapping steps to dim them, the floating "Ingredients" drawer while scrolled down, and the `0.5x` / `1x` / `2x` scaler. Template lives in [RecipeItem.astro](src/templates/RecipeItem.astro).
- [ ] Check recipe results in about 30 days (early January 2027). The [Monthly Ideas Digest](https://github.com/edwelker/astro-markdown-personal-site/actions/workflows/ideas-digest.yml) will automatically compare before and after search numbers for every recipe whose `updatedDate` changed on December 5.
- [ ] Clean up Google Analytics. Open [GA4](https://analytics.google.com/analytics/web/#/p392365637/reports/intelligenthome), verify engagement time looks normal now that Partytown is gone, and add a referral exclusion for `trafficheap.cc` under Admin -> Data Streams -> Configure tag settings -> List unwanted referrals.
- [ ] Do a quick visual check in [Microsoft Clarity](https://clarity.microsoft.com/) (Heatmaps -> `/` -> Scroll and Click tabs) and [GA4](https://analytics.google.com/analytics/web/#/p392365637/reports/intelligenthome) (Traffic acquisition, and Pages and screens) to see what visitors actually click on the homepage.

## Bigger writing ideas

Concrete, specific posts (bike builds, local spots, real engineering migrations, and vetted recipes) tend to reach page 1 on their own.

- [ ] Write 2 or 3 "show, don't tell" engineering posts. Good candidates: scaling or migrating a legacy stack at 5M requests/day, building an internal developer platform across 47 data sources, or engineering hiring and Git/CI training. See [suggestions.md](suggestions.md) for the full list of draft topics and indie directories.

## Site design and feature ideas

- [ ] Reorder the homepage ([src/pages/index.astro](src/pages/index.astro)) so your own writing (Blog, Recipes, Highlights) sits above the fold ahead of outbound feeds (Flickr, Cycling, Music, Media).
- [ ] Make one rotating Highlights card for recent work or writing, or let any item be pinned as a highlight (if you want custom notes on pins, store them in a separate data file or table).
- [ ] Add a small daily activity sparkline to the homepage, since it already works like a `/now` page.
- [ ] Refresh the [/about/](https://eddiewelker.com/about/) page (both about you and about how the site works).
- [ ] Build a dedicated photo gallery page.
- [ ] Export and visualize your Concert Archives history.
- [ ] Add a Wandrer integration to the cycling section.
- [ ] Look into cross-posting new posts or photos to Instagram and other platforms.
- [ ] Refactor CSS to drop Tailwind if you decide to simplify styling later.

## Build speed and Astro plugins

- [ ] Speed up Cloudflare deploys by 15 to 18 seconds. Right now `npm run build` runs `npm run fetch` on every deploy even though [rebuild.yml](.github/workflows/rebuild.yml) already refreshes `src/data/cache/` every 6 hours. Decide if you want prod builds to read from the cache instead.
- [ ] Add a plain-text [`src/pages/llms.txt.ts`](https://llmstxt.org/) endpoint so AI tools can read your site cleanly (excluding drafts and `/dash/`). Zero dependencies.
- [ ] Add [rehype-autolink-headings](https://github.com/rehypejs/rehype-autolink-headings) and [rehype-external-links](https://github.com/rehypejs/rehype-external-links) in [astro.config.mjs](astro.config.mjs) for clickable heading anchors and safe external links.
- [ ] Add [astro-expressive-code](https://expressive-code.com/) before publishing your next engineering post so code blocks get titles, line highlights, and a copy button.
- [ ] Add [astro-og-canvas](https://github.com/delucis/astro-og-canvas) to generate per-post and per-recipe social preview cards automatically (needs `canvaskit-wasm` and `cacheDir: './node_modules/.astro/astro-og-canvas'`).
- [ ] Add [astro-mermaid](https://github.com/joesaby/astro-mermaid) once you write a post that needs architecture diagrams.

## Long-term publishing pipeline idea

A rough sketch of the automated pipeline to grow toward over time:

1. Write in MDX, validate structured data with `schema-dts`, and generate preview cards with `astro-og-canvas`.
2. Build with `astro build` and verify internal links with `astro-link-check` (or `lychee`).
3. Audit in GitHub Actions with Lighthouse CI and Axe-core so accessibility or speed regressions fail the build.
4. Deploy to Cloudflare Workers and ping IndexNow and WebSub.
5. Monitor behavior in [Clarity](https://clarity.microsoft.com/) and backlink health in Ahrefs.
