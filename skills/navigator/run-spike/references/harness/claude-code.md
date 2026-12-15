---
house_style: true
---

# Agent spikes in Claude Code

How a Claude Code worker runs in a spike case: the runner command, the stream, the hook logger and the operator's settings it inherits. `references/agent-cases.md` says what every agent case needs; this file holds the Claude Code specifics.

## The runner command

```bash
node <skill dir>/scripts/run-case.mjs .context/spikes/<spike> q1-session-id --cwd <scratch repo> -- \
  claude -p "<prompt>" --session-id <uuid> --output-format stream-json --verbose \
  --model <model id> --effort low --permission-prompts none --max-budget-usd 0.50 --strict-mcp-config
```

- **`--session-id`** takes a lowercase UUID you generate, so a case can check which session did what. `uuidgen | tr A-Z a-z` makes one on macOS.
- **`--output-format stream-json --verbose`** writes one JSON event per line to `stdout.txt`.
- **`--permission-prompts none`** makes a call that would prompt fail rather than hang.
- **`--max-budget-usd`** stops a looping case. It does not hold spend to the cap, because the cap is checked after each turn and a run can stop well past it.
- **`--strict-mcp-config`** skips the operator's MCP servers. Drop it only where the question is about them.

## The stream

The `init` event names the model and the loaded tools. Each `assistant` event carries token usage. The `result` event carries cost, turns and permission denials.

## The hook logger

Add a `PostToolUse` hook to the scratch repo's `.claude/settings.json` that runs `scripts/log-hook.mjs`. The worker inherits `SPIKE_CASE_DIR` from `run-case.mjs`, so the script needs no argument, and the log lands beside the stream where the reset never touches it:

```json
{
  "hooks": {
    "PostToolUse": [
      { "hooks": [{ "type": "command",
        "command": "node <skill dir>/scripts/log-hook.mjs" }] }
    ]
  }
}
```

Where the session building the rig can't write into the scratch repo's `.claude/` folder, as a headless session can't without a prompt, put the same JSON in the spike folder and pass it to the worker with `--settings <file>`. Both ways logged the worker's tool calls, each with its session id, on Claude Code 2.1.341.

`PostToolUse` fires only for a call that succeeded. On 2.1.341 a Bash call that failed left no line in the log, so the log undercounts a case's tool calls by its failures. Count calls from the stream, and use the log for which session made them.

## Where the operator's setup leaks in

- **User-level skills load before the scratch repo's.** A stub skill in the scratch repo's `.claude/skills/` loses to a skill of the same name under `~/.claude/skills/`. Read the `Skill` tool results in the stream to see which copy ran.
- **The permission mode comes from the operator's settings.** A worker inherits the default mode in `~/.claude/settings.json`. Record which mode each case ran under, and pass `--permission-mode` on every case that tests permissions.
- **User-level MCP servers load into every worker.** The runner command passes `--strict-mcp-config` to skip them.
- **Every `CLAUDE.md` in a parent folder loads too.**
