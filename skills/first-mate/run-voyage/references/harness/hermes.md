---
house_style: true
---

# Run a voyage in Hermes

How each harness-specific step of `run-voyage` runs in Hermes. The skill itself stays harness-free. Every Hermes claim here cites the Hermes 1.0 docs page it comes from.

## Running the fuel check

Run `node <skill dir>/scripts/fuel-gate.mjs` with the terminal tool. When a skill loads, its activation message names the skill's folder as `[Skill directory: /abs/path]` [developer-guide/creating-skills, "Referencing bundled scripts from SKILL.md"].

## Running the fuel meter

The meter is `packages/shared/fuel-meter.mjs` in the suite's release checkout; the skills folder a bot reads doesn't carry it. On a hand bot's host it runs on a schedule as the bots' user, so the first mate only reads its file. Where the reading is stale or missing, run it with the terminal tool:

```sh
node <release checkout>/packages/shared/fuel-meter.mjs
```

It needs tmux and a Claude Code login on the same seat as the bots, because the usage screen it reads is Claude Code's. It never answers a folder-trust question, and it stops with an error where one appears.

Any runner on that seat that starts `claude -p --output-format stream-json --verbose` can keep the reading fresh between scheduled reads: pipe the run's output through `node <release checkout>/packages/shared/fuel-meter.mjs --events -`, or point `--events` at a finished run's log. The meter writes the run's `rate_limit_event` only when it's newer than the reading already in the file.

## Filing a card

File each card with `kanban_create`: `title`, `assignee` set to the hand's bot, and the leg's brief as `body`. Leave `parents` out. A card with parents waits in `todo`, and the dispatcher promotes it to `ready` on its own once every parent is `done` [user-guide/features/kanban, "Core concepts" and "How workers interact with the board"], so a card filed to follow another goes out with no fuel read.

A parent link is also how a finished card's summary reaches the next one [user-guide/features/kanban, "Handing context to follow-up cards (the parent link)"]. With no link, nothing carries it, which is why the brief's goal copies in what the leg starts from.

## Hearing back

A gateway agent that files a card from a chat is subscribed to that card's completion and block notifications in the same thread [user-guide/features/kanban, "Enabling tools for a chat agent"]. Read the result with `kanban_show` before checking it against the pass lines.

## Holding a card

The hand bots run with the `cronjob` toolset off, which `setup-bot` writes, so the first mate can't set itself a wake-up. Tell the designer the resume time. The voyage carries on at the first turn after it, starting from the fuel read.

## Fuel questions

The captain-phil plugin's `fuel_left` tool reads the same file and returns each window's percent used and left, its reset and the reading's age in minutes. On a seat with no five-hour window, `session` is `null` and a `note` says so.
