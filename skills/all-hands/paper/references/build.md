---
house_style: true
---

# Build: a page in one write

[one-write](one-write.md) is a worked example, a screen board and its notes in one call. Read it before your first write in a session.

1. Plan the page before any call: its boards and notes, their numbers from [layout](layout.md) and their copy.
2. Write them as top-level frames into the page's root node (`rootNodeId` from `get_basic_info`, `mode: "insert-children"`). Each frame becomes an artboard, placed by its own `position: absolute`, `left` and `top` and given a fixed height, so nothing needs `create_artboard` or moving afterwards. Write a page in one call, or one call per band where the page is big.
3. Shape the script as `const`s, then ONE JSX fragment as the last statement, because Paper rejects a fragment wrapped in an IIFE or a `{}` expression. Repeated rows and notes come from data arrays and `.map`.
4. Style with real CSS: flex layouts and containers, `var(--token)` inline with [the file's own tokens](tokens.md), and no utility classes. Units are `px` for font size, `em` for tracking, `px` for line height.
5. Screenshot each finished screen board once, at 1x, one call at a time, on the board's own node ID. Review spacing, type, contrast, alignment, fit and repetition.
6. Fix everything the screenshot shows in one more call: a `write_jsx` in `replace` mode on the part that's wrong, or one `update_styles` with every change in its list. A third pass needs a reason you can name.
7. Never screenshot the page itself. `get_screenshot` refuses a page's root node, so "one screenshot" always means one board. The board shots are the page's check, so take no extra ones at the end.
8. Batch the small tools too. `update_styles`, `set_text_content`, `rename_nodes` and `delete_nodes` each take a list, so make one call per kind of change, never one per node.
9. Call `finish_working_on_nodes` when you pause or finish.

## Reuse

- **Repeat a node** with `duplicate_nodes`, then the batched edits above. Where each copy needs a set place in the order, clone inside `write_html` instead, as [nodes](nodes.md) says.
- **Reorder and reparent** with `move_nodes`, which keeps node IDs and existing references valid.
- **Paper components** are in public beta, worked through `write_jsx_component`, `get_jsx_component`, `export_jsx_component`, `set_component_link`, `update_props` and `reset_overrides`. Read https://paper.design/docs/components and the shipped tool schemas before making or editing one, because this skill holds no components workflow yet.
