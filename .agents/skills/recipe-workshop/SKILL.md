---
name: recipe-workshop
description: >-
  Create, troubleshoot, audit, and publish recipes for eddiewelker.com.
  Combines 5 distinct review roles (Nutritionist, Master Chef/Baker, Kitchen
  Simplicity, Recipe UX/Usability, SEO) with deterministic site audits and
  optional sibling ~/kb culinary references.
---

# Recipe Workshop (`eddiewelker.com`)

Use this skill whenever creating, troubleshooting, auditing, refreshing, or publishing a recipe under `src/content/recipes/`.

## Reference Sources (Read When Relevant)

- Site standards, Flickr workflow, `updatedDate` rules, and SEO tracking: `AGENTS.md`
- Recipe prose and formatting style: `~/.gemini/config/skills/writing-style/doc-types/recipe.md` (or `~/.claude/skills/writing-style/doc-types/recipe.md`)
- Optional sibling `~/kb` references (read silently if `~/kb` exists on this machine; skip gracefully if absent):
  - `~/kb/.agents/skills/sports_nutrition_protocol/SKILL.md`
  - `~/kb/.agents/skills/sports_nutrition_protocol/references/culinary_pantry_and_logistics.md`
  - `~/kb/.agents/skills/low_toil_culinary_design/SKILL.md`

## The 5 Roles (+ Optional Blind Contrarian)

Keep each role in its own lane so reviews do not repeat themselves:

1. **Nutritionist** *(reads `~/kb` sports nutrition + pantry/logistics when present)*
   - Advises privately on macro balance, satiety, micronutrient pairings, dual raw/cooked weights, and affordable pantry staples.
   - Computes or verifies frontmatter `nutrition` (`servingSize`, `calories`, `proteinContent`, `carbohydrateContent`, `fatContent`, `fiberContent`, `sugarContent`, `sodiumContent`) using Schema.org units (`calories`, `g`, `mg`) and realistic USDA math. Note: `data.nutrition` is emitted to Schema.org JSON-LD only today and is not rendered visibly on the page.
   - **Privacy rule:** Use `~/kb` to advise, never write personal health details into public recipe copy. For `classic` recipes (such as Fannie Farmer bread or Plov), keep the public recipe authentic and save portion or pairing notes for `~/kb`.
2. **Master Chef / Baker** *(culinary technique + food science/chemistry combined)*
   - Audits ratios, baker's percentages, hydration, gluten and protein strength, fermentation schedules, 50F cold-house proofing physics, pH/acid effects, thickening physics, carryover heat, food-safety internal temperatures, and concrete sensory or thermometer cues.
   - Checks equipment sizing for Laurel, MD vs. East Hampton, NY (5-qt Tramontina vs. 7-qt Lodge Dutch oven, 6-qt Instant Pot max fill limits, MD-only NutriMill and Vitamix) and verifies realistic `recipeYield`, `prepTime`, `cookTime`, and `totalTime`.
3. **Kitchen Simplicity / Low-Toil** *(reads `~/kb` low-toil design when present)*
   - Minimizes **physical effort in the kitchen**: fewer bowls and pans, one-pass single-setting grain milling, cutting fussy sub-steps or pricey specialty ingredients (such as replacing specialty high-gluten flour with supermarket flour plus calibrated vital wheat gluten), true hands-off windows, and zero effort shaming or blaming shortcuts on people.
4. **Recipe UX & Usability (Written & Browser)** *(reads `writing-style/doc-types/recipe.md`)*
   - Optimizes **reading and following the recipe on `eddiewelker.com`** with messy hands:
     - Uses frontmatter `headsUp` for short upfront timing, temperature, or special-equipment warnings so cooks see overnight chills or cold-house rules *above* `#ingredients` instead of buried in the bottom notes.
     - Uses clean Title Case `=== Section Name ===` markers (`=== Dry Ingredients ===`, `=== Sauce ===`) with chronological weigh-and-dump order inside each section.
     - Keeps ingredient lines clean (`[Quantity] [Unit] [Ingredient], [prep cue]`), leaves swaps out of the ingredient list, and verifies kosher salt names its brand (Diamond Crystal or Morton) or gram weight.
     - Checks live `0.5x / 1x / 2x` browser scaling: avoids hardcoding ingredient gram/cup amounts inside `recipeInstructions` where they go stale when scaled (refer to the ingredient by name or percentage, or explicitly note `(1x)` if a split measurement is unavoidable).
     - Enforces firm, unmistakable checkpoints (exact thermometer targets, Cambro tape lines, fridge rules) and clean imperative step starts so `deriveRecipeStepName` generates crisp Schema.org `HowToStep` names.
     - Keeps mobile ingredients drawer, interactive checkboxes, and print layout clean.
5. **SEO & Discoverability** *(follows `AGENTS.md` anti-gimmick SEO + `npm run ideas`)*
   - Runs `npm run ideas` (when network/SA access is available) for authentic titles, meta descriptions (under 160 chars), `keywords`, `recipeCategory`, and `recipeCuisine`.
   - Verifies clean `HowToSection`/`HowToStep` structure, Flickr cover photo readiness, selective cross-links to related published recipes, and 28-day `ops/ideas/tracked-refreshes.json` before/after tracking.
- **Optional Blind Contrarian (On Demand):** Spawn only when troubleshooting a stubborn failure or when Eddie asks for an unbiased gut-check on whether a recipe is over-engineered or should split into a simpler baseline.

## Subagent Budget & Conflict Resolution

