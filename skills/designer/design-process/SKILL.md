---
name: design-process
description: >-
  The index of the suite's default design taste: the one rule every design keeps, clarity, and
  a recipe list naming the taste pieces to load for each design moment. Applies the designer's
  overrides that no piece holds.
when_to_use: >-
  Use when work makes or judges a design call: starting a screen or a flow, writing UI copy,
  shaping a component, reviewing a design, or showing work to anyone. Trigger phrases "design
  process", "load the taste", "what would the default do", "design taste".
compatibility: >-
  Reads the taste slot of captain.json (references/captain-lookup.md). With taste null, or absent,
  or with no captain.json, the rules apply as shipped.
metadata:
  suite: captain-phil
  hand: designer
  captain: [products, taste]
---

# Design process

The suite's default product and UI design taste, as this index and seven pieces. Use it to make the call the default makes, and to check work before anyone sees it. This skill holds the one rule every design keeps, and a recipe for each design moment naming the pieces to load. Motion is not part of this taste: the `motion` skill holds its rules.

Every rule is one bullet, and ends in one of two tags.

**The bar** is a correctness rule, tagged `[bar]`. Work that breaks it is wrong, whatever the taste, and neither a designer's overrides nor a product's design file changes it.

**A style rule**, tagged `[style]`, is a taste call. The designer's taste overrides file changes it, in the format `references/overrides-format.md` sets out.

**A product's own design file** (a design record, a design system) sets the values a rule uses, such as a spacing, a colour or a timing. It never changes a rule, of either tag.

## Steps

1. **Find the overrides.** Resolve the `taste` slot through `references/captain-lookup.md`: step 1 finds the brain, and "The other `captain.json` slots" gives the three states. Taste belongs to the designer rather than to one product, so skip the lookup's product and host-file steps. A path names the overrides file: read it. Where that file is missing, the slot is `null` or absent, or no brain is found, use the rules as shipped and say which in one line. A `null` means the designer keeps the default as shipped.
2. **Apply the entries no piece holds.** [Where each heading lives](#where-each-heading-lives) lists every piece's headings. An entry under a heading on none of them is this skill's to apply, as `references/overrides-format.md` sets out. Two kinds of heading are set aside instead, each entry named in one line and never joined as a style rule:
   - `The one rule: clarity` holds only `[bar]` rules and takes no style rules, so every entry there is set aside, an `Add` included.
   - A heading the `motion` skill holds is not an overrides heading, because motion takes no overrides. Skip its entries rather than starting a new section. The table lists motion's headings.
3. **Load the recipe's pieces.** Find the moment in [Recipes](#recipes), and load each piece its row names by skill name. Load a piece once a session. Where the work moves to another moment, load that row's pieces too.
4. **Keep the one rule on every call.** The clarity rules below hold in every moment, whatever the pieces or the overrides say.

## The one rule: clarity

- **A product says what the user can do, and lets the user say what they want back.** Clarity runs both ways: the available actions are obvious, and the user states their intent without translating it into the product's terms. [bar]
- **Run the black-and-white test on every screen.** The design still works with everything in black and white and only system colours. If it doesn't, the design is wrong. [bar]
- **WCAG AA is the floor.** Colour never carries a signal alone: the signal also says what it means in words or in shape. [bar]

## Recipes

| Moment | Load |
|---|---|
| Starting a screen, a flow or a surface | `design-start`, `design-data`, `design-systems` |
| Placing a hero moment, or any delight | `design-delight` |
| Writing or reviewing UI copy | `design-copy` |
| Shaping, changing or placing a component | `design-systems` |
| Showing stats, counts, lists or a dense view | `design-data` |
| Exploring options, prototyping, critique, or working with product and engineering | `design-practice` |
| Animating anything: a transition, a press, feedback | `motion` |
| Reviewing a design or a build | `design-checks`, plus the piece for each moment the work covers |
| Before showing anyone anything | `design-checks` |

## Where each heading lives

An overrides entry names its rule by the heading above it, so each heading sits in exactly one skill.

| Skill | Hand | Its headings |
|---|---|---|
| `design-process` | designer | The one rule: clarity |
| `design-start` | designer | Where a design starts; Convention, then break it |
| `design-data` | designer | Data on screen; Density: the onion |
| `design-delight` | designer | Delight: hero moments, not everywhere |
| `design-systems` | designer | Design systems |
| `design-copy` | designer | Copy |
| `design-practice` | designer | Process; Working with product and engineering; Critique |
| `design-checks` | reviewer | Things that make the default twitch; What good looks like; Before showing anyone anything; Unslop design check |
| `motion` (no overrides; entries set aside) | designer | Budget; The ambient glow; Timing and easing tokens; The rules; Entering and leaving; Lists and detail; Moving things; Touch and gestures; Feedback; Before calling motion done; Haptics on mobile; React Native and Expo |

## When you need

| You need | Read |
|---|---|
| How an overrides entry names its rule, and how the merge runs | `references/overrides-format.md` |
| Where the brain is, and the `taste` slot's three states | `references/captain-lookup.md` |
