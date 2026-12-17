---
name: design-start
description: >-
  The default taste's rules for starting a design: begin from the user's moment, the real data
  and every state, lay the product out with conventions, then break one where it helps the
  user. Applies the designer's overrides for these sections.
when_to_use: >-
  Use when a screen, a flow or a surface is being started or laid out, and design-process names
  this piece. Trigger phrases "start a design", "where does this design start", "convention
  then break it".
compatibility: >-
  Reads the taste slot of captain.json (references/captain-lookup.md). With taste null, or absent,
  or with no captain.json, the rules apply as shipped.
metadata:
  suite: captain-phil
  hand: designer
  captain: [products, taste]
---

# Starting a design

One piece of the suite's default design taste, holding its rules for where a design starts, and for laying it out with conventions before breaking one. `design-process` is the index: it holds the one rule every design keeps, clarity, and names the pieces each design moment loads.

Every rule is one bullet, and ends in one of two tags. A `[bar]` rule is correctness, and neither the designer's overrides nor a product's design file changes it. A `[style]` rule is a taste call the designer's overrides can change. A product's own design file sets the values a rule uses, such as a spacing, a colour or a timing, and never changes a rule.

## Steps

Run these once, when the piece loads. A piece already loaded this session stays applied.

1. **Find the overrides.** Resolve the `taste` slot through `references/captain-lookup.md`: step 1 finds the brain, and "The other `captain.json` slots" gives the three states. Taste belongs to the designer rather than to one product, so skip the lookup's product and host-file steps. A path names the overrides file: read it. Where that file is missing, the slot is `null` or absent, or no brain is found, use the rules as shipped and say which in one line. A `null` means the designer keeps the default as shipped.
2. **Lay them on this piece.** Take the entries under the headings `Where a design starts` and `Convention, then break it`, and lay them on the rules below, as `references/overrides-format.md` sets out. An entry that would change a `[bar]` rule is set aside: name the rule in one line, and keep the default. Leave every other heading's entries to the piece that holds it.
3. **Apply the merged rules** to every design call, review and critique they cover for the rest of the session, without reading the files again.

## Where a design starts

- **Start from the user's moment and the constraints, not a concept.** Who is using it, where they are, what they are trying to get done, what the system can do, the real data and the edge cases. [style]
- **Data-forward.** Map the real data shapes and every state (empty, loading, error, full, overflow, very long text) before the layout. It keeps the work feasible and catches edge cases early. [bar]
- **Every hover has a tap equivalent.** Anything that relies on hover, such as a tooltip on a pin, also works by tap, so a touch screen never inherits a hover-only design. [bar]
- **Check with the longest real content**, such as the longest name or the biggest scope, not the happy-path fixture, before ruling a sentence or a headline the screen's hero. [bar]
- **Anything that plots data on a scale gets a crowded stress case** beside the happy path: a timeline, a chart or a track of events, at the same width with many items packed close, plus the overflow rule (stack, nudge or zoom). [bar]

## Convention, then break it

- **Lay the product out with conventions first.** Then go through it looking for the places where breaking a convention helps the user. [style]
- **Borrow across verticals.** Look at how other kinds of product handle a similar feature, because a pattern from a different type of product sometimes fits exactly. [style]
- **Delight makes the task easier.** A product that is fun while it is useful is winning. [style]
- **Never play it safe to the point of sterility.** A product with no risk anywhere is a failure too. [style]

## When you need

| You need | Read |
|---|---|
| How an overrides entry names its rule, and how the merge runs | `references/overrides-format.md` |
| Where the brain is, and the `taste` slot's three states | `references/captain-lookup.md` |
