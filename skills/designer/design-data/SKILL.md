---
name: design-data
description: >-
  The default taste's rules for data on screen and density: counts that add up, one word per
  count, stats that change what the user does next, and the onion of layers from the default
  view to the expert one. Applies the designer's overrides for these sections.
when_to_use: >-
  Use when a design shows stats, counts, grouped lists or graphs, or decides how much a screen
  shows at once, and design-process names this piece. Trigger phrases "data on screen",
  "density", "the onion", "too dense".
compatibility: >-
  Reads the taste slot of captain.json (references/captain-lookup.md). With taste null, or absent,
  or with no captain.json, the rules apply as shipped.
metadata:
  suite: captain-phil
  hand: designer
  captain: [products, taste]
---

# Data and density

One piece of the suite's default design taste, holding its rules for putting data on screen, and for how dense each layer of a product is. `design-process` is the index: it holds the one rule every design keeps, clarity, and names the pieces each design moment loads.

Every rule is one bullet, and ends in one of two tags. A `[bar]` rule is correctness, and neither the designer's overrides nor a product's design file changes it. A `[style]` rule is a taste call the designer's overrides can change. A product's own design file sets the values a rule uses, such as a spacing, a colour or a timing, and never changes a rule.

## Steps

Run these once, when the piece loads. A piece already loaded this session stays applied.

1. **Find the overrides.** Resolve the `taste` slot through `references/captain-lookup.md`: step 1 finds the brain, and "The other `captain.json` slots" gives the three states. Taste belongs to the designer rather than to one product, so skip the lookup's product and host-file steps. A path names the overrides file: read it. Where that file is missing, the slot is `null` or absent, or no brain is found, use the rules as shipped and say which in one line. A `null` means the designer keeps the default as shipped.
2. **Lay them on this piece.** Take the entries under the headings `Data on screen` and `Density: the onion`, and lay them on the rules below, as `references/overrides-format.md` sets out. An entry that would change a `[bar]` rule is set aside: name the rule in one line, and keep the default. Leave every other heading's entries to the piece that holds it.
3. **Apply the merged rules** to every design call, review and critique they cover for the rest of the session, without reading the files again.

## Data on screen

- **Counts add up.** A stat's breakdown adds up to its headline. A headline that counts people or things counts each one once, with the per-instance detail in the list beside it. Two stats, or a stat and a banner, never count the same items. [bar]
- **One word, one count.** A summary above a list uses the exact words the rows use, so one word never names two numbers. [bar]
- **Every summary stat changes what the user does in the next five minutes.** Proof-of-value numbers go in reports. Freshness goes in a header status line that turns into a banner when stale. [style]
- **A list grouped by status never repeats the group's status on every row.** Each row keeps only what is new about it, such as an owner or a time, and a status word appears only on the row that differs from the rest of its list. Sort by severity inside each open group. [style]
- **A node graph only where the data branches.** A linear flow reads as well in columns, and wires add nothing to it. [style]

## Density: the onion

A product is an onion the user peels back to reach more complexity.

- **The default layer** shows what this moment needs, with the rest one tap away. Most people stay here. [style]
- **The second layer** is focused, one-decision views for when the user goes in to act. [style]
- **The third layer** is the dense expert view: everything visible, held together by strong hierarchy. [style]
- **A user can sometimes pick a layer as their default,** and a systems-heavy utility can open on a denser layer. [style]

## When you need

| You need | Read |
|---|---|
| How an overrides entry names its rule, and how the merge runs | `references/overrides-format.md` |
| Where the brain is, and the `taste` slot's three states | `references/captain-lookup.md` |
