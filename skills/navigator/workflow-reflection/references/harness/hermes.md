---
house_style: true
---

# Workflow reflection in Hermes

Where Hermes keeps the transcripts, how to get them into the shape the digest reads, and how it starts the reading agents. The skill itself stays harness-free; this file and `transcripts.json` beside it hold the Hermes specifics. The Hermes docs pages are named in brackets.

## Where the transcripts are

Hermes keeps sessions in the agent's own state database, not as files, and each agent has its own. So the person's sessions are in the agent they worked with: run every `hermes` command below as that agent, with `hermes -p <agent>` where it isn't the one running this skill. [user-guide/profiles, "What are agents?"]

Hermes deletes nothing on its own unless `sessions.auto_prune` is on. Then ended sessions inactive for `sessions.retention_days`, 90 by default, are deleted when Hermes starts. Those are the settings step 1 reads and offers to raise. [user-guide/sessions, "Automatic Cleanup"]

## Exporting them

1. Export the project's sessions to the study folder, matched by working directory. Use the default backup format: one session per line, with every message's own time and the session's token totals. [user-guide/sessions, "Export Sessions"]

   ```bash
   hermes sessions export <study>/export.jsonl --cwd <project root> --after YYYY-MM-DD --redact
   ```

   `--cwd` matches every session whose working directory is under that folder, worktrees inside it included. Add `--before` to bound the dates. A bulk export with filters only matches sessions that have ended. `--redact` scrubs keys and tokens from the text. [user-guide/sessions, "Export Sessions"]
2. A sub-agent's session has its own row, with the source `subagent`. On Hermes 1.0.3 a `--source` filter left those out and `--cwd` alone kept them. So where you filter by source, export the sub-agents again with the same dates and `--source subagent`, and add the lines to the same file.
3. Turn the export into transcript files:

   ```bash
   node <skill dir>/scripts/read-hermes-export.mjs <study>/export.jsonl <study>/transcripts
   ```

   It writes one folder per working directory and one file per session, named by its whole id, so sessions started the same day stay apart. An id with a capital, or one too long for a file name, gets a short hash on the end, so two ids that differ only in case stay apart on a Mac too. It also names each sub-agent session it can't place, because its parent isn't in the export.

Don't use `--format trace`, the Claude Code JSONL view. On Hermes 1.0.3 every row of a trace export carried the time of the export and the exporter's working directory rather than the session's, and no token counts, so the digest would date every session to the export day.

The export holds the system prompt and every message, so it stays in `<study>` and is never committed, like the digests. [user-guide/sessions, "Export Sessions"]

## Digesting them

```bash
node <skill dir>/scripts/digest.mjs <study>/digests "<study>/transcripts/*" --user NAME --harness hermes
```

`--harness hermes` reads the `hermes` entry in `transcripts.json`: `skill_view` loads a skill named by its `name`, and `delegate_task` starts one sub-agent per entry in its `tasks` list, or one where it has none. [user-guide/features/skills, "Progressive Disclosure"; user-guide/features/delegation, "Parallel Batch"] The reader's self-test reads the names from this sentence, not from the map, so a wrong name in the map fails it.

Three header fields read differently from a Claude Code digest:

- A session's tokens are its totals. The export has no count per call, so the totals sit on the session's first reply and the per-model lines read the session's model.
- `effort` is empty and `compactions` reads 0. Turns a compaction archived are kept in the conversation, and turns a rewind or an edit removed are left out.
- A sub-agent reads `general/inherit`: a `delegate_task` call names no agent type and no model.

A session that a kanban card started opens with the card's text, not the person's words. Leave those out in step 2 where the study is about the person, or filter the export by `--source` to the surfaces they type in.

## The reading agents

Start them with `delegate_task`: the `goal` tells the agent to read its batch's prompt file and follow it exactly. Each child starts with a fresh conversation and the parent's toolsets, the file tools included. [user-guide/features/delegation, "How Subagent Context Works" and "Inherited Tool Access"]

`delegate_task` has no model parameter. Every child runs on `delegation.model` from the agent's config, and on the parent's own model where that is unset. [user-guide/configuration, "Delegation"; user-guide/features/delegation, "Cost strategy: frontier planner, inexpensive workers"] So before the trial, run `hermes config get delegation.model`. Where it doesn't name a Sonnet model, the reading agents would run on the costly one: say so, and ask the person to set it or stop.

For a phase's sweep, make one `delegate_task` call with a `tasks` list, one entry per batch. Up to `delegation.max_concurrent_children` run at once, ten by default, and a longer list fails with a tool error. A phase is six batches or fewer, so it fits. [user-guide/configuration, "Delegation"; user-guide/features/delegation, "Batch Mode Details"]

In a chat session the batch runs in the background, and one message brings every answer once the last child finishes, or one message per child with `delegation.independent_completions` on. End the turn after the call. [user-guide/features/delegation, the opening section and "Batch Mode Details"]

Run the study in a chat session, not on a kanban card. A card's worker is a `hermes chat -q` run, and such a run may start at most `delegation.oneshot_max_children` sub-agents in total, two by default, which is the trial and one batch. [developer-guide/plugins/index, "Hook reference"; user-guide/configuration, "Delegation"; user-guide/features/delegation, "Depth Limit and Nested Orchestration"]

## The trial's tokens

Hermes reports no single total for a child. Export the sub-agent sessions started since the trial, once it has finished, and add the four token totals of the ones this session started:

```bash
hermes sessions export <study>/trial.jsonl --source subagent --after <the trial's start, as an ISO time>
jq -s 'map(select(.parent_session_id == "<this session id>") | .input_tokens + .cache_read_tokens + .cache_write_tokens + .output_tokens) | add' <study>/trial.jsonl
```

The export holds every sub-agent the agent started since then, other sessions' included. The `select` keeps this session's own, and the sweep hasn't started, so that is the trial alone. `hermes sessions list` shows this session's id. [user-guide/sessions, "Resume Specific Session"] `add` sums the rows into one figure.

That sum counts every call the agent made, where Claude Code's figure is its last call's context alone. So the ratio comes out several times one token per character. Price the sweep with it as it is: it is what the reading costs.

## The usage report

`hermes insights --days <n>` prints the agent's token use, cost and activity for the last `n` days, 30 by default. It covers every session the agent ran, not only this project's. [reference/cli-commands, "`hermes insights`"; user-guide/sessions, "Session Statistics"]
