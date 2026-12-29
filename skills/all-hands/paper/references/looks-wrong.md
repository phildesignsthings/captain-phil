---
house_style: true
---

# A board looks wrong

- **Every node reports `0×0` and `get_screenshot` returns nothing:** somebody clicked to another page. It looks like a broken layout and isn't. [The active page](session.md#the-active-page)
- **A screenshot of a fill-less nested frame comes back on a black backdrop.** The artboard's own `backgroundColor` is not composited when you shoot a descendant, so a light theme reads as dark-on-dark and looks like every colour token failed. Shoot the artboard, or give the section frame its own `backgroundColor`.
- **An image fill stored as `background-size: round(100%, 0.5px)` renders zoomed and cropped.** Paper's own pixel-snapping wrapper does not resolve to `100%`, so a placed screenshot comes back as a tight centre crop of itself. It reads as "someone replaced my reference with a detail shot", not as a sizing bug. `get_fill_image` still returns the full, correct asset, so the asset is not the problem. Set `backgroundSize: "contain"` explicitly via `update_styles` (batch every image node on the board; find them with `find_nodes({filters:[{styleName:"background-size", styleValue:"*round*"}]})`).
- **Clipped content:** set the artboard to `height: "fit-content"` via `update_styles`. Don't guess a new fixed height, and don't delete the frame and start over.
- **Repeated rows need fixed-width slots:** `width` + `flexShrink: 0` on icons and trailing actions, even where a slot is empty in some rows. Gap alone will not hold vertical lanes. Trace a vertical line through the icons in the board's one screenshot to verify.
- **Icons render dark on dark** because `stroke="currentColor"` doesn't inherit. Set `stroke="var(--color-…)"` explicitly on the `<svg>` **and** every child path.
- **`fill` doesn't cascade from `<svg>` to its children either.** `fill="none"` on the root leaves child paths filled black, which reads as a broken icon. Set `fill="none"` on every path, or fix after the fact with `update_styles` on the child SVG nodes.
- **`color-mix()` is not evaluated.** Paper keeps the FIRST colour and drops the mix. It is not reported as invalid and the element does not go black, so `color-mix(in oklab, #F00 50%, #FFF)` paints solid `#F00` and reads as a value someone typed wrong. This matters because it is the obvious way to express a token at partial alpha (`var(--color-border)` at 30%), which is how most app surfaces are authored. **To render a token at alpha, nest instead:** a `position: absolute` fill child carrying `backgroundColor: var(--token)` + `opacity`, with the content in `position: relative` siblings over it. Putting the opacity on the container itself fades its text too.
- **CSS gradients in `background-image` don't render, and the element goes black.** `repeating-linear-gradient`/`linear-gradient` silently fail and take any `backgroundColor` with them. Build grids and stripes from real flex children, or set a flat `backgroundColor`.
- **Inline `<span>` styling is flattened.** Paper has no rich text, so a coloured or weighted span inside a text element loses its styling and inherits the parent's. Split the run into sibling text nodes inside a flex row with `align-items: baseline`.
- **Wide multi-frame screenshots come back empty** (~6,000px+), so shoot one frame at a time.
- **Reference assets by absolute path:** `<img src="paper-asset:///…/assets/…">`.
- **A lane needs `minWidth: 0`.** `flex-grow: 1; flex-basis: 0` loses to the min-content floor when the child text is `white-space: nowrap`, so repeated rows drift by content length. Where the screenshot shows drift, find the row by comparing widths from `get_tree_summary`, not by eye.
