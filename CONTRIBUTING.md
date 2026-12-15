---
house_style: true
---

# Contributing

Only collaborators open pull requests here. [AGENTS.md](AGENTS.md) holds the rules for editing the repo, and every one of them applies to the changes below. Run `npm run guard` before every commit.

## How to change a hand

A hand is one member of the crew: the first mate, navigator, designer, builder, reviewer or scribe. It is a folder, `skills/<hand>/`, holding its skills and its driver, `skills/<hand>/<hand>-mode/SKILL.md`. The driver is the hand's role card, and a hand bot loads exactly what it lists: its own skills, the all-hands skills, and the skills in its `metadata.borrows`.

### Add a skill to a hand

1. Add the skill by [Adding a skill in AGENTS.md](AGENTS.md#adding-a-skill), in `skills/<hand>/`.
2. Add a row to the driver's Mine table saying when the skill runs.
3. Where the work it does used to sit under another hand's Not mine, update that row.

### Move a skill to another hand

1. `git mv skills/<old>/<skill> skills/<new>/<skill>`, and set `metadata.hand` to the new hand.
2. Move its name to the new hand's bullet in the `## Hands` section of `skills/all-hands/articles/references/articles.md`.
3. Move its row from the old driver's Mine to the new driver's Mine, and add a Not mine row to the old driver naming the new hand.
4. Run `npm run guard`. Every skill of the old hand that still names the moved skill now fails the borrow check. Give each one a borrow line (below), or reword the step to hand the moment to the new hand.
5. A borrow line naming the moved skill stays valid, since a borrow names the skill, not the hand. The exception is a skill that moved into the borrowing hand itself or into all-hands: that hand loads it already, so the guard fails the line, and it comes out.

Installs are flat, so a move changes nothing in a consuming repo.

### Let a hand call another hand's skill

1. Add the skill's name to the driver's `metadata.borrows`.
2. Add it to the driver's Borrows part, saying what the hand uses it for. Where it only names the skill to point the work elsewhere, say so.

The borrow check fails a skill that names another hand's skill, in backticks or as a slash command, without that borrow line. A hand bot can't load a skill it doesn't borrow, so the line is what makes the call work.

### Let a hand drive a harness

Only the builder drives a coding harness by default. Any other hand drives one only through a line in its driver's Borrows part that names the harness and its limits: the brief it gets, its worktree, its budget, and that the inner run sees only the hand's skills.

### Change a driver

- Keep the seven parts, in order: Mine, Gets, Hands on, Borrows, Not mine, Stops and Model. The driver-shape check fails a part missing, out of order, or added.
- `metadata.borrows` is a list, `[]` for a hand that borrows nothing.
- `metadata.model` is a tier, `strong` or `fast`, never a model name. Each package maps the tier to a model. Strong is for the interview, the plan and the review; fast is for building and reading.
- Every driver's Stops keeps pirate voice out of anything people at work read.

### After the change

1. Add a line to `CHANGELOG.md`.
2. Run `npm run guard`, `npm run guard:selftest` and `npm run test:packages`.
3. Where the guard's smoke reminder names a skill, run that skill's smoke test in Claude Code and in Hermes before the change merges.
4. A hand bot keeps the config it was set up with. After a release, run `setup-bot` for each changed hand again, lock its skills, and run `lock-check`.
