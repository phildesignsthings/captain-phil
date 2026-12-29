---
house_style: true
---

# Jobs other than a new direction

- **Variations on a coded screen:** after the brief is answered, mock them on the canvas and compare their screenshots with the shipped screen.
- **Rebuilding coded UI:** build it 1:1 as labelled cards, with no invented variants, grouped by screen, in gated passes the designer reviews between.
- **A plan, a flow or a diagram:** give it its own page, and write it in one call, or one call per lane or band where the page is big, left to right in the order it happens. One box holds one step or one idea, and an arrow or a note says what links two boxes.
- **Reading a design into code:** take exact values from `get_jsx`, `get_computed_styles` and `get_fill_image`. Translate Paper's CSS output into this repo's conventions, don't paste it. A line-height needs converting on React Native, per [tokens](tokens.md).
- **Generated or shader-driven visuals:** capture them, don't approximate. Screenshot the live element at the frame's exact height and place it as a `paper-asset://` image. A simulator captures the whole screen, so on native crop the capture to the element before placing it. Rebuilding one out of `radial-gradient()` stacks never gets close enough.
- **Syncing tokens between the app and a board:** follow [tokens](tokens.md).
