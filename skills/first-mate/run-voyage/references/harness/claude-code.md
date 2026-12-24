---
house_style: true
---

# Run a voyage in Claude Code

How each harness-specific step of `run-voyage` runs in Claude Code. The skill itself stays harness-free.

## Running the fuel check

Run `node <skill dir>/scripts/fuel-gate.mjs` with the Bash tool. The skill's folder is the one its `SKILL.md` loaded from: `.claude/skills/run-voyage/` in the project, or `~/.claude/skills/run-voyage/` for a global install.

## Running the fuel meter

The meter is `packages/shared/fuel-meter.mjs` in a checkout of the suite; it isn't part of the installed skill. It needs tmux. It opens `claude` in a private tmux server, closes any one-time notice with Escape, types `/usage`, reads the screen and writes the file the check reads:

```sh
node <suite checkout>/packages/shared/fuel-meter.mjs
```

It starts `claude` in the folder it's run from, or in `--cwd <dir>`. It never answers a folder-trust question: where one appears it stops, and you open `claude` in that folder once yourself and trust it. A run takes a few seconds and spends no tokens, since `/usage` sends no prompt.

`claude` must be signed in to the seat's plan in the shell that runs the meter. The meter asks `claude auth status` first and stops where it says no, and it stops too where the Usage tab stays drawn with no plan usage on it, which is how a signed-out `claude` draws it. Where the settings panel opens on another tab, the meter steps right to Usage itself.

### Feeding it a run's stream

A `claude -p` run started with `--output-format stream-json --verbose` prints a `rate_limit_event` with the seat's windows, so a run keeps the reading fresh for free. Pipe the run through the meter, which writes each event as it arrives:

```sh
claude -p "<prompt>" --output-format stream-json --verbose | tee run.jsonl | node <suite checkout>/packages/shared/fuel-meter.mjs --events -
```

Or read a finished run's log with `--events run.jsonl`. Either way the file takes the event only when it's newer than the reading already there.

## Filing a card

A card is one subagent per leg, started with the Agent tool. Its prompt is the leg's brief, whole, plus one line naming the hand's driver to load, `<hand>-mode`. Run it in the foreground and wait for its result before the next fuel read; in Claude Code that wait keeps the road to one lane, whatever width the check allows. A session has no shared board, so it skips the lane check, and the first mate keeps the one-Paper-leg rule among its own legs. A subagent starts in a fresh context and can't see this chat, so the brief carries everything it needs.

Where the brief's Review line names a reviewer, the review lane runs by hand in the same leg. When the hand's subagent returns, start a reviewer subagent with the brief, the hand's result and one line naming the reviewer's driver to load, as for any hand. On a pass the leg is done. On a fail, start the hand's subagent again with the brief and the reviewer's findings, then the reviewer again. After the third failed round, stop the voyage for the designer.

## Holding a card

A session has no clock of its own to wake on. Tell the designer the resume time and stop. The voyage carries on when they say so after that time, starting from the fuel read.

## Fuel questions

Read the file the check reads and give its numbers, or run the check and give its line.
