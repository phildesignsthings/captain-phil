---
name: paper
description: >-
  Draw in Paper Desktop through the paper MCP, from any hand: plans, flows, diagrams and boards of
  options as well as screens. Orient in the file, read what the code already ships before drawing
  a screen, gate a fresh design direction behind a written brief, build a page in one write,
  screenshot each screen once, and work the comment threads.
when_to_use: >-
  Use when any hand would rather draw something out than describe it: a plan, a user flow, a
  diagram, a board of options or a screen. For screens, also use when iterating on a board,
  reproducing coded screens on the canvas, reading exact values out of a Paper file into code, or
  answering comments left on a board. Trigger phrases "draw this in Paper", "map the flow in
  Paper", "sketch the plan on a board", "design this in Paper", "put this on the board", "mock
  some directions", "read this off the board", "work my Paper comments", "make a Paper file for
  this". Where the board is something the user will review or judge, start at show-me, which
  says how the page reads, and draw it here.
compatibility: >-
  Requires Paper Desktop running with the paper MCP server connected. Without it no step here can
  run, so say so rather than describing a board from memory. Any hand can connect it: a hand bot's
  setup prints the server entry for its config. Reads records.design, surfaces.root,
  theme.dir, theme.registry, components.dir, components.registry, components.showcase, docs.local
  and dev.platform from the host file found through captain.json (references/captain-lookup.md),
  falling back to .agents/host.json. Step 2 reads them, and a token sync also reads dev.platform
  and the theme slots. A null or absent slot drops its line from the brief rather than stopping the
  work. With no slot answered at all, step 2 reads the shipped screens directly and the brief says which components it could not
  check. With dev.platform native, values come from the theme file rather than from the running app,
  because a simulator has no DOM to read them off.
metadata:
  suite: captain-phil
  hand: all-hands
  host: [records.design, surfaces.root, theme.dir, theme.registry, components.dir, components.registry, components.showcase, docs.local, dev.platform]
  captain: [products]
---

# Work in Paper

Draw it in Paper Desktop instead of describing it: a plan, a flow, a diagram, a board of options or a screen. Screens are mostly the designer's work. A good result is a page the person can read and pin comments on, made in few Paper calls, because every call rereads the whole session.

A **board** is one artboard on a Paper page. **Lo-fi** is a plain screen with a black border, for the flow. **Hi-fi** is the screen as it will really look. A **slot** such as `docs.local` is one answer in the repo's host file, found through [captain-lookup](references/captain-lookup.md).

## Which steps your job needs

| The job | Steps |
|---|---|
| A new screen direction, or variations on a coded screen | 1 to 7 ([variations](references/by-job.md)) |
| Coded UI rebuilt in Paper as it is | 1, 2, then 4 to 7, [this way](references/by-job.md) |
| A design read into code | 1, 2, [by-job](references/by-job.md), then 7 |
| A plan, a flow or a diagram | 1, then 4 to 7, [this way](references/by-job.md) |
| Syncing tokens | 1, [by-job](references/by-job.md), then 7 |
| Capturing generated or shader visuals | 1, [by-job](references/by-job.md), then 4 to 7 |
| Answering comments on a page | 1, 2 for a screen, 6, then 7 |

## Steps

1. **Open the session:** get your bearings and pick the file and page. [session](references/session.md)
2. **Read what the code already ships,** before drawing a screen whose code is in this repo. [read-the-code](references/read-the-code.md)
3. **Post a design brief and wait for the answer.** [brief](references/brief.md)
4. **Plan the layout** before any write, so the page reads left to right. [layout](references/layout.md)
5. **Build:** a page in one write, then one screenshot of each finished screen board. [build](references/build.md)
6. **Work the comment threads,** where the page has any. [comments](references/comments.md)
7. **Hand back** with:
   - A link, `https://app.paper.design/file/<fileId>/<pageId>`, with the file and page **names**, because node IDs change and names don't.
   - The threads you resolved, and the open ones with the question each is waiting on.
   - Every component the boards invented, so the builder knows what to add before starting.
   - Any new Paper trap you hit, [sent on](references/paper.md#keep-the-notes-current).

## Never

- **Never change anything in the file before the brief is answered,** on a new direction, because a board built against an unstated direction gets rejected whole.
- **Never write small and often,** whatever Paper's own guide says. Write in small groups only when a person is watching live and asks to see it build.
- **Never read back what you just wrote.** The write returns every node's ID beside its layer name.
- **Never move a page to a later divider.** Dividers are the pages that split a file's page list into stages, from new work to settled work. The designer moves a page on by dragging it.
- **Never delete and rewrite a subtree to change its structure.** Move the nodes.
- **Never write a token before reading all of [tokens](references/tokens.md),** because overwriting a value restyles every node bound to it, across the whole file.
- **Never build code from a screenshot.**
- **Never touch code for a coded screen's variations** until the designer picks a direction.

## When you need X, read Y

| Need | Read |
|---|---|
| A board looks wrong: blank, black, clipped, drifting | [looks-wrong](references/looks-wrong.md) |
| A node call misbehaves, or a board seems to have emptied | [nodes](references/nodes.md) |
| A note here disagrees with the tool schemas or Paper's docs | [paper](references/paper.md) |
