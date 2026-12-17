---
name: cut-gates
description: >-
  Cut a scoped gate into legs, each one small enough for one hand to finish in a fresh context:
  one hand, one outcome, its own files and pass lines, in an order where no leg waits on work it
  can't see and no hand reviews its own work.
when_to_use: >-
  Use when a gate has been scoped and its work should go to the other hands, before `run-voyage`
  files anything, or when a leg came back too big and needs cutting again. Trigger phrases "cut
  the gate", "split this into legs", "size the legs", "who does what in gate 3". Do not use it to
  plan the gates themselves; that is the navigator's work.
argument-hint: "[gate-id]"
compatibility: >-
  Reads a gate from the plan: a `## Gate <id>` heading with its goal and pass lines. Without pass
  lines it stops, because a leg with nothing to check can't be judged done.
metadata:
  suite: captain-phil
  hand: first-mate
---

# Cut a gate into legs

A gate is sized for one review. A leg is sized for one hand: the work one hand can finish in a fresh context, within one budget, and prove with its own pass lines. This skill turns the first into a list of the second, so `run-voyage` can send each one out as a card.

In short: read the gate, list the work, give each piece one hand, size it, order it, and check every pass line has a leg.

Where `$1` names the gate, read that one. Where it is empty, ask which gate to cut.

## 1. Read the gate

Find the `## Gate <id>` heading in the plan and read its goal, the files it names and its pass lines. Where the gate has no pass lines, stop and say so: the legs' pass lines come from the gate's, and a leg with nothing to check can't be judged done. Where the designer hasn't agreed the gate's scope, run `confirm-scope` first.

## 2. List the work

Write each piece of work as a verb and what it acts on: "build the settings screen", "record the design decision". One line per piece, nothing merged yet. A review of a piece isn't a line of its own: mark the line it reviews with the hand that reviews it, as step 5 says.

## 3. Give each piece one hand

Give each line to the hand the first mate's driver names for that moment in its Not mine table. The first mate takes none of them. A line that needs two hands is two lines.

## 4. Size each leg

A leg is the right size when all of these hold:

- **One hand, one outcome.** It ends in one thing a person can look at: a commit, a board, a verdict, a doc. Its reviewer, where it has one, is the only other hand on it.
- **Its own files.** The files it may change fit in a short list, and no leg running beside it touches them.
- **No decision halfway.** Where the work needs the designer's call partway through, cut the leg at the call, so the call comes back as the first leg's result.
- **It fits its budget.** Where the hand couldn't finish it in the budget the brief sets, cut it in two.

Merge two lines only where the same hand does both on the same files.

## 5. Order the legs

Put each leg after the legs whose results it needs. A leg whose work needs review carries its review: it names the reviewing hand, which is never the hand that does the work, and it goes build, then review, then done as one card. A leg is done only when its review passed. Two legs may run side by side only where neither needs the other and their files don't overlap, and only one leg that drives a browser runs at a time.

## 6. Check the pass lines

Every pass line of the gate belongs to at least one leg, and every leg has at least one pass line. A gate line no leg proves means a leg is missing. A leg that proves nothing is cut or merged into the leg it serves.

## 7. Hand on the legs

Print the legs as one table, in order, then hand them to `run-voyage`, which writes each brief and reads the fuel before each card.

```markdown
**Gate:** <id and title>

| Leg | Hand | Review | Outcome | Files | Pass lines | Needs |
|:---|:---|:---|:---|:---|:---|:---|
| 1 | <hand> | <the reviewing hand and its test plan, or none> | <the one thing it ends in> | <files> | <gate lines it proves, or its own> | <earlier legs, or none> |
```
