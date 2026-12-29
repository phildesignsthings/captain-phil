---
name: show-me
description: >-
  Put anything the user has to judge in front of them as something they can see, move or hold,
  instead of describing it in words: visual options before a decision, finished work for review,
  and larger plans. Recommend a medium, make it, and lay a review board out so it explains itself.
  Paper is the default for review and plans, drawn through the paper skill.
when_to_use: >-
  Use whenever you are about to hand the user something to judge or give feedback on. Visual
  options before a decision: a layout, a hierarchy, a motion curve, the size of an effect, a
  speed, a touch target. Finished work for review: an audit, a list of nits, screen captures, a
  build. A larger plan: a gated plan, a flow, a proposal. Also use when you catch yourself
  describing a visual option in a sentence, or about to send a review as a markdown file alone.
  Trigger phrases "show me", "draw it", "I can't picture it", "give me options", "let me see it",
  "put it on my phone", "put it in Paper", "review board", "let me review it".
compatibility: >-
  Reads dev.start, dev.url and dev.platform from the host file found through captain.json
  (references/captain-lookup.md), falling back to .agents/host.json. Without them, start the app the
  way the repo's readme says and quote the address it actually bound. With dev.platform native, a
  link to the running app means a deep link plus taps, as decision-request describes. A Paper board
  needs Paper Desktop with the paper MCP connected; without it, say so and offer HTML instead.
metadata:
  suite: captain-phil
  hand: all-hands
  host: [dev.start, dev.url, dev.platform]
  captain: [products]
---

# Show me

Anything the user judges in words, they take on trust. This skill turns it into something they can open and leave feedback on, and leaves the asking to `decision-request`. It covers three jobs:

- **Options** before a decision: sections 1 to 3.
- **Finished work for review**, such as an audit, nits, captures or a build: section 1, then section 4.
- **A larger plan**, such as a gated plan, a flow or a proposal: section 1, then section 4.

Paper is the default for review and for plans, because the user can pin a comment on the exact spot. `paper` is the drawing tool underneath: it owns how to work the canvas, and this skill owns how the page reads.

## 1. Recommend a medium

Pick the row that fits what the user is judging.

| What is being judged | Medium | What you make |
|---|---|---|
| Finished work: an audit, nits, captures, a build's screens | Paper, a review board | One page laid out as section 4 says, through the `paper` skill |
| A larger plan: a gated plan, a flow, a proposal | Paper, a review board | One page laid out as section 4 says, through the `paper` skill |
| Layout, hierarchy, density, where copy sits, inside the design system | Paper, three options | Three boards side by side on one page, through the `paper` skill |
| A look past the design system, a new visual idea, or open exploration | HTML, three options | One local HTML page with the three options side by side, free of the design system where the user asked to explore |
| Anything interactive, responsive or with states | HTML, three options | One local HTML page with the three options side by side, each one working |
| Motion, timing, easing, the size of an effect | HTML with controls | One local HTML page with a slider per value and a button that copies the settings |
| A change to the running app, where each option is cheap to build | The app on its dev server | A link to each option at the address `dev.start` bound |
| Size, speed, smoothness, touch, anything a real screen decides | A Release build on the user's phone | The build installed, and the taps to reach each option |

Then ask in one line, before making anything: "I'd show this as X, because Y. Or would you rather see it as Z?" Skip the ask where the user already named a medium, and for a review or a plan in Paper, which is the default.

## 2. Make the options

1. Make every option to the same finish, because a rough option next to two polished ones loses for the wrong reason.
2. Label each option on the option itself, with a letter and a name of two or three words.
3. Use the project's own components, tokens and copy, where the project has them and the user has not asked to explore past them.
4. Put your recommended option first.
5. Write each HTML page as one self-contained file in a fresh temporary folder, outside the repo's tracked files.
6. Give each slider its unit and its live value, set its starting value to your recommendation, and make the copy button produce JSON that names each value.
7. Open each option yourself and confirm it shows what the label says, before anyone else sees it.

A page of options in Paper follows section 4 too. Its options already sit side by side, so it stays one wide row.

## 3. Hand off the ask

Invoke `decision-request` to write the ask. It adds the link or the path, the steps that reach each option, and the recommendation.

Where an HTML page is for looking at rather than for using, offer in the same ask to paste it into Paper through the `paper` skill, so the user can leave comments on it. Paper limits how far a creative exploration can go, which is why the options start in HTML.

Where the user pastes settings back from a slider page, write the values into the spec or the code exactly as pasted.

## 4. Review board

A review board is a Paper page the user reads to judge finished work or a plan. **The board explains itself:** the user gives feedback from the canvas alone, never with a markdown file open beside it.

### Notes on the canvas

1. **Put every note on the canvas as a sticky note, beside the thing it's about.** It carries the ID and at most two short lines: what's off, and the fix.
2. **Colour each sticky by its kind or its severity,** one colour per kind, and say what each colour means in the summary.
3. **Never pin a bare ID** with the note itself kept in a file. An ID and a dot tell the user nothing.
4. **Keep the markdown as the record behind the board.** It holds the evidence and the long form, and the board holds what the user needs to judge.

### The summary

1. **Put a summary at the top-left of the page,** where reading starts.
2. **Fill it with one-line stickies:** the top ten findings, or the decisions to make.
3. **Number each question for the user, and letter its choices,** with your recommendation as choice a.

### Rows, left to right

The page reads like a page of text: left to right, then down.

1. **A section is one group of boards,** such as one screen, one state, one gate or one band.
2. **Put four or five sections side by side in a row,** and fewer when each one is big.
3. **Start the next row below** once a row is full.
4. **Give each row a short label** at its left.
5. **Leave a bigger gap between rows than between sections,** 400 between rows against 200 between sections, so each row reads as one line.
6. **Never stack every section in one tall column.** A page of fifteen screens or forty nits in one column makes the user scroll to compare.
7. **A page whose sections are already wide stays one wide row,** such as three options of a theme or four directions side by side.

### Brevity

1. **Write a few words per line,** and no paragraphs on the canvas.
2. **Show a picture rather than a sentence,** where one exists: a capture, a crop, an arrow.

### Lean

1. **Show only what the user needs to judge.** Leave out the evidence that led you there; it lives in the record. A pattern that repeats across screens gets two or three examples and one line naming the rest, never a redraw on every screen.
2. **Cap the page at about twenty boards.** Past that, cut it, or split it into pages by row.
3. **Draw it on a budget,** as the `paper` skill's build page says: the page in one write, or one per row, and one screenshot per finished screen board. There is no whole-page shot, because `get_screenshot` refuses a page's root node.
4. **Give one link straight to the page,** from the `paper` skill's handoff, paired with the file and page names.

### Before handing it over

Close the markdown and read the board alone. Could the user give feedback from the board alone? Where they couldn't, fix the board, not the file. A reviewer checking the board does the same, and fails a board that needs the file to make sense.
