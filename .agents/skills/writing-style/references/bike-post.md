# Bike Post Guide (`eddiewelker.com`)

Load this reference when drafting or refining a bike post in `src/content/blog/` (e.g., `all_city_space_horse.md`, `bassi_rachel.md`). Treat these as guiding instincts, not rigid rules.

## What Makes a Bike Post Worth Reading

- **Say what the bike is actually for:** Lead with the role it fills in the fleet (errand bike, GAP/C&O tourer, slow Sunday cruiser) and how it actually feels to ride ("rides like my grandfather's old Cadillac", "fits like a glove", light steering that likes a front load).
- **Tell the parts-bin and origin story:** Mention where parts actually came from: donor bikes, co-op parts bins (like $10 brakes from Velocity Bicycle Cooperative), hand-me-downs from other bikes, or seasonal quirks like an October Spurcycle Frankenbell. Lean into the reuse ethos: keep cost down, re-use what's already on hand, and only buy when needed.
- **Organize around narrative tension, not a flat changelog:** Give real friction points, constraints, or unsolved puzzles their own short sections (`The Gearing Problem`, `The Rack Problem`) so the reader has a reason to care. Tuck routine nice-to-haves (mudflaps, pedal extenders, longer brake levers) into a brief `Small Stuff` section at the end.
- **Include what didn't work or annoys you:** Sticky shifters that need "priming", hardened old brake pads, parts that clash aesthetically, or fit compromises make the write-up honest and useful.
- **Translate bike-mechanic shorthand into human terms and link every part:** Don't make an explanation depend on decoding obscure model numbers (`RD-M591-SGS` vs. `RD-M5120`, `SL-BS77` vs. `SL-BS79`) or insider specs (`45t wrap capacity`, `Dyna-Sys pull`, `7.1mm outer plates`). Explain what actually happens on the bike (soaks up more chain slack, runs out of lever throw, rubs the next cog over), link the exact product page on every part you mention, and put multi-sentence reasoning in short paragraphs rather than dense bullets. Keep lists to scannable one-liners (like a cost-ordered parts list), and spell out "about" or use plain ranges instead of `~` so GFM doesn't strike out your text.

## Structure & Formatting

1. **Intro (1-2 short paragraphs):** What the bike is for, how it came together, how it rides, and the main catch/tension.
2. **Hero & opening inline photo:** Set the cleanest drive-side profile as `coverImage` (with `coverImageAlt`) in frontmatter. Because `BlogPostItem.astro` renders `coverImage` at the top automatically, don't repeat that same photo as an inline `<figure>` in the body; put a distinct detail shot after the intro instead.
3. **Specs table (`## Specs`):** Grouped by *Frameset*, *Drivetrain*, *Brakes*, *Wheels*, and *Accessories*.
   - Link directly to **specific component product pages**, not generic brand homepages.
   - Skip bolding and inline backticks around model numbers (`RD-M591-SGS`, `BL-T4000`) so they don't render heavy/bold in prose.
4. **Tension sections & `## Small Stuff`:** Use short, plain headings (`The Gearing Problem`, `The Rack Problem`, `Small Stuff`) instead of multi-clause or process-y ones (`Key Part Decisions & TODOs`, `Setup Notes and Current Baseline`).
5. **Closing Flickr `<figure>` photo:** An "in use" shot with real context in the caption (locked up at the polls at your old middle school, post-tour at mile 0).