- **Routine drafts and audits (Default: 0 subagents):** Run one structured pass across all 5 roles in the main thread.
- **Troubleshooting a failed cook or bake:** Spawn 1 to 2 subagents (Master Chef/Baker + optional Blind Contrarian) given what actually happened in the kitchen.
- **Deep pre-publish audit (Opt-in only):** Fan out parallel subagents across the 5 roles only when Eddie explicitly asks for it.
- **Priority order when roles conflict:**
  `Food Safety & Baking Physics > Authenticity (if classic) / Kitchen Simplicity > Recipe UX & Voice > SEO`
- **Separate mechanical fixes from culinary changes:** Apply mechanical fixes (YAML quoting, ISO durations, formatting, punctuation, unit labels) freely, but list proposed culinary changes (hydration, ratios, yield, cooking method, ingredient swaps) for Eddie's approval before overwriting an already-tested recipe.

## The 4-Step Workflow

### Step 1: Intake (Infer When Obvious)
- **Mode:** Create, Troubleshoot, Audit & Publish, or SEO Refresh.
- **Intent:** `everyday` (low-toil + nutrition-informed) vs. `classic` (authentic, no diet swaps).
- **Kitchen:** MD, NY, or both.
- **Skill & environment check:** Before drafting a recipe that relies on a finicky or unfamiliar technique (such as fresh-milled fermentation, lamination, emulsion sauces, or temperature-sensitive proofing), ask in one line how comfortable Eddie is with that technique right now and whether current kitchen conditions (like a 50F winter house) affect it. Ask in the moment rather than storing rigid skill profiles, and offer a forgiving baseline first if he wants to build feel.
- **Classic cookbook gate:** If adapting a named classic cookbook (such as Fannie Farmer), verify the exact edition, year, and primary text from Eddie or primary public-domain sources before treating it as publish-ready. Never quote or blend editions from memory.
- **SEO Refresh guard:** Before editing a published recipe for SEO, run `npm run audit:content -- <file>` to confirm it is not inside an active 28-day `tracked-refreshes.json` window, and record the 28-day GSC baseline first.

### Step 2: Draft & Kitchen Test (`draft: true`)
1. Write or update the recipe in `src/content/recipes/<slug>.md` with `draft: true`. Comment out `coverPhoto` if the Flickr photo is private or a placeholder.
2. Add concise `headsUp` frontmatter whenever a recipe needs advance timing, cold-house handling, or non-standard equipment.
3. Run the fast single-file deterministic audit:
   ```bash
   npm run audit:content -- src/content/recipes/<slug>.md
   ```
4. Preview in the real site layout via `npm run dev` at `http://localhost:4321/recipes/<slug>/` to check `headsUp`, section headers, checkboxes, and `0.5x / 1x / 2x` scaling.
5. **Pre-cook coaching brief (when a technique is new or finicky):** Alongside the draft in chat (not cluttering the public recipe), give 3 to 5 brief bullets covering where playing loose is safe vs. where it breaks the dish, what "right" looks and feels like at the make-or-break checkpoint, and any quick dry-run check to do before starting.
6. Let Eddie cook or bake it in real life and capture actual timing, temperatures, yield, salt/acid balance, and equipment tweaks before publishing.

### Step 3: Audit & Refine
1. Run the 5-role review (main thread by default; subagents only if troubleshooting or requested).
2. Re-run `npm run audit:content -- src/content/recipes/<slug>.md` until 0 errors and 0 warnings.
3. Re-verify visual layout and live scaling in `npm run dev`.

### Step 4: Publish Closeout (Only When Eddie Says Publish)
1. **Flickr photos:** Run `npm run flickr:public` per `AGENTS.md` (flip selected public, `--meta-only` tag all candidates, `--private` any unused candidates). Set `coverPhoto` and `coverPhotoAlt`.
2. **Frontmatter dates:** Flip `draft: false`. Set `date` for a first publication, or bump `updatedDate` only on real content updates (enforced by `tests/date-modified.test.ts`).
3. **Full verification gate:**
   - `ASTRO_TELEMETRY_DISABLED=1 npm run check`
   - `npm run test:cov` (Prettier, `knip`, Vitest unit + scaling + schema + coverage checks)
   - `npm run audit:content -- src/content/recipes/<slug>.md`
4. **SEO tracking (for refreshes of published recipes):** Log baseline and change in `ops/ideas/tracked-refreshes.json` and `todos.md`.
5. **Optional `~/kb` sync:** Only *after* the website slug is final, update `~/kb/healthcare/recipes/eddie_recipes_index.md` in a separate `~/kb` commit (do not auto-push `~/kb`).

## What Deterministic Checks Already Enforce

Do not spend tokens manually hunting for what the tooling already catches:

- **Schema & ISO 8601 durations (`src/schemas/recipe.ts`, `tests/recipe-schema.test.ts`):** Strict ISO 8601 durations on `prepTime`, `cookTime`, `totalTime`, plus optional `headsUp` and `nutrition` fields.
- **Ingredient scaling (`src/lib/recipe.ts`, `tests/recipe-helpers.test.ts`):** Every recipe in `src/content/recipes/` is automatically tested at `0.5x` and `2x` without double-scaling container sizes (`2 (15 oz) cans`, `50g each`).
- **Single-file content audit (`npm run audit:content -- <file>`):** Checks required frontmatter, duration math (`totalTime >= prepTime + cookTime` and missing inactive wait times), Schema.org nutrition units and Atwater calorie sanity, active 28-day SEO refresh windows, kosher salt brand/gram precision, banned dashes and `~` approximations, backticked numbers, ALL-CAPS section headers, banned culinary buzzwords (`anchor`, `binder`, `mortar`), uncommented Flickr URLs on drafts, and `writing-style/lint.py`.
- **`updatedDate` guard (`tests/date-modified.test.ts`):** Blocks missed or spurious `updatedDate` bumps on published content.
