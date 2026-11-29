---
name: writing-style
description: Writing and communication style rules, plus recipe formatting standards for eddiewelker.com. Use when drafting, summarizing, writing prose, recipes, composing messages, or producing any text the user will read or send to others.
created: 2026-06-05
---

# Writing Style

Use the minimum words that carry full fidelity. Vary sentence length: short sentences land harder, longer ones carry nuance.

## Hard Constraints

- **No em dashes or en dashes anywhere.** Not in prose, HTML, Slack, recipes, code comments, or HTML entities (`&mdash;`, `&ndash;`, `&#8212;`, `&#8211;`). Use a comma, period, colon, plain hyphen (`3-4`), or restructure.
- **No emoji** unless explicitly requested.
- **No trailing summaries.** Do not recap what you just did at the end of a response.
- **Avoid acronyms and initialisms.** Reason in plain words ("to avoid recording a named individual", not "GDPR"). Exceptions: literal identifiers the reader must type or match (`JWT`, `HTTP`, `API`, env vars, event names) and universal terms (`CPU`, `URL`). Spell out on first use if needed.
- **Calm formatting.** No random mid-sentence bolding, ALL-CAPS headers, or inline backticks around ordinary measurements or numbers (`225g`, `3 minutes`). Reserve backticks for literal code, commands, paths, and identifiers.
- **Never send messages to others without explicit approval** for that specific message.

## Voice and Precision

- **Default to contractions** ("don't", "it's", "I'll", "we've"). Uncontracted forms read stiff.
- **Prose vs. bullets:** Prose for reasoning or narrative; bullets for discrete parallel items. Never use a three-bullet summary where one sentence works better.
- **Team vs. personal voice:** Use "we" and "let's" in team contexts and review comments ("we've had 8 alerts", "let's keep just one"). On `eddiewelker.com`, explain the "why" plainly in first person ("Both my recipes use less sugar than is traditional").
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

## Recipe Standards (`eddiewelker.com`)

For full recipe structure, culinary UX rules, `=== Section Name ===` multi-part conventions, and the rewrite checklist, load [references/recipe.md](./references/recipe.md).

- **Frontmatter:** Always double-quote YAML string values (`title: "..."`, `description: "..."`). Default to `draft: true` until Eddie reviews and publishes.
- **Ingredients:** Chronological order of use (`[Quantity] [Unit] [Ingredient], [prep cue]`). Keep swaps in Notes below.
- **Instructions:** Discrete numbered steps starting with an imperative verb, with sensory cues and times inline.
- **Attribution:** Put historical notes, cookbook quotes, and exact edition citations at the bottom of the page.
