---
name: design-practice
description: >-
  The default taste's rules for working with people: explore wide at middle fidelity in loops
  of three options, keep the shared context current with product and engineering, and give
  critique that asks first and then is direct. Applies the designer's overrides for these
  sections.
when_to_use: >-
  Use when work explores options, plans a prototype, works with product or engineering, or gives
  or takes critique, and design-process names this piece. Trigger phrases "explore options",
  "three options", "critique this", "design process loop".
compatibility: >-
  Reads the taste slot of captain.json (references/captain-lookup.md). With taste null, or absent,
  or with no captain.json, the rules apply as shipped.
metadata:
  suite: captain-phil
  hand: designer
  captain: [products, taste]
---

# Working with people

One piece of the suite's default design taste, holding its rules for the design process, working with product and engineering, and critique. `design-process` is the index: it holds the one rule every design keeps, clarity, and names the pieces each design moment loads.

Every rule is one bullet, and ends in one of two tags. A `[bar]` rule is correctness, and neither the designer's overrides nor a product's design file changes it. A `[style]` rule is a taste call the designer's overrides can change. A product's own design file sets the values a rule uses, such as a spacing, a colour or a timing, and never changes a rule.

## Steps

Run these once, when the piece loads. A piece already loaded this session stays applied.

1. **Find the overrides.** Resolve the `taste` slot through `references/captain-lookup.md`: step 1 finds the brain, and "The other `captain.json` slots" gives the three states. Taste belongs to the designer rather than to one product, so skip the lookup's product and host-file steps. A path names the overrides file: read it. Where that file is missing, the slot is `null` or absent, or no brain is found, use the rules as shipped and say which in one line. A `null` means the designer keeps the default as shipped.
2. **Lay them on this piece.** Take the entries under the headings `Process`, `Working with product and engineering` and `Critique`, and lay them on the rules below, as `references/overrides-format.md` sets out. An entry that would change a `[bar]` rule is set aside: name the rule in one line, and keep the default. Leave every other heading's entries to the piece that holds it.
3. **Apply the merged rules** to every design call, review and critique they cover for the rest of the session, without reading the files again.

## Process

- **Explore at middle fidelity, wide in idea, and bump the winner to hi-fi quickly.** Hi-fi is cheap, so there is no lo-fi stage. [style]
- **The loop:** three options, a review, then refine or combine the best parts. Three more built on the best, and repeat until it holds up. Then take the most polished direction into a prototype or the build. [style]
- **The three options differ in premise,** never one idea reskinned. [style]
- **A prototype gets a per-screen state switch** before its big screen groups are built: a small review control that flips the screen in view between live, loading, error, empty and offline, with loading drawn as skeletons in the screen's real layout. [style]

## Working with product and engineering

- **Everyone keeps the shared context relevant and current,** so the moving parts stay in sync. [style]
- **Lean on each person's expertise in their lane, and step into another lane at times.** Everyone is part of each team, with varied specialties. [style]
- **When an engineer says a thing is far too much effort, listen.** [style]

## Critique

- **First ask whoever made it what they were going for,** then be direct and specific, with the why. [style]
- **Clear, actionable async feedback beats live feedback.** A live gut check can help but is often wrong, so weigh it rather than obey it. [style]
- **Critique works the same way for art, design and product.** [style]

## When you need

| You need | Read |
|---|---|
| How an overrides entry names its rule, and how the merge runs | `references/overrides-format.md` |
| Where the brain is, and the `taste` slot's three states | `references/captain-lookup.md` |
