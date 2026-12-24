---
name: run-voyage
description: >-
  Run a gate's legs through the crew, re-deciding at every wake: triage what waits, read the
  fuel, file as many legs as the road's lanes allow by how heavy each is, hold the rest with a
  one-line reason, and take each result back.
when_to_use: >-
  Use when a scoped gate has been cut into legs and the work should go to the other hands, at every
  wake while legs are out (a card done or stopped, a message from the designer), when a held leg's
  resume time has come, or when the designer asks how much fuel is left. Trigger phrases "run the
  voyage", "send the legs out", "file the next leg", "dry run the voyage", "how much fuel is left".
  Do not use it to split a gate into legs; `cut-gates` does that.
argument-hint: "[dry run]"
compatibility: >-
  Reads the fuel meter's file (references/fuel.md) through scripts/fuel-gate.mjs, and counts the
  board's lanes through scripts/lane-check.mjs; both need Node.
  Without a reading the check holds every card, so the meter has to run first. Filing a card, and
  where the result comes back, is harness-specific: references/harness/claude-code.md and
  references/harness/hermes.md.
metadata:
  suite: captain-phil
  hand: first-mate
---

# Run a voyage

A voyage is a gate's work carried out by the crew. The first mate hands each leg to one hand as a card, with a written brief, and does none of the work itself. Every card spends the seat's fuel, and the fuel has to last the whole five-hour window, so the first mate decides again at every wake what runs, what waits and how wide the road is.

In short: triage, read the fuel, fill the free lanes, hold the rest with a reason, take the results. This is active management, not a chain: nothing goes out just because something else finished.

## Requirements

- **The legs**, from `cut-gates`. Where the gate hasn't been cut, run it first.
- **A fuel reading**, from the fuel meter. `references/fuel.md` holds the rules and the file's shape, and `scripts/fuel-gate.mjs` applies them.
- **A way to hand a card to a hand in a fresh context**, and to hear back. `references/harness/claude-code.md` and `references/harness/hermes.md` say how in each harness.

Where `$1` says "dry run", run steps 1 to 3, print the dry-run block in step 3, and file nothing.

## 1. Triage at every wake

A wake is any turn while legs are out: a card done or stopped, a message from the designer, a held leg's resume time. Rank every leg that's waiting, in this order:

1. **What blocks other work.** A leg whose result other legs need goes first. A leg waiting on the designer, a client or a review stays parked, and its lane stays free.
2. **What the designer needs next.** Their next review or decision, so their next look is always ready.
3. **What the client was promised.** A date someone outside the crew holds outranks a nice-to-have.
4. **Everything else waits.**

Then mark each leg **heavy** or **light**. Heavy legs churn: drawing in Paper, a build that runs the dev server, a long review. Light legs are short: a line of docs, a quick check, a small fix. The weight goes on the card when it's filed, as a `[heavy]` or `[light]` tag at the start of its title, so any first mate can count it without reading the brief.

Mark each leg that draws in Paper too. The Paper app is one shared desktop process, so at most one leg draws in it at a time across the whole crew. Such a leg is filed with `[paper]` right after its weight tag, as in `[heavy] [paper] Leg 2 of 4: draw the empty states`, and its brief's Paper line says yes.

## 2. Write the brief

Fill `assets/leg-brief.template.md` for each leg you mean to file, every heading answered, its weight and Paper lines included. A brief with an empty heading doesn't go out; ask the designer the one thing missing.

Copy into the goal what the leg starts from: the earlier legs' results it needs. The hand starts in a fresh context, so the brief is all it knows. Keep it to what the leg needs: the plan's section for this leg, the rules it touches, and a few lines summing up any long thread, never the whole plan or every comment.

## 3. Read the fuel

Read the fuel at every wake, before any card. Run `node <skill dir>/scripts/fuel-gate.mjs`. It prints one line that starts with `FILE` or `HOLD`.

