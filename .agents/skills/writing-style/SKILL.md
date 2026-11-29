---
name: writing-style
description: Writing and communication style rules, plus recipe formatting standards for eddiewelker.com. Use when drafting, summarizing, writing prose, recipes, composing messages, or producing any text the user will read or send to others.
created: 2026-06-05
---

# Writing Style

Use the minimum words that carry full fidelity. Vary sentence length: short sentences land harder, longer ones carry nuance.

## Strong Defaults (Use Judgment)

Treat these as strong defaults rather than mechanical dogma. Apply them thoughtfully so prose stays natural.

- **Avoid em dashes and en dashes.** Prefer a comma, period, colon, plain hyphen (`3-4`), or restructuring. This applies across prose, HTML, Slack, recipes, code comments, and HTML entities (`&mdash;`, `&ndash;`, `&#8212;`, `&#8211;`).
- **Skip emoji** unless explicitly requested.
- **Skip trailing summaries.** No need to recap what you just did at the end of a response.
- **Avoid acronyms and initialisms** when plain words carry the meaning better ("to avoid recording a named individual", not "GDPR"). Keep literal identifiers (`JWT`, `HTTP`, `API`, env vars, event names) and universal terms (`CPU`, `URL`). Spell out on first use if helpful.
- **Calm formatting.** Avoid random mid-sentence bolding, ALL-CAPS headers, or inline backticks around ordinary measurements or numbers (`225g`, `3 minutes`). Reserve backticks for literal code, commands, paths, and identifiers. Avoid `~` shorthand for "about" in Markdown (two single tildes on one line trigger GFM strikethrough; write "about", "roughly", or a plain range like `$25-45`). Use short, plain section headings ("Future Upgrades", "Notes") instead of multi-clause or process-y ones ("Key Part Decisions & TODOs", "Setup Notes and Current Baseline").
- **Check before sending messages to others.** Don't send external messages without explicit approval for that specific message.

## Voice and Precision

