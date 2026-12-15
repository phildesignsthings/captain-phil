---
house_style: true
read_when:
  - "A spike runs headless agent workers and needs a runner command"
  - "A spike has to count hook calls, tool calls or tokens from an agent run"
  - "An agent spike result looks wrong and the rig might be the cause"
---

# Spike cases that run agents

A spike about agent behaviour runs a headless agent against a scratch repo and reads the event stream it prints. This file says what every such case needs. Each harness's runner command, its stream's fields, where its hook logger goes and how the operator's own setup leaks into a worker are in `references/harness/claude-code.md` and `references/harness/hermes.md`.

## The runner

Run each worker through `scripts/run-case.mjs`, so its stream lands in the case folder. Every case's command does four things:

- **It names its session.** A case checks which session did what, so each run gets a session id it can be found by.
- **It prints a structured stream.** One JSON event per line goes to `stdout.txt`, and the stream is the main evidence file.
- **It fails rather than hangs.** A call that would wait for a person to approve it is refused, so a case never sits on a prompt nobody sees.
- **It has a cap.** A spend or turn limit stops a looping case. Record the cap, because a cap checked after each turn lets a run stop past it.

## Instruments

- **The event stream.** Count from the stream's own fields, such as the model, the tools, the token usage and the result, rather than from the worker's own summary.
- **A hook logger.** `scripts/log-hook.mjs` appends each hook payload it gets on stdin to a log, one line per call, and prints `{}`, so the harness reads it as a hook with nothing to say. Give it the log's path as its argument. With none, it writes `hook-payloads.jsonl` in the case folder that `run-case.mjs` sets as `SPIKE_CASE_DIR`. Both harnesses pipe one JSON payload, with the session id in it, to a hook command's stdin, so the same script serves both.
- **A sampler.** Where a question is about a file changing while the worker runs, start a loop that lists the folder once a second into the case folder, and stop it when the case ends.

## Where the operator's setup leaks into the rig

A scratch repo does not isolate a worker from the machine it runs on. Each of these changes a result without showing up in the scratch repo's files, and each harness file says where it comes from in that harness.

- **The operator's own skills** can win over a stub skill of the same name in the scratch repo.
- **The operator's approval settings** decide what a worker may run without asking.
- **The operator's MCP servers** load into every worker, and add tool definitions to its first turn.
- **Instruction files in parent folders** load too. Put an agent spike's scratch repo in a temporary folder outside the project, as `SKILL.md` step 3 says.
