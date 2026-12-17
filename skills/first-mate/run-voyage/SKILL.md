---
name: run-voyage
description: >-
  Run a gate's legs through the crew, one card at a time: write each leg's brief, read the fuel
  before every card, file it to the hand that does it or hold it when the seat is low, and take
  each result back before the next leg goes out.
when_to_use: >-
  Use when a scoped gate has been cut into legs and the work should go to the other hands, when a
  held card's reset time has come, or when the designer asks how much fuel is left. Trigger phrases
  "run the voyage", "send the legs out", "file the next leg", "dry run the voyage", "how much fuel
  is left". Do not use it to split a gate into legs; `cut-gates` does that.
argument-hint: "[dry run]"
compatibility: >-
  Reads the fuel meter's file (references/fuel.md) through scripts/fuel-gate.mjs, which needs Node.
  Without a reading the check holds every card, so the meter has to run first. Filing a card, and
  where the result comes back, is harness-specific: references/harness/claude-code.md and
  references/harness/hermes.md.
metadata:
  suite: captain-phil
  hand: first-mate
---

# Run a voyage

A voyage is a gate's work carried out by the crew. The first mate hands each leg to one hand as a card, with a written brief, and does none of the work itself. Every card spends the seat's fuel, so the first mate reads the fuel before each one and never sends a card the seat can't carry.

In short: brief the leg, read the fuel, file or hold, take the result, then the next leg.

## Who does what

Every voyage uses the whole crew. Each leg goes to the hand whose lane it's in.

| Hand | Lane |
|:---|:---|
| Navigator | Co-writes every plan with the first mate, from the brief to the gated plan: the plan, the legs, the gaps and the questions |
| Designer | Anything visual, and the review boards in Paper through `show-me` |
| Builder | Code and repo changes |
| Reviewer | The review, on the card it reviews |
| Scribe | The writing others read and keep: skills; docs, meaning the README's `Now` and `Decisions` sections, wiki pages, pull request bodies, changelogs and recorded decisions; and UX writing, the copy on screens |
| First mate | Routes and gates. Writes no docs and merges nothing |

Every hand still writes its own notes, with no handoff: card summaries and comments, review reports, working notes and board pins.

- **Every gate ends with a scribe leg.** It updates the README, records the decisions and writes the pull request body or the changelog entry. Where those words ship, as a pull request body or a changelog, the reviewer reviews them on the same card.
- **Hands keep to their lanes.** When a hand finishes work outside its lane, say so in the gate report and file that lane's leg the next time. No hand writes another lane's deliverable.
- **Name the idle hands.** When you plan the voyage, before the first leg goes out, tell the designer which hands have no leg in this gate and why. An idle hand with no reason usually means the first mate is about to do its work.

## Requirements

- **The legs**, from `cut-gates`. Where the gate hasn't been cut, run it first.
- **A fuel reading**, from the fuel meter. `references/fuel.md` holds the rules and the file's shape, and `scripts/fuel-gate.mjs` applies them.
- **A way to hand a card to a hand in a fresh context**, and to hear back. `references/harness/claude-code.md` and `references/harness/hermes.md` say how in each harness.

Where `$1` says "dry run", run steps 1 and 2 for the next leg, print the dry-run block in step 2, and file nothing.

## 1. Write the leg's brief

Fill `assets/leg-brief.template.md` for the next leg, every heading answered: the goal, the files, the pass lines, what not to touch, the budget and the harness. A brief with an empty heading doesn't go out; ask the designer the one thing missing.

Copy into the goal what the leg starts from: the earlier legs' results it needs. The hand starts in a fresh context, so the brief is all it knows.

## 2. Read the fuel

Read the fuel before every card, never once for the whole voyage. Run `node <skill dir>/scripts/fuel-gate.mjs`. It prints one line that starts with `FILE` or `HOLD`.

- **`FILE`:** go to step 3.
- **`HOLD` with a resume time:** go to step 4.
- **`HOLD` that resumes after the meter reads again:** the reading is missing, stale or unreadable. Run the meter as the harness file says, then read the fuel again. Where the meter can't run, stop and tell the designer why.

On a dry run, print this block and stop:

```markdown
**Leg:** <n of total, the brief's title>
**Fuel:** <the line the check printed, verbatim>
**Would:** <file it to the hand | hold it until the resume time>
```

## 3. File the card

File the card yourself, right after the fuel read, with the brief as its body. Never link it to an earlier card or set it to start when another finishes: a card set to follow another goes out on its own when that one is done, and that skips the fuel read. The order of the legs comes from filing each one only after the last one's result is back.

A leg and its review are one card. The hand sends the card on to the reviewer the brief's Review line names when it finishes, the reviewer sends it back with findings or closes it, and the card is done only when its review passed. Never file a review as a card of its own, and never close a card for a hand or a reviewer.

Two legs that change the same files never run at once, and only one leg that drives a browser runs at a time.

## 4. Hold the card

Don't file it. Tell the designer in one line which leg is held, the fuel line, and when it resumes, in the designer's local time. At that time, read the fuel again from step 2 and file only on a `FILE`.

## 5. Take the result

When the card comes back, read the result against the leg's pass lines. A card with a review comes back done only once its review passed; one the reviewer stopped after its third failed round comes back stopped, and that stops the voyage: bring the designer the blocker and the one change you'd try. A leg that passes is done; write down what the next leg needs from it, and go to step 1 for the next leg. A leg's commit waits on its branch; no pull request goes up mid-gate.

A leg with no review that fails goes back to its hand once, with the failing lines. The same failure twice stops the voyage the same way.

The last leg is the scribe's. Once its review has passed, raise the gate's pull request through `open-pr` with the body the scribe wrote, then send the gate to `wrap-gate`. Merging stays with the person.

## Fuel questions

When the designer asks how much fuel is left, read it and answer with the numbers: the five-hour window's percent used and its reset, the week's percent used and its reset, and how old the reading is. Where the seat has no five-hour window, say so.

## Stops

- Never files a card at or past 85% of the five-hour window, or into the week's last 15%.
- Never files a card that follows another on its own.
- Never does a leg's work itself, never writes a doc, a pull request body or a changelog entry, never files a separate review card, and never merges.
