# Visual Design Patterns (`eddiewelker.com`)

Shared visual patterns for the homepage and data widgets. Styles use layered OOCSS under `src/styles/` (`reset`, `tokens`, `base`, `typography`, `layout`, `objects`, `components`, `utilities`, `print`), with per-component stylesheets under `src/styles/components/`. Keep new widgets aligned with these rules, and reuse or extend shared classes in `src/styles/objects.css` and `src/styles/layout.css` whenever a pattern repeats across files.

## Cover & Poster Corner Badge Pill
When overlaying a count or rating on album art or movie/TV posters, use the shared `.badge-corner` object (`src/styles/objects.css`):

```html
<span class="badge-corner">
  <span class="badge-corner__star">★</span> 9
</span>
```

- **Movie and TV posters** (`src/components/MediaTeaser.astro`): pair the numeric rating with `<span class="badge-corner__star">★</span>`.
- **Album covers** (when using overlaid play counts, e.g., featured cover layouts): use the same `.badge-corner` pill with the play count number so album counts and movie ratings share one visual language.

## 50/50 Vertical Center Spine
Homepage data widgets (`src/components/CyclingStats.astro`, `src/components/MusicStats.astro`) use `.split.split--spine` (`src/styles/layout.css`: two-column desktop grid at `48rem`, with `2rem` right padding on the left half and `2rem` left padding on the right half) so right-column headings and lists line up down the same vertical center line across stacked sections.

## Headline Stat Typography
Big widget headline numbers use `.stat__value` and `.stat__unit` (`src/styles/objects.css`), matching `src/components/CyclingStats.astro`:

```html
<div class="stat__value">
  123<span class="stat__unit">unit</span>
</div>
```

- Omit `tabular-nums` on `1.875rem` Inter headline numbers (`--font-mono` maps to Inter, and `tabular-nums` widens digits).
- Attach `.stat__unit` with no intervening whitespace.

## Clean Data-List Links
Global `main a` styles underline links by default (`src/styles/base.css`). Inside homepage data widgets (Recent Rides, daily Top Artist / Top Album, Top Albums, Top Artists), wrap rows in `.data-list` or add `.no-underline` with hover-only underline or color shift so dense lists stay scannable.
