# Recipe Structure and Culinary UX Reference (`eddiewelker.com`)

Load this reference when drafting a new recipe or rewriting an existing recipe in `src/content/recipes/`.

## Core Principles

- Treat a recipe as a functional tool optimized for fast kitchen execution (often on mobile with messy hands), not magazine prose.
- Follow the defaults in `SKILL.md`: avoid em dashes, en dashes, and emoji; use natural contractions; skip random mid-sentence bolding, ALL-CAPS headers, and inline backticks around ordinary measurements or numbers (`225g`, `3 minutes`).
- Cut food-magazine phrasing ("enduring American kitchen canon", "with remarkable economy", "preparations"), stacked adjectives ("warm-spiced sauce", not "warm-spiced, jammy boiled sauce"), and unneeded negative contrasts ("without turning into mush") unless they prevent a real kitchen mistake.
- Explain the "why" in plain first person ("Both my recipes use less sugar than is traditional, in order to emphasize the cranberry more").

## Execution-First Prep Station Grouping (`=== Section Name ===`)

- Eddie prefers grouping ingredients by **where they go during prep and cooking** (e.g., `=== To the cutting board ===`, `=== To the Instant Pot ===`, `=== To the mixing bowl ===`, `=== To the saucepan ===`, `=== To finish ===`). This saves time while executing the recipe.
- Keep station headers calm and readable in Sentence or Title Case (never shouty ALL-CAPS like `=== TO 2-3 QT SAUCEPAN ===`).
- For multi-recipe pages, include the recipe name cleanly in the header (e.g., `=== Boiled Sauce: To the saucepan ===` or `=== Raw Chutney: To the food processor ===`).
- `src/templates/RecipeItem.astro` parses `=== ... ===` in both `recipeIngredient` and `recipeInstructions` into:
  - Clean `<h3>` subheadings with separate `<ul>` and `<ol>` lists (so each sub-recipe restarts at step `1.`).
  - Valid `HowToSection` blocks in `Recipe` JSON-LD while stripping section markers out of `recipeIngredient` JSON-LD.

## Ingredients (Scannable for Mise en Place)

- List ingredients in strict chronological order of use.
- If an ingredient is used in two stages, note `divided` with exact split amounts (e.g., `340g (12-oz bag) fresh cranberries, rinsed and picked over, divided (255g + 85g)`).
- Follow one consistent anatomy per line: `[Quantity] [Unit] [Ingredient], [state/prep cue]`.
  - Good: `1 thumb fresh ginger (about 15g / 1 tbsp), peeled and microplaned`
  - Bad: `Some fresh ginger root, optional (~2 tsp to 1 tbsp, peeled and grated or thinly sliced)`
- Keep swaps, alternatives, and optional upgrades out of the ingredient list. Put them in a short Notes section below so quantities scan cleanly at a glance.

## Instructions (Action-First Steps)

- One discrete phase per numbered step. Never pack multiple phases into one paragraph.
- Start every step with a clear imperative verb (*Shell*, *Bring*, *Add*, *Pulse*, *Remove*, *Transfer*).
- Include concrete sensory cues and times naturally inside the step ("boil gently for 10 minutes until the berries burst and collapse").

## Body Sections (Markdown Below Frontmatter)

1. **Brief Intro (1-2 sentences):** Plain context on why you make it this way. No throat-clearing.
2. **Notes and Optional Variations:** Compact bulleted list with bold lead-in labels (`- **Sweetness:** ...`, `- **Swaps:** ...`).
3. **Source Attribution and History (Bottom of Page):** Respectful quotes, cookbook history, and exact edition details at the end, after the practical recipe and notes.

## Rewrite Checklist for Existing Recipes

- [ ] No em dashes or en dashes anywhere in frontmatter or body.
- [ ] Ingredients ordered chronologically with `[Quantity] [Unit] [Ingredient], [prep cue]`.
- [ ] Swaps and optional notes moved out of ingredient lines into `## Notes and Optional Variations`.
- [ ] Multi-part recipes use clean Title Case `=== Section Name ===` markers in both ingredients and instructions.
- [ ] Every instruction step starts with an imperative verb and gives concrete sensory/time cues.
- [ ] No random mid-sentence bolding, ALL-CAPS headers, or backticked measurements.
- [ ] Source quotes and edition citations placed cleanly at the bottom.
