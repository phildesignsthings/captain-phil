---
house_style: true
---

# Drift check in Hermes

How Hermes runs steps 4 and 5's fresh sub-agents. The skill itself stays harness-free; this file holds the Hermes specifics. The Hermes docs pages are named in brackets.

## The build agents, all at once

Call `delegate_task` once with a `tasks` list, one entry per slice. Each entry's `goal` is the build agent's prompt with its slice's file list and the harness markers filled in, and its `context` is empty. Each child starts with a fresh conversation and knows nothing of this one, so it never sees the scope. Only each child's final answer comes back. [user-guide/features/delegation, "Parallel Batch" and "How Subagent Context Works"]

Up to `delegation.max_concurrent_children` children run at once, ten by default. A `tasks` list longer than that fails with a tool error rather than being cut short, so split a longer list into batches of that size. [user-guide/configuration, "Delegation"]

## Waiting for them

In a one-shot `hermes chat -q` run, a kanban worker or a cron job, `delegate_task` waits for every child and returns their answers in the same call. In a chat session the batch runs in the background: the call returns a handle, and one message brings every child's answer once the last child finishes. With `delegation.independent_completions` on, the answers can arrive in more than one message instead. Either way, end the turn after the call, and start step 5 only when every build agent's answer is in. [user-guide/features/delegation, the opening section, "Finite chat runs" and "Batch Mode Details"]

A `hermes chat -q` or `--oneshot` run may start at most `delegation.oneshot_max_children` sub-agents in total, two by default, and step 5 needs one of them. With that default, such a run has room for one build agent: cut the code into one slice, or run the drift check in a chat session. [user-guide/configuration, "Delegation"; user-guide/features/delegation, "Depth Limit and Nested Orchestration"]

## The compare agent

One more `delegate_task` call, after every build agent has returned, with the compare agent's prompt as the `goal` and the agreed scope and the build agents' outputs filled in.
