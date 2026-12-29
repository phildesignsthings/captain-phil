---
house_style: true
---

# Read what the code already ships

Do this before the brief, never after. A board drawn from the Paper file's tokens alone specifies components that don't exist and variants a component can't do. Nothing catches that until build time, after the designer has approved the board.

Find the repo's host file first, through [captain-lookup](captain-lookup.md).

1. Read the screen's design record, found through `records.design`. The section holding its named rules is the list of designs already rejected for this screen.
2. Read the theme the screen pins, out of `theme.registry` and the file it names in `theme.dir`, for the values behind the tokens the board uses.
3. Read `components.registry` for which base components are installed, and open `components.showcase` where a variant's real range matters. Where `components.registry` is `null`, list `components.dir` instead. Where `dev.platform` is `native`, the showcase is a deep link, opened on the simulator through `verify-ui`.
4. Open the screens that ship under `surfaces.root`, and read the components the new board sits beside.
5. Check `docs.local` for the repo's own reference board before drawing the first one from scratch.
6. Name in the brief every component the board reuses, and every one it invents. An invented component is a decision the designer makes knowingly, and the builder adds it to the app.

Where a slot is `null` or absent, drop its line, and say in the brief which of these you couldn't check. A board built against an unread design record proposes again something already rejected.

**A board may propose what the code can't do yet, as long as it says so.** A board that invents a variant without saying reads as buildable, and the cost lands on whoever builds it.
