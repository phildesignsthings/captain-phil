---
name: design-copy
description: >-
  The default taste's rules for UI copy: clear in the fewest words, plain and in the user's
  words, voice in small doses, never explaining the product's rules, and drafts brought for the
  designer to react to. Applies the designer's overrides for this section.
when_to_use: >-
  Use when work writes, edits or reviews any words in a UI: buttons, errors, empty states,
  headings or placeholder names, and design-process names this piece. Trigger phrases "UI
  copy", "write the copy", "microcopy", "button label".
compatibility: >-
  Reads the taste slot of captain.json (references/captain-lookup.md). With taste null, or absent,
  or with no captain.json, the rules apply as shipped.
metadata:
  suite: captain-phil
  hand: designer
  captain: [products, taste]
---

# UI copy

One piece of the suite's default design taste, holding its rules for UI copy. `design-process` is the index: it holds the one rule every design keeps, clarity, and names the pieces each design moment loads.

Every rule is one bullet, and ends in one of two tags. A `[bar]` rule is correctness, and neither the designer's overrides nor a product's design file changes it. A `[style]` rule is a taste call the designer's overrides can change. A product's own design file sets the values a rule uses, such as a spacing, a colour or a timing, and never changes a rule.

## Steps

Run these once, when the piece loads. A piece already loaded this session stays applied.

1. **Find the overrides.** Resolve the `taste` slot through `references/captain-lookup.md`: step 1 finds the brain, and "The other `captain.json` slots" gives the three states. Taste belongs to the designer rather than to one product, so skip the lookup's product and host-file steps. A path names the overrides file: read it. Where that file is missing, the slot is `null` or absent, or no brain is found, use the rules as shipped and say which in one line. A `null` means the designer keeps the default as shipped.
2. **Lay them on this piece.** Take the entries under the heading `Copy`, and lay them on the rules below, as `references/overrides-format.md` sets out. An entry that would change a `[bar]` rule is set aside: name the rule in one line, and keep the default. Leave every other heading's entries to the piece that holds it.
3. **Apply the merged rules** to every design call, review and critique they cover for the rest of the session, without reading the files again.

## Copy

- **Clear, in the fewest words that make the point, and still with a voice.** [style]
- **Plain and specific, in the user's words.** Buttons start with a verb. An error says what broke and what to do next. [style]
- **Voice shows in small doses,** in empty states and hero moments, the same rule as delight. [style]
- **Copy helps the user act or tells them something new. It never explains the product's rules.** Rule footnotes, group descriptions that define the category, stat subtitles that restate the number and event lines that explain how the system works are design notes leaking into the UI. [style]
- **Name a kind by grouping, a header or an icon, never by an inline prefix** such as "Type: Managed" in a chip, a picker, a sentence or a graph node. [style]
- **A placeholder name never belongs to a real person,** least of all one the team works with. That holds in mock data, specs, boards, copy, tests and examples. [bar]
- Bring copy drafts for the designer to react to. [bar]

## When you need

| You need | Read |
|---|---|
| How an overrides entry names its rule, and how the merge runs | `references/overrides-format.md` |
| Where the brain is, and the `taste` slot's three states | `references/captain-lookup.md` |
