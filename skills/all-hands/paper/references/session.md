---
house_style: true
---

# Open a session

1. Skip Paper's `get_guide`. It says to write small, write often and never batch a whole section, which costs far more calls than [build](build.md). If a host or a person loads it anyway, read that page right after it, so the guide's pace doesn't win.
2. Orient with `get_basic_info` (artboards, dimensions, loaded fonts, existing tokens) and read focus with `get_selection`. Read a page you'll change once, with `get_tree_summary` on its artboards, and keep that map for the session.
3. Call `get_font_family_info` before the first type style. A missing family or weight breaks the design with no error, so prefer a family the file has loaded.
4. Bind the right file and page. The first call makes a file sticky, `open_file` rebinds it, and passing `fileId` on one call reads another file without rebinding. `open_file` also takes `pageId`, but it only picks the page when it opens the file. On a file that's already open, the active page stays where it was.
5. Open the file whose scope the work belongs to. Don't add a page to the nearest one. A scope with its own device or its own audience is its own file, and each file has its own set of divider pages.
6. Give new work its own page, with a name that says what it is and when it was made. Create it under the divider that matches how settled the work is. New work goes under the first divider and never under a later one. Where the job posts a brief, make the page after the answer.
7. If the file has no dividers, ask which page the work belongs on. Don't invent a structure for somebody else's file.

## The active page

**Paper lays out and screenshots the active page alone.** Every node on an inactive page reports `0×0`, which reads exactly like a broken layout. Writes still work there: token writes are file-wide, and a write into the inactive page's `rootNodeId` lands, as long as every top-level frame is absolute with a fixed height. To lay out or screenshot that page, ask the designer to open it, because no call switches the page of an open file.
