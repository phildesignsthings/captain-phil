---
house_style: true
---

# Tokens

Paper's token types: colour, font family, font weight, font size, line height, letter spacing, spacing, container, breakpoint, radius. These are the Tailwind v4 `--color-*` / `--text-*` / `--font-weight-*` / `--tracking-*` / `--leading-*` / `--spacing-*` / `--container-*` / `--breakpoint-*` / `--radius-*` namespaces. Always consume tokens already in the file; don't recreate them.

## What the store does to values

- **Tailwind's paired syntax collapses.** `--text-h1--line-height` is stored as `--text-h1-line-height` (single dash), and renaming it back doesn't stick. A straight Paper to Tailwind v4 export won't re-pair line-heights with their font sizes.
- **oklch is re-quantised.** For example, `oklch(0.1505 0.0042 285.88)` becomes `oklch(15.1% 0.004 285.9)`. Visually identical, but keep the codebase as the source of truth for exact values.
- **Bare numerics get `px` appended:** `100` becomes `100px`.
- **Renames preserve node bindings; value overwrites don't.** Renaming a token is safe and changes nothing visually. Overwriting its value restyles every node bound to it, across the whole file.
- **Font size is tokenised, but line-height is authored as literal px.** Swapping a type ramp therefore drifts the leading ratio on every board built against the old sizes. Don't misdiagnose this as broken bindings, because restoring the token values usually snaps the leading back into ratio without touching a single node.
- **Tokens don't sync between files.** A theme copied into another file is a static copy.

## Syncing a codebase into a Paper file

- **Give the incoming set its own namespace.** A file's existing ramp is sized for its boards; an app's is UI type in a browser. Two scales for two media must not share a name, or restoring one breaks the other.
- **Never hand-convert a value.** Read resolved values live from the running app, and read the correct variant. Whatever theme / mode / density axes the app has, all of them apply. Check what the board itself is showing before picking.
- **On a native app, read the theme file instead, never a simulator screenshot.** A simulator has no DOM to resolve a value from. A pixel read off its screenshot is scaled by the device. Take each value from the token's declaration in the theme file, for the mode the board shows. A NativeWind colour is an RGB triplet there, such as `80 105 232`, so write it into Paper as `rgb(80 105 232)`.
- **A line-height is px in Paper and a ratio in code.** Paper stores leading as literal px. React Native's CSS parser reads a bare number in a paired `--text-*--line-height` token as a multiple of the font size. So a `20px` read off a board and written into that token as `20` renders at twenty times the size. Write it back as a ratio, such as `calc(20 / 16)` for 20px leading on 16px type, which keeps both of the board's numbers legible.
- **Tokens Paper has no type for** (shadows, z-index, opacity, `env()`): document them on the board rather than forcing them under a nearest-fit type.
- **Do token writes in one call, sequentially.** Don't split token work across parallel agents, and don't let another agent touch the file mid-write.
- **A synced colour set is no evidence the rest of the set is synced.** Read the radius ladder off the running app like every other value, or off the theme file on native, and resync the ladder in place rather than adding a parallel `--radius-ui-*` namespace.
- **A corner with no rung stays a literal.** Bare Tailwind `rounded` is 4px off the *framework* default, not off `--radius`, so it has no token to bind to and is the one place a literal is correct. Worth flagging to the designer: it also means that element won't re-round when a theme changes `--radius`.

## Reading tokens back into code

A file may hold more than one set: a base ramp and a hi-fi one, or a namespace per theme. **Confirm which set the board you're reading was built against before porting any value.** The names won't tell you, and picking the wrong set yields a plausible number that is wrong on every screen. The failure looks like a design disagreement, not a lookup error.
