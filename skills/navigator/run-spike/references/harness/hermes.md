---
house_style: true
---

# Agent spikes in Hermes

How a Hermes worker runs in a spike case: a throwaway agent, the runner command, the stream, the hook logger and what leaks in from the operator's setup. `references/agent-cases.md` says what every agent case needs; this file holds the Hermes specifics. The Hermes docs pages are named in brackets.

This recipe is written from the docs and `hermes chat --help` on v1.0.3. No spike has run it end to end yet, so treat the first case as a check of the rig itself.

## A throwaway agent

Hermes reads hooks, MCP servers and approval settings from the agent's own `config.yaml`, so a spike gets an agent of its own rather than changing the operator's:

```bash
hermes profile create spike-<spike> --no-skills
```

`--no-skills` starts it with no bundled skills, so no skill but the ones the case gives it can answer. Delete it when the spike ends, with `hermes profile delete spike-<spike> --yes`. [reference/profile-commands, `hermes profile create`; user-guide/profiles, "Deleting an agent"]

## The runner command

```bash
node <skill dir>/scripts/run-case.mjs .context/spikes/<spike> q1 --cwd <scratch repo> -- \
  hermes -p spike-<spike> chat -q "<prompt>" --format stream-json --accept-hooks --max-turns 20
```

- **`-q` with `--format stream-json`** answers once and exits, writing one JSON event per line to `stdout.txt`. The `session_id:` line and diagnostics go to `stderr.txt`. [reference/cli-commands, "`--format stream-json` — structured JSONL output"]
- **The session id** is Hermes's own; a run can't choose it. The stream's first event, `system` with `subtype: "init"`, names it, so record it from there. [reference/cli-commands, same section]
- **Approvals.** A `-q` run has nobody to answer a prompt, and `approvals.single_query_mode` defaults to `deny`, so a dangerous command is refused rather than left hanging. Record the mode each case ran under. [user-guide/security, "Approval Modes"]
- **`--max-turns`** caps the turns. `hermes chat --help` lists it; the docs page doesn't.
- **`--accept-hooks`** approves the agent's shell hooks without a prompt. A run with no terminal never asks, so without it a new hook stays unregistered. [user-guide/features/hooks, "Consent model"]

The process exit code is the turn's outcome: `0` done, `1` failed, stopped partway or out of budget, `130` interrupted. [reference/cli-commands, "Exit codes for one-shot runs"]

## The stream

Each event carries `timestamp`. `system` names the model and the session. `tool_use` and `tool_result` give one line per tool call, with `duration_ms` and `is_error` on the result. The closing `result` event carries `exit_code` and `tokens` (`input`, `output`, `total`, `cache_read`, `cache_write`). [reference/cli-commands, "`--format stream-json` — structured JSONL output"]

## The hook logger

Declare a `post_tool_call` shell hook in the throwaway agent's `config.yaml` that runs `scripts/log-hook.mjs`:

```yaml
hooks:
  post_tool_call:
    - command: "node /absolute/path/to/run-spike/scripts/log-hook.mjs /absolute/path/to/.context/spikes/<spike>/hook-payloads.jsonl"
```

Hermes pipes one JSON payload per call to the command's stdin, with `tool_name`, `tool_input` and `session_id` in it. [user-guide/features/hooks, "JSON wire protocol"]

Give both paths in full. The command is split into arguments and run without a shell, so `~` and `$SPIKE_CASE_DIR` aren't expanded. [user-guide/features/hooks, "Configuration schema"] The hook runs in the agent's gateway rather than under `run-case.mjs`, so it can't count on that script's environment either. One log serves every case in the spike, and the session id splits it. Copy each case's lines into its case folder after the case runs.

The gateway reads `hooks:` again whenever a local session starts, so a hook added between cases needs no restart. [user-guide/features/hooks, "Consent model"]

## Where the operator's setup leaks in

- **Skills.** The same skill name in more than one folder resolves project first, then the agent's own `skills/`, then `skills.create_dir`, then any external folders. A stub skill in the scratch repo wins, so long as project skills are trusted there. [user-guide/features/skills, "External Skill Directories"]
- **Approvals and MCP servers** come from the throwaway agent's own `config.yaml`, which starts at the defaults. Record any you add.
- **Instruction files.** Hermes loads one project instruction file, the first it finds in this order: `.hermes.md` or `HERMES.md` from the working folder up to the git root, then `AGENTS.md`, then `CLAUDE.md`, then `.cursorrules`, the last three from the working folder only. A scratch repo holding both an `AGENTS.md` and a `CLAUDE.md` gives the agent the `AGENTS.md` alone. [developer-guide/prompt-assembly, "How context files are injected" and "Context file discovery details"]
- **Memory.** Each agent has its own memory store, so the throwaway agent's starts empty, and a case can write to it. Delete the agent with the spike, so the next spike starts clean. [reference/faq, "Do agents share memory or sessions?"]
