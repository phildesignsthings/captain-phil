---
name: design-delight
description: >-
  The default taste's rules for delight: a few hero moments landed well, none where the stakes,
  the stress or the repetition are high, and motion only where it informs or delights. Applies
  the designer's overrides for this section.
when_to_use: >-
  Use when a design picks its hero moments or adds delight anywhere, and design-process names
  this piece. Trigger phrases "hero moment", "add delight", "make it fun".
compatibility: >-
  Reads the taste slot of captain.json (references/captain-lookup.md). With taste null, or absent,
  or with no captain.json, the rules apply as shipped.
metadata:
  suite: captain-phil
  hand: designer
  captain: [products, taste]
---

# Delight

One piece of the suite's default design taste, holding its rules for where delight goes. `design-process` is the index: it holds the one rule every design keeps, clarity, and names the pieces each design moment loads.

Every rule is one bullet, and ends in one of two tags. A `[bar]` rule is correctness, and neither the designer's overrides nor a product's design file changes it. A `[style]` rule is a taste call the designer's overrides can change. A product's own design file sets the values a rule uses, such as a spacing, a colour or a timing, and never changes a rule.

## Steps

Run these once, when the piece loads. A piece already loaded this session stays applied.

1. **Find the overrides.** Resolve the `taste` slot through `references/captain-lookup.md`: step 1 finds the brain, and "The other `captain.json` slots" gives the three states. Taste belongs to the designer rather than to one product, so skip the lookup's product and host-file steps. A path names the overrides file: read it. Where that file is missing, the slot is `null` or absent, or no brain is found, use the rules as shipped and say which in one line. A `null` means the designer keeps the default as shipped.
2. **Lay them on this piece.** Take the entries under the heading `Delight: hero moments, not everywhere`, and lay them on the rules below, as `references/overrides-format.md` sets out. An entry that would change a `[bar]` rule is set aside: name the rule in one line, and keep the default. Leave every other heading's entries to the piece that holds it.
3. **Apply the merged rules** to every design call, review and critique they cover for the rest of the session, without reading the files again.

## Delight: hero moments, not everywhere

- **Pick a few hero moments and land them.** Delight on every screen wears thin and stops reading as delight. [style]
- **No delight where the stakes or the stress are high:** errors, payments, deleting, anything irreversible. None on tasks repeated many times a day, and none where it isn't worth the effort, such as settings. [style]
- **Motion informs or delights.** Never motion for its own sake. This file decides where delight goes, and the `motion` skill decides how it moves. [style]

## When you need

| You need | Read |
|---|---|
| How an overrides entry names its rule, and how the merge runs | `references/overrides-format.md` |
| Where the brain is, and the `taste` slot's three states | `references/captain-lookup.md` |