- **`FILE`:** the line ends with the road's width, such as `road: 2 heavy lanes, 4 light (on pace, 30% of the window gone)`. Go to step 4.
- **`FILE` on a stale reading:** the reading is more than 30 minutes old but under 6 hours, so the check decided on it anyway, says `stale reading` and keeps the road to one heavy lane and two light. File as for `FILE`, and take a fresh reading as the harness file says so the next wake reads fresh. Where it can't, say so in the wake's note.
- **`FILE` on one lane in all:** the reading is more than 6 hours old. The check still decided on it, and the road is one leg at a time, heavy or light, so the voyage slows rather than stops. Take a fresh reading as the harness file says, and tell the designer the meter has stopped reading.
- **`HOLD` with a resume time:** the seat is at 85% or more. File nothing, let running legs finish, and go to step 5 for every waiting leg.
- **`HOLD` that resumes after the meter reads again:** the reading is missing, unreadable or dated ahead of the clock. Take a fresh reading as the harness file says, then read the fuel again. Where it can't be taken, stop and tell the designer why.

The road narrows to one heavy lane at 60% of the five-hour window, and earlier whenever the window is being spent faster than its hours pass. That's what spreads the fuel over the whole window.

On a dry run, print this block and stop:

```markdown
**Fuel:** <the line the check printed, verbatim>
**Would file:** <each leg, its hand and weight, in triage order>
**Would hold:** <each leg, and its one-line reason>
```

## 4. File into the free lanes

The lanes belong to the whole board, not to this gate. Other gates' first mates file legs too, and a first mate that counts only its own chain lets every gate fill the road at once. Before filing a leg, or waking a held one, run `node <skill dir>/scripts/lane-check.mjs --weight <heavy|light>` with the board's cards on stdin (the harness file says how to list them). It counts every running or in-review card by its tag, whichever first mate filed it, against the road's width from the fuel, and prints one line that starts with `FILE` or `HOLD`. An untagged card counts as heavy. Where the road says `lanes in all`, count every running leg against that number, whatever its weight.

Pass `--paper` as well when the leg being filed or woken draws in Paper. The check then holds it while any running or in-review card holds Paper, and says who. A card holds Paper when its title has the `[paper]` tag or its brief says `**Paper:** yes`. Otherwise a brief that says `**Paper:** no` doesn't hold it. Otherwise it holds when the brief's Hand line says designer or the card is assigned to the designer. Failing both, it doesn't when the Hand line names the navigator, builder, reviewer or scribe. A card with neither a Hand line nor a Paper tag or mark holds it too, unless it's running and assigned to the navigator, builder or scribe, because review moves a card off its designer. Where there is no shared board to check, keep the same rule among your own legs.

File the top-ranked waiting legs while the check says `FILE`, right after this wake's fuel read, with the brief as each card's body and its tags on its title. Never link a card to an earlier one or set it to start when another finishes: a card set to follow another goes out on its own, past the triage and the fuel read.

A leg and its review are one card. The hand sends the card on to the reviewer the brief's Review line names when it finishes, the reviewer sends it back with findings or closes it, and the card is done only when its review passed. Never file a review as a card of its own, and never close a card for a hand or a reviewer. A review stays in its leg's lane.

Two legs that change the same files never run at once, and only one leg that drives a browser runs at a time.

## 5. Hold the rest, with a reason

Every leg not filed gets one line where the harness file says, so nobody reads it as stuck: `held · <leg> · <reason>`, such as "waiting on board A's review", "waiting for a lane" or "fuel at 86%, resumes 14:02". A leg the lane check holds says "waiting for a lane" and who holds the lanes; the harness file says how the first mate looks again when another gate's leg frees one. Give a fuel hold's resume time in the designer's local time. Held isn't stalled: the next wake decides again.

## 6. Take the result

When a card comes back, read the result against the leg's pass lines. A card with a review comes back done only once its review passed; one the reviewer stopped after its third failed round comes back stopped, and that stops the voyage: bring the designer the blocker and the one change you'd try. A leg that passes is done; write down what later legs need from it. Where the leg made a commit for a pull request, raise it through `open-pr` once the review has passed; merging stays with the person. Then go back to step 1.

A leg with no review that fails goes back to its hand once, with the failing lines. The same failure twice stops the voyage the same way.

When the last leg is done, the gate goes to `wrap-gate`.

## Fuel questions

When the designer asks how much fuel is left, read it and answer with the numbers: the five-hour window's percent used and its reset, the week's percent used and its reset, the road's width, and how old the reading is. Where the seat has no five-hour window, say so.

## Stops

- Never files a card at or past 85% of the five-hour window, or into the week's last 15%.
- Never runs more heavy or light legs at once than the road's lanes allow, counted across the whole board, not just this gate.
- Never runs two legs that draw in Paper at once, across the whole crew.
- Never files a card that follows another on its own.
- Never does a leg's work itself, never files a separate review card, and never merges.
