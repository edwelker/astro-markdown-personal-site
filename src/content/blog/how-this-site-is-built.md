---
title: "How This Site Is Built: Build-Time ETLs, Git Caching, and $0 Hosting"
date: 2026-11-27T13:25:00
draft: true
description: "How eddiewelker.com pulls bike rides, movie ratings, local gas prices, and other live feeds into a static Astro site for $0 a month, without a database."
slug: "2026/11/27/how-this-site-is-built"
tags: ["Astro", "Cloudflare Workers", "Architecture", "Automation", "Python"]
---

Most of [this site](https://github.com/edwelker/astro-markdown-personal-site) is plain static HTML served from Cloudflare's edge, yet it still updates with my bike rides, movie ratings, local gas prices, and a couple of other feeds. After I [moved off WordPress](/blog/2026/01/06/wordpress-to-hugo-to-astro/), I didn't want to go back to babysitting a database or leaking API keys in browser JavaScript. Five small build-time ETL scripts pull fresh data during every Astro 7 build and back it up in git. Everything sits on free tiers, so outside of domain renewal the whole setup costs $0 a month.

## Five build-time ETLs with a git safety net

Every deploy starts with `npm run fetch`, which pulls five external feeds in parallel (like recent bike rides from Intervals.icu and listening charts from ListenBrainz). Cloudflare holds the API tokens as build variables, so a normal deploy ships fresh data.

All five fetchers share one small `runETL` helper (`scripts/lib-etl.mjs`). Every six hours, a GitHub Action refreshes the JSON snapshots in `src/data/cache/`. It strips volatile `lastUpdated` fields before diffing, so git only gets a commit when real data changes. If an upstream API goes down during a deploy, `runETL` logs a warning and falls back to that committed cache instead of breaking the build. Copying those snapshots into `public/data/` also gives me public JSON feeds on [`/api/`](/api/) for free.

Silent fallbacks have an obvious trap: an expired API token can sit broken for weeks while the site happily serves stale cached data. To catch that, the six-hour workflow tracks consecutive failure streaks in `src/data/cache/etl-status.json`. After five straight failures (about a day), it marks the GitHub Action red and posts a Discord alert telling me whether it's a dead token, a rate limit, or an upstream outage.

## Why the Plex feed needed an append-only ledger

Querying my local Plex server for [`/media/`](/media/) falls apart fast. I run two servers (`shostakovich` at home and `stravinsky` on a travel laptop), and laptops sleep. Delete a movie off a hard drive, and Plex drops it. So the fetcher queries Plex Cloud's GraphQL `ratingsV2` endpoint instead, which already combines ratings across both servers and streaming titles.

Even Plex Cloud is still someone else's database. On every build, the script merges fresh cloud ratings into an append-only `historical-ratings.json` archive checked into git. Ratings and dates update in place, but nothing ever gets deleted. That alone kept 18 old Trakt ratings alive after I deleted the original files.

Title drift was the other snag. Trakt calls David Fincher's movie "Se7en" while Plex calls it "Seven", and "Star Wars: Andor" shows up elsewhere as "Andor". Anchoring the merge on immutable IMDb and TMDB IDs instead of title strings fixed the duplicates for good.

## Two tiny Workers turn a static site near-real-time

A six-hour cron job is fine for music charts or Flickr uploads. When I finish a bike ride or rate a movie, waiting six hours feels stale. Two tiny Cloudflare Workers handle those.

When Strava receives a new ride, it sends a webhook to `strava-webhook-bridge`. The Worker verifies my subscription and athlete IDs, posts a quick note to a private Discord channel, and calls Cloudflare's deploy hook. About a minute later, the new ride is live. The site doesn't pull cycling stats from Strava at all (they come from Intervals.icu). Strava is just the doorbell. If Strava ever cuts off free webhooks, I swap the trigger and keep every line of stats code.

I tried the same webhook setup for Plex first, and it failed in a weird way. Live-testing against my home server showed that music ratings fired a local webhook immediately, while movie and TV ratings bypassed the server completely and went straight to Plex Cloud (which has no webhooks). So `plex-ratings-poller` runs on a 15-minute Cloudflare Cron Trigger, checks `ratingsV2`, and saves a `last_seen_date` watermark in Cloudflare KV. If I rate three movies after dinner, they collapse into one rebuild and one Discord message.

Routing both Workers and the ETL alerts to one private Discord channel gives me a live activity log, with no monitoring stack to maintain.

## One Python sidecar and two live routes

My gas tracker on [`/gas/`](/gas/) splits the scraping into a separate repo, [find_cheap_local_gas](https://github.com/edwelker/find_cheap_local_gas). Python scripts run there on GitHub Actions four times a day and write CSVs for the four corridors I actually drive. When this site builds, it pulls those files, sorts stations into a fixed order so git diffs stay quiet, and bakes static HTML tables.

Only two routes on the whole site run server code on request. The "Calculate Driving Times" button on the gas pages posts to `/api/matrix`, which checks the `Origin` and `Referer` headers, caps requests at 50 coordinate pairs so nobody can use it as an open proxy, and calls OpenRouteService with a server-side secret.

The other live route is [`/sports/`](/sports/), which renders MLB and NBA scores and trade rumors on demand. Middleware caches `200` responses in Cloudflare's edge Cache API for 15 minutes so repeat visitors and scrapers don't re-run the Worker or hammer ESPN.

## Build-time assets and checks that catch real mistakes

Photos stay on Flickr so this git repo doesn't bloat with gigabytes of JPEGs, and I title, tag, and publish shots from the terminal with `npm run flickr:public`. Rather than hotlinking Flickr URLs in posts, Astro downloads the `live.staticflickr.com` images at build time and writes self-hosted WebP files. Old posts never rot into broken image links. Site search is build-time too: Pagefind indexes the generated HTML and runs in the browser with no search server.

Every `npm run build` runs unit and schema tests before Astro compiles, then checks the built HTML and feeds right after. Locally and in GitHub Actions, Playwright opens real pages in headless Chromium to verify things like Pagefind search and my `?notrack=1` analytics opt-out. Inside Cloudflare's build container, it skips itself automatically so deploys stay fast.

GitHub Actions also runs a custom content audit for the mistakes I actually make by hand. My favorite check fails CI if I write "kosher salt" in a recipe without specifying Diamond Crystal, Morton, or grams (the two brands have completely different densities by volume).
