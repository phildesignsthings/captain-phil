---
house_style: true
---

# Lay the page out

A page the person reviews (a board of options, finished work or a plan) follows `show-me` § 4 for how it reads and what it leaves out: sticky notes, the summary, rows, and a repeated pattern shown on a few screens only. Where its rules and this page's differ, `show-me` wins.

A page reads **left to right for the flow and top to bottom for a screen's states**. A **band** is a header with the rows of boards under it. Take a board's numbers from one the page already holds, off the tree map you read when you opened the session, and don't work them out again.

The board sizes are for screens. A plan, flow or diagram keeps the same reading order, band headers and note rules, and sizes its boxes to what they hold.

| What | Value |
|---|---|
| A lo-fi screen board | 390 × 844 for a phone, the background token as the ground, the largest radius, 2px solid black border |
| A hi-fi screen board | the device's own frame, 393 × 852 for a phone, a literal white ground, no border and no radius |
| The next screen in the flow | board width + an 80 gutter in x, so 470 at a 390 board |
| A state of that screen | board height + a 100 gutter, in y, in the parent's own column, so 944 at an 844 board |
| A band header's top to its first board's top | 316, whatever the header's own height is |
| The last board of a band to the next band header | 400 |
| A band header's width | the first column's left edge to the right edge of the band's rightmost thing, note or board |
| A note | 280 wide, `height: fit-content`, 16px padding, the base radius, a 1px border |
| A note's slot | the board grid, at the same 470 in x and 944 in y the boards take |
| A band header's box | white fill, 2px solid black outline, the largest radius, the section spacing as padding |

## Boards and bands

- **Every board in a band is a screen, and the band reads as a flow.** A component specimen, a state chart or a legend goes in a note, because a column of specimens makes the designer rebuild the journey from parts.
- **A state board** takes its parent's name plus a letter (`A4` gives `A4a`, `A4b`, `A4c`) and hangs under the parent, never in a spare slot to one side.
- **A band header** says what the band is on the left and the date it was last updated on the right. Nothing else goes in the bar: no eyebrow, kicker or hairline label.
- **400 between bands is the number that gets missed.** Without it the page reads as one field of boards with no groups.
- **Move bands, not single boards,** when a column needs another row. Move each band's header, boards and notes together by one row pitch.
- **Lo-fi and hi-fi are different rows, and the frame marks which.** Never restyle a lo-fi board into a hi-fi one. Clone it and leave the original, so the two read as before and after.
- **A look round gets its own page,** because how a screen looks is a separate question from how its flow runs. Clone the lo-fi board onto it as the base, at the left of the row, and name each hi-fi direction after the look it tries, not the screen.
- **A board holds only what the screen shows.** A footnote explaining the design is a note. A line of interface copy that states a design ruling is the same mistake, written to look like product text.

## Notes

- **One thought per note:** a tag, a headline that states it, and a short paragraph of source and reasoning. A note with four paragraphs is four notes.
- **A note sits in the board grid, not in a side rail.** It takes a board slot at the same 470 and 944 pitch. Use an empty slot inside the band next to the board that prompted it. Once the band is full, start new columns past the last board and widen the band header to cover them.
- **The name carries the note's state, and the colour only repeats it.** Name it `Note · CHANGED <id> — <headline>` or `Note · GAP <id> — <headline>`, numbering ids per state across the page. Never drop the word and leave the fill to say it.
- **A gap that closes keeps its id and changes its word:** `GAP G2` becomes `Note · CHANGED G2 closed`. A new number would cut the answer off from its question.
