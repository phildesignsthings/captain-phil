---
house_style: true
---

# Work the comment threads

The comments a person leaves on the board are the review channel. For each one, call `list_comment_threads`, then `get_comment_thread`, fix it, and call `set_comment_thread_status`. Resolve each thread as you land it. Fixes follow the batching and screenshot rules in [build](build.md).

1. Convert and record every pin in a frame **before** editing that frame. Offsets are frozen against the layout at comment time, so one deletion or resize throws off every later conversion.
2. Work out what "this" and "and here" mean from the pin, not from the screenshot. Add the pinned node's `worldX` and `worldY` to the thread's `xOffset` and `yOffset`, then match the result against `get_node_info` bounds.
3. Treat two nearby pins with different wording as two complaints until you have read both.
4. Leave a thread **open** where the person still has to decide something. Paper has no reply tool, so anything awaiting an answer goes in your report.
