---
name: design-checks
description: >-
  The default taste's checks: what makes the default twitch, what good looks like, the list run
  before showing anyone anything, and the unslop design check. Applies the designer's overrides
  for these sections.
when_to_use: >-
  Use when a design or a build is reviewed, or work is about to be shown to anyone, and
  design-process names this piece. Trigger phrases "check the design", "design review",
  "before I show this", "unslop the design".
compatibility: >-
  Reads the taste slot of captain.json (references/captain-lookup.md). With taste null, or absent,
  or with no captain.json, the rules apply as shipped.
metadata:
  suite: captain-phil
  hand: reviewer
  captain: [products, taste]
---

# Design checks

One piece of the suite's default design taste, holding the checks run on a design before anyone sees it, and the work it measures good against. `design-process` is the index: it holds the one rule every design keeps, clarity, and names the pieces each design moment loads.

Every rule is one bullet, and ends in one of two tags. A `[bar]` rule is correctness, and neither the designer's overrides nor a product's design file changes it. A `[style]` rule is a taste call the designer's overrides can change. A product's own design file sets the values a rule uses, such as a spacing, a colour or a timing, and never changes a rule.

## Steps

Run these once, when the piece loads. A piece already loaded this session stays applied.

1. **Find the overrides.** Resolve the `taste` slot through `references/captain-lookup.md`: step 1 finds the brain, and "The other `captain.json` slots" gives the three states. Taste belongs to the designer rather than to one product, so skip the lookup's product and host-file steps. A path names the overrides file: read it. Where that file is missing, the slot is `null` or absent, or no brain is found, use the rules as shipped and say which in one line. A `null` means the designer keeps the default as shipped.
2. **Lay them on this piece.** Take the entries under the headings `Things that make the default twitch`, `What good looks like`, `Before showing anyone anything` and `Unslop design check`, and lay them on the rules below, as `references/overrides-format.md` sets out. An entry that would change a `[bar]` rule is set aside: name the rule in one line, and keep the default. Leave every other heading's entries to the piece that holds it.
3. **Apply the merged rules** to every design call, review and critique they cover for the rest of the session, without reading the files again.

## Things that make the default twitch

- **Anything nobody can explain.** If nobody can say what a button does, it doesn't exist. No fake features, unless what sits behind the click or tap is mocked up too. [bar]
- **Inconsistent spacing and alignment** that is only close enough. [style]
- **Tight gaps between buttons.** Buttons side by side or stacked get at least 12 px between them, because 8 px reads cramped. A card and the action under it get 24 px. [style]
- **An empty state that only says "No data".** [style]
- **An icon-only button with no label.** [style]
- **A modal on a modal,** and "Are you sure?" on things that aren't scary. [style]
- **Fake urgency and dark patterns.** [bar]
- **Blended UI styles that don't go together.** [style]
- **Overused gradients.** [style]
- **A coloured stroke down the left side of a card or callout.** It reads as machine-made. Show emphasis with surface, type size, an icon or a tinted band instead. [style]
- **A shadow on a shadow.** Nothing shadowed sits inside something shadowed, glass included. Actions go outside the card, or lose their shadow inside it. [style]
- **Mixed elevation in one group.** Buttons side by side float together. Where the secondary buttons are glass with a shadow, the primary beside them gets the same depth cues: a soft sheen down the face, a bright top edge and a darker bottom edge. [style]
- **Motion for motion's sake.** [style]
- **Sterile, risk-free design.** [style]

## What good looks like

These have one thing in common: each commits fully to a point of view, stays a focused tool, prefers curation over volume, and uses design to teach.

- **Not Boring apps:** they went all in on delight and stuck with it, and they stay focused tools instead of turning into a mega product. [style]
- **Apple Music:** tight curation, high-quality radio, lossless audio, and it's pretty. [style]
- **A5 Leuchtturm1917 notebooks:** thoughtful products. [style]
- **Old-school instruction manuals and communication graphic design.** The game *TUNIC* teaches its player through pages of its manual collected along the way. [style]
- **Old electronics, with knobs, switches and dials.** Going all in on skeuomorphism sometimes works, given a clear idea of what can and can't be analog in a digital space. [style]

## Before showing anyone anything

- **Every element on the screen has an explanation.** [bar]
- **It passes the black-and-white test.** [bar]
- **The states are mapped with real data,** including empty, error and overflow, the longest real content and a crowded case. [bar]
- **The counts add up,** and every hover has a tap equivalent. [bar]
- **The spacing is on the system,** with nothing close enough. [style]
- **Delight sits only in the hero moments.** [style]
- **The work takes one risk somewhere.** [style]
- **It passes the unslop design check below.** [style]

## Unslop design check

Run this on every screen and board before anyone sees it. It catches the tells that make work read as machine-made. A few items are for marketing sites, and most apply to product UI too. Adapted from "20 Ways to Unslop AI Designs" by charles.unemployed.

- **Delete filler badges.** No "New", "Beta" or eyebrow pills that say nothing. A tag stays only where it changes what the reader does, such as *Proposed* on a board. [style]
- **Drop redundant labels.** Where the content already says it, cut the label, such as a heading reading FAQ over the FAQs. [style]
- **No random italic word** in a headline, and no serif italic accent word for flavour. [style]
- **Monospace only where it earns it:** code, IDs and aligned figures, never decoration. [style]
- **Use the design system's tokens, type rungs and spacing,** with no one-offs. [style]
- **Show the actual product,** with real screens and real data shapes, never abstract blobs or spheres. [style]
- **Make the main thing big.** The feature or fact that matters gets the size. [style]
- **Group with spacing** before reaching for boxes, borders or dividers. [style]
- **Be specific.** A headline or title says the concrete thing, such as "Couldn't reach 3 customers" rather than "Communication issue". [style]
- **Emphasise the call to action.** One primary action per view, clearly stronger than the rest, and equal-weight buttons only when the choices really are equal. [style]
- **One accent colour,** used on purpose for actions and links. [style]
- **Consistent icons:** one set, one stroke weight, one size per role. [style]
- **Remove embellishments that do no work:** decorative gradients, glows, ornaments and the coloured left stroke on cards. [style]
- **Concentric radii.** An inner radius is the outer radius minus the padding, so nested corners look parallel. [style]
- **Text contrast meets AA,** muted text included, on glass and tints too. [bar]
- **Controls and their edges meet 3:1** against what sits behind them: switch tracks, input borders and focus rings. [bar]
- **Wrap headlines on purpose.** No one-word orphan lines, and a balanced break. [style]
- **Align by eye, not only by the numbers.** Icons, glyph overhangs and round shapes get optical nudges. [style]
- **Tabular numbers** wherever figures change or line up: times, counts and money. [style]
- **Every fetch has a loading state,** drawn rather than mentioned. [bar]
- **Animate useful feedback.** The action confirms itself in place, such as Add to cart becoming Added, and nothing animates only to decorate. [style]

## When you need

| You need | Read |
|---|---|
| How an overrides entry names its rule, and how the merge runs | `references/overrides-format.md` |
| Where the brain is, and the `taste` slot's three states | `references/captain-lookup.md` |
