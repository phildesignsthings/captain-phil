---
name: design-systems
description: >-
  The default taste's rules for design systems: work inside the system, change it only where
  the change works everywhere, no one-off variants, and one shape and one action colour per
  meaning. Applies the designer's overrides for this section.
when_to_use: >-
  Use when a design shapes, changes or places a component, a variant, a status indicator or an
  action style, and design-process names this piece. Trigger phrases "design system", "new
  variant", "one-off component".
compatibility: >-
  Reads the taste slot of captain.json (references/captain-lookup.md). With taste null, or absent,
  or with no captain.json, the rules apply as shipped.
metadata:
  suite: captain-phil
  hand: designer
  captain: [products, taste]
---

# Design systems

One piece of the suite's default design taste, holding its rules for working inside a design system. `design-process` is the index: it holds the one rule every design keeps, clarity, and names the pieces each design moment loads.

Every rule is one bullet, and ends in one of two tags. A `[bar]` rule is correctness, and neither the designer's overrides nor a product's design file changes it. A `[style]` rule is a taste call the designer's overrides can change. A product's own design file sets the values a rule uses, such as a spacing, a colour or a timing, and never changes a rule.

## Steps

Run these once, when the piece loads. A piece already loaded this session stays applied.

1. **Find the overrides.** Resolve the `taste` slot through `references/captain-lookup.md`: step 1 finds the brain, and "The other `captain.json` slots" gives the three states. Taste belongs to the designer rather than to one product, so skip the lookup's product and host-file steps. A path names the overrides file: read it. Where that file is missing, the slot is `null` or absent, or no brain is found, use the rules as shipped and say which in one line. A `null` means the designer keeps the default as shipped.
2. **Lay them on this piece.** Take the entries under the heading `Design systems`, and lay them on the rules below, as `references/overrides-format.md` sets out. An entry that would change a `[bar]` rule is set aside: name the rule in one line, and keep the default. Leave every other heading's entries to the piece that holds it.
3. **Apply the merged rules** to every design call, review and critique they cover for the rest of the session, without reading the files again.

## Design systems

- **Work inside the design system.** Spacing, margins and gaps are consistent, and grouping follows a decided logic, never case by case. [style]
- **The system changes when the change improves the product, and the change works everywhere the component exists.** [style]
- **No one-off variants and no detached components.** Creativity happens inside the system. [style]
- **A status indicator lines up with the first line of the text it belongs to.** A dot beside a two-line label sits level with line one, not centred on the block. [style]
- **A two-state control names its state in a word or glyph,** such as On or Off inside a switch track, or a check, and never in fill or knob position alone. [style]
- **One shape, one meaning, across the product.** Once a shape means a status, every banner, problem line and nav item gets an icon that names its own problem rather than reusing that shape. [style]
- **The action colour marks only what the user can act on:** buttons, links, focus and the active nav. Never charts or decoration, and not clickable words inside running text at rest. [style]
- **The destructive style is only for what can't be undone.** A good outcome, such as Done, Resolve or Complete, takes the primary or secondary style. [style]

## When you need

| You need | Read |
|---|---|
| How an overrides entry names its rule, and how the merge runs | `references/overrides-format.md` |
| Where the brain is, and the `taste` slot's three states | `references/captain-lookup.md` |