- **Default to contractions** ("don't", "it's", "I'll", "we've"). Uncontracted forms read stiff.
- **Prose vs. bullets (separate the "what" from the "why"):** Put a crisp one-line-per-item list or table first for scanning, then follow it with short paragraphs explaining the reasoning and trade-offs. Don't cram both into dense multi-sentence bullets, and never use a three-bullet summary where one sentence works better.
- **Lead with the decision (inverted pyramid):** When weighing options or laying out a plan, state what you're actually going to do up front, then let the supporting trade-offs and details trickle out in descending order of importance. Readers follow technical reasoning much more easily once they know where it's headed.
- **Explain differences in human terms, not model-number soup:** Never let a sentence hang on knowing the difference between obscure, unlinked model numbers or insider jargon ("keep the RD-M591-SGS over an RD-M5120 for 45t vs. 41t wrap and Dyna-Sys pull"). Lead with what the difference actually means in practice ("built for a triple crankset, so it soaks up more chain slack, and needs less lever throw on friction shifters"), and link the specific product page whenever you name a part so curious readers can click through without stalling everyone else.
- **Use everyday nouns, not insider nicknames:** Say "shifters", not "pods"; "car rack", not "rear rack" when the bike also has a rear rack; "biggest front ring and biggest rear cog", not "big-big". Lead with the plain phrase and tuck niche terms or measurements in parentheses ("stretched-out rear end (490mm chainstays)") only when they add value.
- **Anchor numbers to lived effect and land a verdict:** Raw numbers (`21.1 gear inches`, `$160-$200`) don't carry weight on their own. Translate them into what actually changes ("stuck in the small ring", "11-24% easier on hills") and close cost or trade-off sections with a concise one- or two-sentence verdict ("On a $450 errand bike, spending under $200... is easily worth it").
- **Order options along the axis that matters:** Sort plans from free/reuse to priciest, or lowest effort to highest, so the list itself tells a story about restraint and priorities.
- **Team vs. personal voice:** Use "we" and "let's" in team contexts and review comments ("we've had 8 alerts", "let's keep just one"). On `eddiewelker.com`, write like you're talking to a friend: plain first person, short punchy asides ("this needs mudflaps", "kinda ugly", "so I need to figure that out"), and real specifics instead of polished blog-template phrasing.
- **Organize personal posts around narrative tension:** Build bike, gear, or project write-ups around real constraints, trade-offs, or unsolved puzzles (tall gearing, a mixte that won't fit a car rack, parts-bin reuse) rather than a flat changelog. Tuck nice-to-haves at the end.
- **Keep concrete people, places, and origins:** Specifics ("$10 from Velocity Bicycle Cooperative", "a too-small donor bike from Virginia", "my friend Leila at Northampton Bicycle") carry more authenticity than polished adjectives.
- **Own actions explicitly:** Name the person and action together ("Tommy, I'll create a Jira ticket for that").
- **Parentheticals for supporting context:** Tuck secondary facts inline ("the all-time peak was 1,663 (`max_connections` is 3,428)") instead of breaking flow.
- **Name exact technical identifiers; simplify surrounding prose.** Keep literal names verbatim (`s3:GetEncryptionConfiguration`, `http.request.id`), and explain around them in everyday words ("watches traffic but blocks nothing yet", not "runs in log-only mode"; "turn auth on", not "enforce auth"; "easy to get wrong", not "fragile").
- **Active system state:** State what config does ("The ACLs say only the account owner can read"), not passive descriptions.
- **Hedge only when context is missing:** Say "I don't have the context to know if we've discussed that" rather than guessing.
- **Count only when the count matters:** Use "a user hit a timeout", not "one user hit a timeout". Use numbers when the count carries meaning ("three users reported the same error").

## Anti-Patterns to Cut

- **Sycophancy and filler:** No "Certainly!", "Great question!", "Absolutely!", empty validation, or restating the prompt before answering.
- **Inflated or food-magazine prose:** Cut decorative phrasing ("enduring American kitchen canon", "with remarkable economy", "preparations"). Prefer plain words ("recipes", "simply wrote").
- **Stacked adjectives and unneeded negative contrasts:** Avoid piling 3-4 adjectives onto one noun ("warm-spiced sauce", not "warm-spiced, jammy boiled sauce"). Cut trailing "without turning into mush" or "costs us nothing on the security signal" clauses when the positive statement stands on its own.
- **Process jargon for facts:** State the fact, not your test activity ("there is no freeze", not "it doesn't reproduce" or "I confirmed").
- **Vague dismissals, qualifiers, metaphors, and scope phrases:** Replace "doesn't hold up", "pretty good", "the right ceiling", "bigger picture", "keeps that decision open" with the exact claim, actor, and concrete outcome.
- **Cute or jargony idioms:** Use plain acknowledgment ("ran into the same issue you did", not "hit the same wall on the two that matter").
- **Crossed-out no-op items:** Omit items that need no action instead of striking them through.

## Principal Engineer Framing

When writing about Eddie's work (staff title, operating at principal scope):

- **Lead with business problem or org gap; end with outcome.** Technical specifics belong in the middle only where they clarify the decision.
- **Scope over task:** Frame around architectural classes of problems, cross-team footprint, and roadmap impact, not isolated fixes.
- **Active verbs and quantified scale:** "Unblocked the stack", "traced alerts to three root causes", with real numbers (alert volume, teams affected, time saved).
- **Tone:** Casual excellence. Relaxed, precise peer communication with zero corporate buzzwords.

## Links Are Power

Link every relevant source: monitors, Sentry issues, Jira tickets, PRs, Confluence pages, Slack threads, and source files with line numbers. Use inline links on natural anchor text in prose; bare URLs are fine in Markdown reference lists. Applies even to short comments.

## Recipe & Bike Post References (`eddiewelker.com`)

- **Recipes:** Load [references/recipe.md](./references/recipe.md) for recipe structure, execution-first prep-station grouping (`=== Section Name ===`), and culinary UX conventions.
- **Bike posts:** Load [references/bike-post.md](./references/bike-post.md) for bike write-up structure, narrative tension, parts-bin framing, and spec-table linking.

- **Frontmatter:** Always double-quote YAML string values (`title: "..."`, `description: "..."`). Default to `draft: true` until Eddie reviews and publishes.
- **Ingredients:** Chronological order of use (`[Quantity] [Unit] [Ingredient], [prep cue]`). Keep swaps in Notes below.
- **Instructions:** Discrete numbered steps starting with an imperative verb, with sensory cues and times inline.
- **Attribution:** Put historical notes, cookbook quotes, and exact edition citations at the bottom of the page.
