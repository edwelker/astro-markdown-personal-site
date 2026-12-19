---
title: "How This Site Is Built: Build-Time ETLs, Git Caching, and $0 Hosting"
date: 2026-11-27T13:25:00
draft: true
description: "How eddiewelker.com pulls bike rides, listening charts, local gas prices, and other live feeds into a static Astro site for $0 a month, without a database."
slug: "2026/11/27/how-this-site-is-built"
tags: ["Astro", "Cloudflare Workers", "Architecture", "Automation", "Python"]
---

When I [moved from WordPress to Hugo to Astro](/blog/2026/01/06/wordpress-to-hugo-to-astro/), I finally had a static site that cost me nothing, served as plain HTML from [Cloudflare's free tier](https://developers.cloudflare.com/workers/). Still, I wanted some dynamic parts, just like back when I wrote a Python script to pull in my most recent [Flickr](https://www.flickr.com/photos/ed_welker/) photos 20 years ago.

I realized I could tap into not only Flickr, but also my cycling stats, my [listening charts](/music/) (scrobbled via Last.fm and pulled from [ListenBrainz](https://listenbrainz.org/)), local [gas prices](/gas/), and more. I actually use [this site](https://github.com/edwelker/astro-markdown-personal-site) myself every day to check my listening habits and track my cycling miles, so keeping those numbers fresh matters.

The catch is doing that on a static site without a database or keeping API keys in browser JavaScript. My answer is five small build-time ETL scripts that pull fresh data during every [Astro](https://astro.build/) 7 build and back it up in git. Everything sits on free tiers, so outside of domain renewal the whole setup costs $0 a month.

## Five build-time ETLs with a git safety net

Every deploy starts with `npm run fetch`, which pulls five external feeds in parallel (including recent bike rides from [Intervals.icu](https://intervals.icu/) and listening charts from ListenBrainz).

All five fetchers share one small `runETL` helper (`scripts/lib-etl.mjs`). Every six hours, a GitHub Action refreshes the JSON snapshots in `src/data/cache/`. It strips `lastUpdated` fields before diffing, so git only gets a commit when real data changes. If an upstream API goes down during a deploy, `runETL` logs a warning and falls back to that committed cache instead of breaking the build. Those same snapshots get copied into `public/data/`, which gives me public JSON feeds on [`/api/`](/api/) for free.

Silent fallbacks have an obvious trap: an expired API token can sit broken for weeks while the site happily serves stale data (I learned this the hard way). To catch that, the six-hour workflow tracks failure streaks in `src/data/cache/etl-status.json`. After five straight failures (about a day), it marks the GitHub Action red and posts a Discord alert telling me whether it's a dead token, a rate limit, or an upstream outage.

## A tiny Worker makes bike stats almost real-time

I actively use this site as a live count of my yearly cycling miles and elevation. There's something satisfying about rolling back in from a ride, showering, and seeing the updated numbers already sitting on the homepage. A tiny Cloudflare Worker handles it.

When Strava receives a new ride, it sends a webhook to `strava-webhook-bridge`. The Worker verifies my subscription and athlete IDs, posts a quick note to a private Discord channel, and calls Cloudflare's deploy hook. About a minute later, the new ride is live. The site doesn't pull cycling stats from Strava at all (they come from Intervals.icu). Strava is just the doorbell. If Strava ever cuts off free webhooks, I swap the trigger and keep every line of stats code.

Both that Worker and the ETL alerts post to the same private Discord channel, so I get a live activity log without a monitoring stack.

## Resolving album art without hammering APIs

I built [`/music/`](/music/) because I like seeing my listening history like a Spotify Wrapped at any time I want. Raw listening history from ListenBrainz is messy, though, which makes it trickier than the cycling page. Tracks don't always carry a clean release-group ID, album titles arrive with edition noise like "(Deluxe)" or "(Remastered)", and plenty of releases have no cover art at all. Looking up every album from scratch on every deploy would hit rate limits and slow builds to a crawl.

Instead, `scripts/music-album-resolver.mjs` runs inside `scripts/music-fetch.mjs` whenever `npm run fetch` executes (on every deploy and in the 6-hour GitHub Action), using a staged fallback chain:

1. Batch-check ListenBrainz release-group metadata in chunks of 50.
2. For anything still missing, query [MusicBrainz](https://musicbrainz.org/) at one request every 1.2 seconds (explicit release lookup first, then a fuzzy search after stripping edition suffixes).
3. Pull cover art from [Cover Art Archive](https://coverartarchive.org/) when available, and fall back to the iTunes Search API when it isn't.

Every resolved match lands in `src/data/cache/album-covers.json`, which the 6-hour GitHub Action commits back to git. Misses get cached too (`notFound: true` for 30 days), so the build stops re-querying obscure albums on every deploy.

Classical albums turned out to be the real edge case. ListenBrainz usually tags them by composer (`Nikolai Tcherepnin`, `Ludwig van Beethoven`), while MusicBrainz and iTunes credit the performers or add opus numbers (`Op. 4`, `Op. 40`) that break strict string matching. I ended up stripping opus numbers before comparing titles, checking multiple matching release groups instead of giving up on the first one without cover art, and giving empty-image cache entries the same 30-day TTL so they retry automatically. For genuinely ambiguous discs like `Complete Piano Concertos`, I just pin the exact release URL in `album-covers.json` and call it a day.

## One Python sidecar and two live routes

I started my gas tracker on [`/gas/`](/gas/) as an attempt to save money on gas. The scraping lives in a separate repo, [find_cheap_local_gas](https://github.com/edwelker/find_cheap_local_gas), where Python scripts run on GitHub Actions four times a day and write CSVs for the four corridors I actually drive. When this site builds, it pulls those files, sorts stations into a fixed order so git diffs stay quiet, and bakes static HTML tables.

Only two routes on the whole site run server code on request. The "Calculate Driving Times" button on the gas pages posts to `/api/matrix`, which checks the `Origin` and `Referer` headers, caps requests at 50 coordinate pairs so nobody can use it as an open proxy, and calls [OpenRouteService](https://openrouteservice.org/) with a server-side secret.

The other live route is [`/sports/`](/sports/), which renders MLB and NBA scores and trade rumors on demand. Middleware caches `200` responses in Cloudflare's edge Cache API for 15 minutes so repeat visitors and scrapers don't re-run the Worker or hammer ESPN.

## Self-hosted photos, static search, and build checks

Photos stay on Flickr so this git repo doesn't bloat with gigabytes of JPEGs, and I title, tag, and publish shots from the terminal with `npm run flickr:public`. It feels a bit full-circle from that Python script I wrote 20 years ago, except now Astro downloads the `live.staticflickr.com` images at build time and writes self-hosted WebP files. Old posts never rot into broken image links. Site search is build-time too: [Pagefind](https://pagefind.app/) indexes the generated HTML and runs in the browser with no search server.

At the end of the day, it's a personal playspace I actually use every day. It costs $0 to run, keeps me tinkering with real data pipelines, and doesn't ask me to maintain a single server.
