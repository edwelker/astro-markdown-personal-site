---
title: "How This Site Is Built: Astro, Cloudflare Workers, and Zero-Cost Automation"
date: 2026-11-27T13:25:00
draft: true
description: "How eddiewelker.com runs for $0/month on Astro 7 and Cloudflare Workers, pulling cycling, music, movie, and gas-price data at build time."
slug: "2026/11/27/how-this-site-is-built"
tags: ["Astro", "Cloudflare Workers", "Architecture", "Automation", "Python"]
---

Earlier this year I [moved this site from WordPress to Hugo to Astro](/blog/2026/01/06/wordpress-to-hugo-to-astro/) to get my writing back into plain Markdown and stop paying $130 a year for hosting. Since then, I wanted [the site](https://github.com/edwelker/astro-markdown-personal-site) to show what I'm actually up to (recent bike rides, music, rated movies, photos, and local gas prices) without paying for a database, leaking API keys in the browser, or letting a flaky third-party API break a deploy.

The result runs for $0 a month on Astro 7 and Cloudflare Workers. Most pages are plain static HTML, backed by a few small automations that keep things fresh on their own.

| Where it runs | What it handles |
|---|---|
| Build time | Static pages, API data fetch (with git cache fallback), Flickr WebP image optimization, Open Graph PNG cards, Pagefind search index |
| Request time (Worker) | Live [`/sports/`](/sports/) scores with 15-minute edge caching, and `/api/matrix` drive-time lookups |
| Scheduled (GitHub Actions) | Gas price scraping (4x/day), refreshing the git-backed API cache (every 6 hours), link checking, and a monthly analytics digest |
| Event-driven (Workers) | Strava ride webhooks and Plex rating polling that trigger a fresh deploy |

## Static HTML by default, Workers where it's live

The main site runs on Astro 7 with the Cloudflare adapter (`dist/client/` for static assets plus a Worker bundle for dynamic endpoints). Almost every route is pre-rendered into static HTML ahead of time and served straight from Cloudflare's edge: blog posts, recipes, [`/highlights/`](/highlights/), [`/uses/`](/uses/), [`/media/`](/media/), [`/music/`](/music/), [`/gas/`](/gas/), and the static JSON and RSS feeds listed on [`/api/`](/api/). A `public/_redirects` file preserves old WordPress and Hugo URLs with 301s, while a Cloudflare edge rule redirects `www.` to the root domain.

Only two routes run code on the server when someone visits.

### Live sports at `/sports/`

[`/sports/`](/sports/) pulls live MLB and NBA scores, standings, and trade rumors from ESPN, MLB Trade Rumors, and Hoops Rumors. Cloudflare and the browser cache the rendered page for 15 minutes via `Cache-Control` headers, which keeps it fast and prevents scrapers from hammering either the Worker or those upstream feeds.

### Drive-time matrix at `/api/matrix`

`/api/matrix` powers the "Calculate Driving Times" button on the [`/gas/`](/gas/) region pages. It accepts the visitor's location and station coordinates, then calls OpenRouteService using a server-side `ORS_API_KEY` secret. The endpoint checks the `Origin` and `Referer` headers and limits requests to between 2 and 50 coordinates so nobody can turn it into an open proxy.

## Pulling API data at build time (with a git fallback)

Calling five different APIs in the browser is slow, exposes keys, and breaks whenever an upstream service hiccups. Running a headless CMS or database felt like overkill for a personal site. Instead, `npm run fetch` runs five fetchers concurrently during the build: cycling stats from Intervals.icu, recent listens and charts from ListenBrainz, recent public photos from Flickr, movie and TV ratings from Plex Cloud and TMDB, and regional gas-price CSVs.

All five fetchers share a small `runETL` helper (`scripts/lib-etl.mjs`). Cloudflare holds the API keys as build variables, so every deploy pulls fresh data. A scheduled GitHub Action also runs every 6 hours to refresh the JSON files in `src/data/cache/` and commit any meaningful changes (ignoring volatile `lastUpdated` timestamps). If an upstream API goes down during a deploy, `runETL` logs a warning and falls back to that committed cache instead of breaking the build. To make sure expired tokens do not go unnoticed, the scheduled workflow tracks consecutive failures per ETL in `src/data/cache/etl-status.json` (`{}` when everything is healthy); after 5 straight failures, it flags the run red and sends a Discord alert via `scripts/etl-notify.mjs`. Copying those JSON files into `public/data/` also exposes them as static endpoints under [`/api/`](/api/).

Movie and TV ratings needed one extra trick. Querying a local Plex Media Server directly is brittle because servers sleep, move, or drop deleted files. Instead, the fetcher queries Plex Cloud's GraphQL `ratingsV2` endpoint and merges results into an append-only archive (`historical-ratings.json`) checked into git. Titles rated years ago on Trakt or removed from local drives stay intact forever.

## Local gas prices from a Python sidecar

The [`/gas/`](/gas/) pages track fuel prices around the places I actually drive: Columbia and Frederick in Maryland, Eastern Long Island, and Western Massachusetts.

That data comes from a separate repo, [find_cheap_local_gas](https://github.com/edwelker/find_cheap_local_gas), where Python scripts run on GitHub Actions four times a day to pull and clean station prices into four CSVs. When this site builds, it grabs those CSVs, normalizes station names and discounts, sorts by net price, and bakes them into static pages. Clicking "Calculate Driving Times" in the browser overlays live drive times from `/api/matrix` on top.

## Rebuilding on rides, ratings, and monthly check-ins

A six-hour cron job is fine for most pages, but when I finish a bike ride or rate a movie, I want it on the site right away. Two tiny Cloudflare Workers handle that.

### Strava webhook bridge

When Strava sends a webhook for a finished ride, this Worker posts a short note to my private Discord channel and hits Cloudflare's deploy hook. About a minute later, the updated Intervals.icu mileage and weekly chart are live.

### Plex ratings poller

This Worker checks Plex on a schedule for newly rated movies or shows, posts to the same Discord channel, and triggers the same site rebuild.

Using Discord as an activity log for these Workers has been surprisingly handy. I get an instant ping when a ride or rating kicks off a deploy, without setting up a real monitoring stack.

### Search, digests, and feed syncs

A few other small automations run around the edges. Production deploys on the `astro` branch trigger `astro-indexnow` to ping search engines about updated pages. On the first of every month, a GitHub Action (`ops/ideas/ideas.mjs`) pulls 30-day numbers from Google Search Console and Google Analytics, compares them against unpublished drafts and search trends, and posts a plain-English digest to Discord. Another GitHub Action in my profile repo reads `/rss.xml` and `/highlights.xml` hourly to keep my GitHub profile README current.

## Photos, social cards, and recipe UX

The site leans on build-time tooling to keep pages fast and git history small.

### Flickr photos and WebP optimization

I upload photos to Flickr because I want one archive, not gigabytes of JPEGs checked into git. A small OAuth CLI (`npm run flickr:public`) lets me title, tag, and toggle visibility on candidate photos straight from the terminal. Rather than hotlinking Flickr URLs on blog posts and recipes (which breaks if a photo moves or goes private), Astro downloads `live.staticflickr.com` images at build time and writes self-hosted WebP files with dimensions baked in.

### Generated Open Graph cards and search

Every published blog post and recipe gets a 1200x630 PNG social preview card generated at build time via `astro-og-canvas` and a bundled Inter variable font, so shared links always have a crisp card without designing images by hand. Site search runs completely in the browser with Pagefind, which indexes the built HTML at build time and opens with `/` or `Cmd+K`. No search server, no Algolia account.

### Cooking-friendly recipes and drafts

Because [`/recipes/`](/recipes/) gets used in the kitchen on a phone, the recipe template includes tap-to-check ingredients, tappable steps, `0.5x` / `1x` / `2x` ingredient scaling, a Screen Wake Lock toggle ("Keep screen awake"), and a floating Ingredients drawer when scrolled down into the steps. State saves to `sessionStorage` per recipe.

Draft posts and recipes (`draft: true`) still build as unlisted preview pages marked `noindex` and excluded from navigation, RSS, sitemaps, and Pagefind, gathered on [`/drafts/`](/drafts/) for testing before publishing. Posts that link to Amazon get tagged automatically by a custom Markdown plugin (`src/lib/amazon-affiliate.mjs`) with `rel="sponsored noopener"` and an inline disclosure at the bottom. Analytics uses GA4 only on production hostnames and honors `?notrack=1` and `?notrack=0` via `localStorage` so I don't pollute my own stats.

## Checks before anything ships

`npm run build` runs the whole pipeline in order: fetch data, copy JSON into `public/data/`, run tests, run `astro build`, check the built output, and launch browser smoke tests.

### Unit, schema, and type checks

Vitest runs unit and Zod schema tests covering content frontmatter, data transforms, `/api/matrix` origin and coordinate validation, sports parsing, OG card generation, Amazon affiliate tagging, and slug/routing rules. `astro check` verifies TypeScript and Astro templates, and GitHub Actions CI runs `npm run knip` to flag dead exports or unused files.

### Build artifact and browser smoke tests

Right after `astro build` finishes, a second Vitest pass (`tests/build_artifacts_tests`) inspects `dist/client/` to verify `rss.xml`, `highlights.xml`, `highlights.json`, `sitemap-index.xml` (whose `lastmod` dates come from git commit history), `robots.txt`, `_headers`, `site.webmanifest`, JSON-LD blocks, generated `/open-graph/` PNGs, and every fetched JSON file.

Locally and in GitHub Actions, Playwright then spins up headless Chromium against the built static files (`tests/smoke-test.mjs`). It checks 10 representative routes for HTTP 200 responses, zero JS errors, and zero broken assets, tests the Pagefind search modal, toggles light and dark mode, verifies copy-code buttons on code blocks, and tests `?notrack=1` analytics opt-out. Those browser checks skip automatically inside Cloudflare's build container so deploys stay quick.

### Link checks and content audits

On every push or pull request, GitHub Actions runs `lychee` across the generated HTML (skipping `/drafts/`) and `npm run audit:content` across every post and recipe (published and drafts) for frontmatter completeness, `updatedDate` formatting, qualified kosher salt measurements (Diamond Crystal, Morton, or gram weights), and banned dash characters (with my writing-style linter layered on locally).

## What it costs

Cloudflare Workers, the two helper Workers, GitHub Actions, Pagefind, and all the upstream APIs sit on free tiers. Beyond the domain registration, the whole setup costs $0 a month.
