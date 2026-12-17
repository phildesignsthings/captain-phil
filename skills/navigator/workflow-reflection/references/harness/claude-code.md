---
house_style: true
---

# Workflow reflection in Claude Code

Where Claude Code keeps the transcripts, and how it starts the reading agents. The skill itself stays harness-free; this file and `transcripts.json` beside it hold the Claude Code specifics.

## Where the transcripts are

Claude Code keeps one folder per working directory under `~/.claude/projects/`, named after the path with every character other than a letter or a digit turned into `-`. Each session is one `<session id>.jsonl` file there, and the sub-agents it started sit in `<session id>/subagents/` beside it.

It deletes transcripts older than `cleanupPeriodDays` in `~/.claude/settings.json`, 30 days where the key is absent. That is the setting step 1 offers to raise.

## Digesting them

The digest reads these folders as they are, with no export first:

```bash
node <skill dir>/scripts/digest.mjs <study>/digests "~/.claude/projects/<project folder>*" --user NAME --harness claude-code
```

`--harness claude-code` is the default, so it can be left off. It tells the digest that the Skill tool loads a skill and the Agent tool starts a sub-agent, read from the `claude-code` entry in `transcripts.json`.

## The reading agents

Start each one with an Agent tool call: `subagent_type: general-purpose`, `model: "sonnet"`, and a `prompt` telling it to read its batch's prompt file and follow it exactly. An Agent call with no `model` inherits the session's model, which is the costly one. Set `run_in_background: false`, so the call returns only when the agent has finished. Left unset, Claude Code 2.1.341 ran a sub-agent in the background.

For a phase's sweep, send one Agent call per batch, every one in the same message, so they run side by side.

The trial's total tokens, for step 4's ratio, are the `subagent_tokens` line in the `<usage>` block at the end of the Agent call's result. The transcript stores the same number as `totalTokens`. On Claude Code 2.1.341 that number was the size of the agent's last call, its whole context then, not a sum over its calls: a scorer that read two files reported 40,093, which matched its last reply's input, cache and output tokens, against 183,988 summed over its five calls.

## The usage report

`/insights` writes its report to `~/.claude/usage-data/report.html`. It covers every project on the machine.
