---
name: writing-style
description: >-
  Eddie Welker's personal writing style, voice, and recipe formatting standards for
  eddiewelker.com. Load this skill whenever drafting, rewriting, or editing blog posts,
  recipes, /about, or /uses prose for this site.
---

# Eddie Welker's Writing Style & Recipe Standards (`eddiewelker.com`)

Use this skill whenever drafting or editing any human-facing prose, blog post, or recipe in this repository.

## 1. Core Voice & Prose Rules (Learned Directly From Eddie's Edits)
- **Plain, direct, understated:** Write like a real person talking to a friend—never like a food magazine, marketing copywriter, or AI essay.
- **Cut purple prose and "magazine" phrasing:**
  - Avoid inflated phrases like *"enduring American kitchen canon"*, *"remarkable economy"*, *"preparations"*, *"sit on the lower-sugar end of traditional ratios"*.
  - Prefer plain words: *"recipes"*, *"simply wrote"*, *"use less sugar than is traditional, in order to emphasize the cranberry more"*.
- **Use natural contractions:** Prefer *"don't"*, *"it's"*, *"I'm"*, *"you'll"* over stiff *"do not"* / *"it is"*.
- **Trim throat-clearing and redundant contrasts:**
  - Cut filler wrap-up sentences that restate what's already obvious (e.g., *"Keeping the two processes completely separate makes them easy to prep..."*).
  - Let a clean positive statement stand on its own without tacking on a *"rather than turning into mush"* contrast unless it prevents a real mistake.
  - Keep descriptions tight—avoid stacking 3–4 adjectives on one noun (*"warm-spiced sauce"* beats *"warm-spiced, jammy boiled sauce"*).
- **Explain the *why* in first person:** *"Both my recipes use less sugar than is traditional, in order to emphasize the cranberry more"* beats passive/abstract framing.
- **Keep formatting calm:**
  - Never use random mid-sentence bolding, ALL-CAPS shouty headers, or inline backticks around ordinary numbers/measurements (`225g`, `3 minutes`—not `` `225g` `` or `` `3 min` ``).
  - Reserve bolding for clean lead-in labels in bulleted notes (e.g., `- **Sweetness:** ...`).

## 2. Recipe Formatting & Readability Standards
- **Frontmatter hygiene:**
  - Always double-quote YAML string values (`title: "..."`, `description: "..."`).
  - Keep new or AI-drafted recipes and blog posts at `draft: true` until Eddie personally reviews and promotes them.
- **Multi-recipe / multi-part structure:**
  - Use clean Title Case `=== Section Name ===` markers in `recipeIngredient` and `recipeInstructions` (no ALL-CAPS, no equipment dumps in headers). `RecipeItem.astro` turns these into `<h3>` subheadings with separate `<ul>`/`<ol>` lists and emits clean `HowToSection` JSON-LD while stripping markers from `recipeIngredient` JSON-LD.
- **Ingredients (scannable for *mise en place*):**
  - Strict chronological order of use.
  - Format: `[Quantity] [Unit] [Ingredient], [prep cue]` (e.g., `1 thumb fresh ginger (about 15g / 1 tbsp), peeled and microplaned`).
  - Keep swaps, alternatives, and optional upgrades **out** of the ingredient list—put them in a short **Notes and Optional Variations** section below so quantities stay scannable while cooking.
- **Instructions:**
  - Short, discrete numbered steps starting with a clear imperative verb (*Shell*, *Bring*, *Add*, *Pulse*, *Remove*, *Transfer*).
  - Include concrete sensory cues and times naturally inside the step.
- **Attribution & history:**
  - Place historical notes, cookbook quotes, and source attributions respectfully at the **bottom** of the page (after the practical recipe and notes), with accurate edition/publication details.
