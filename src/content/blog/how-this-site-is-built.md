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
| **Build time** | Static pages, API data fetch (with git cache fallback), Flickr WebP image download, Pagefind search index |
| **Request time (Worker)** | Live [`/sports/`](/sports/) scores with 15-minute edge caching, and `/api/matrix` drive-time lookups |
| **Scheduled (GitHub Actions)** | Gas price scraping (4x/day) and refreshing the git-backed API cache |
| **Event-driven (Workers)** | Strava ride webhooks and Plex rating polling that trigger a fresh deploy |

## Static HTML by default, Workers where it's live

The main site runs on Astro 7 and Cloudflare Workers. Almost every page (blog posts, recipes, [`/uses/`](/uses/), [`/media/`](/media/), [`/music/`](/music/), [`/gas/`](/gas/)) is built into static HTML ahead of time and served straight from Cloudflare's edge.

Only two routes run code on the server when someone visits:

- **[`/sports/`](/sports/)** pulls live MLB and NBA scores, standings, and trade rumors from ESPN, MLB Trade Rumors, and Hoops Rumors. Cloudflare caches the rendered page at the edge for 15 minutes so it stays fast and doesn't hammer those feeds.
- **`/api/matrix`** powers the "Calculate Driving Times" button on [`/gas/`](/gas/). It takes the user's location and nearby station coordinates, then calls OpenRouteService using a server-side API key. It checks the request origin and caps the point count (2 to 50) so nobody can use it as an open proxy.

## Pulling API data at build time (with a git fallback)

Calling five different APIs in the browser is slow, exposes API keys, and breaks whenever an upstream service hiccups. Running a headless CMS or database felt like overkill for a personal site. Instead, a Node script fetches everything in parallel during the build: cycling stats from Intervals.icu, recent tracks from Last.fm, photos from Flickr, movie ratings from Plex (matched with TMDB details), and local gas prices.

Cloudflare holds the API keys as build variables, so every deploy pulls fresh data. A scheduled GitHub Action also refreshes the JSON cache in the git repo and commits any changes. If an API is down during a deploy, the build logs a warning and falls back to that committed cache instead of failing.

## Local gas prices from a Python sidecar

The [`/gas/`](/gas/) pages track fuel prices around the places I actually drive: Columbia and Frederick in Maryland, Eastern Long Island, and Western Massachusetts.

That data comes from a separate repo, [find_cheap_local_gas](https://github.com/edwelker/find_cheap_local_gas), where Python scripts run on GitHub Actions four times a day to pull and clean the prices into CSVs. When this site builds, it grabs those CSVs, sorts them, and bakes them into static pages. Clicking "Calculate Driving Times" in the browser overlays live drive times on top.

## Rebuilding after a bike ride or movie

A daily cron job is fine for most pages, but when I finish a bike ride or rate a movie, I want it on the site right away. Two tiny Cloudflare Workers handle that:

1. **Strava webhook bridge:** When Strava sends a webhook for a finished ride, this Worker posts a short note to my private Discord channel and triggers a site rebuild. About a minute later, the new Intervals.icu stats are live.
2. **Plex ratings poller:** This Worker checks Plex on a schedule for newly rated movies or shows, pings Discord, and triggers the same rebuild.

Using Discord as a log for these Workers has been surprisingly handy. I get an instant ping when a ride or rating kicks off a deploy, without setting up a real monitoring stack.

## Photos and search without repo bloat

I upload photos to Flickr because I want one archive, not gigabytes of JPEGs checked into git. Rather than hotlinking Flickr URLs (which breaks if a photo moves or goes private), Astro downloads the images from my frontmatter at build time and turns them into self-hosted WebP files with dimensions baked in. Pages stay fast and git stays small.

Site search runs in the browser using Pagefind, which indexes the static HTML during the build. There's no search server and no external account like Algolia to manage.

## Checks before anything ships

Every build runs unit and schema tests in Vitest covering data transforms, `/api/matrix` security checks, sports parsing, and content rules. After Astro builds the HTML, another test pass verifies the generated pages, RSS feed, sitemap, and `robots.txt`.

On local builds and in GitHub Actions, Playwright also spins up headless Chromium to check key routes for console errors or broken assets, test the Pagefind search modal, toggle dark mode, and verify analytics opt-out. Those browser checks skip automatically inside Cloudflare's build container so deploys stay fast.

## What it costs

Cloudflare Workers, the two helper Workers, GitHub Actions, Pagefind, and the upstream APIs all sit on free tiers. Beyond the domain name, the whole setup costs $0 a month.
