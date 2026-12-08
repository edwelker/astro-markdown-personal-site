# Visual Design Patterns (`eddiewelker.com`)

Shared visual patterns for the homepage and data widgets. Keep new widgets aligned with these rules, and extract shared components or CSS classes whenever a pattern starts repeating across files.

## Cover & Poster Corner Badge Pill
When overlaying a count or rating on album art or movie/TV posters, use the shared dark frosted pill in the bottom-right corner:

```html
absolute right-1 bottom-1 z-10 flex items-center gap-0.5 rounded border border-white/10 bg-black/70 px-1 py-0.5 text-[10px] font-bold text-white backdrop-blur-md
```

- **Movie and TV posters** (`src/components/MediaTeaser.astro`): pair the numeric rating with `<span class="font-normal text-orange-500">★</span>`.
- **Album covers** (when using overlaid play counts, e.g., featured cover layouts): use the exact same pill with the play count number so album counts and movie ratings share one visual language.

## 50/50 Vertical Center Spine
Homepage data widgets (`src/components/CyclingStats.astro`, `src/components/MusicStats.astro`) use a two-column desktop grid (`md:grid-cols-2`, with `md:pr-8` on the left half and `md:pl-8` on the right half) so right-column headings and lists line up down the same vertical center line across stacked sections.

## Headline Stat Typography
Big widget headline numbers match `src/components/CyclingStats.astro`:

```html
font-mono text-3xl text-black dark:text-white
```

- Omit `tabular-nums` on `text-3xl` Inter headline numbers (`--font-mono` maps to Inter, and `tabular-nums` widens digits).
- Attach the unit span with no intervening whitespace: `<span class="ml-1 font-sans text-sm text-neutral-400">unit</span>`.

## Clean Data-List Links
Global `main a` styles underline links by default (`src/styles/global.css`). Inside homepage data widgets (Recent Rides, daily Top Artist / Top Album, Top Albums, Top Artists), links use `no-underline` with hover-only underline or color shift so dense lists stay scannable.
