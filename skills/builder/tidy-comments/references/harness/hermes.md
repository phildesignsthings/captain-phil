---
house_style: true
---

# Tidy comments in Hermes

How Hermes runs step 3's sub-agent. The skill itself stays harness-free; this file holds the Hermes specifics. The Hermes docs pages are named in brackets.

## Starting the sub-agent

Call `delegate_task` once, with `agent.md`'s prompt as the `goal`, its two inputs filled in, and nothing in `context`. The child starts with a fresh conversation and knows nothing of this one, so the prompt is all it has. Only its final answer comes back. [user-guide/features/delegation, "How Subagent Context Works"]

The child gets the parent's toolsets, and no more. It loads `unslop` and `write-doc` with `skill_view`, as the prompt says, so they must resolve for the agent that runs this skill. In a hand bot, `write-doc` resolves through the builder's borrow line. [user-guide/features/delegation, "Inherited Tool Access"]

When the parent has a workspace folder, the child's system prompt also carries that folder's project files, such as `AGENTS.md`. They hold the repo's rules, which the tidier follows anyway. [user-guide/features/delegation, "How Subagent Context Works"]

## Waiting for it

Step 3 waits for the sub-agent. In a one-shot `hermes chat -q` run, a kanban worker or a cron job, `delegate_task` waits for the child and returns its answer in the same call. In a chat session it runs the child in the background and posts the answer back as a new message. There, end the turn after the call and pick up at step 4 when the answer arrives. [user-guide/features/delegation, the opening section and "Finite chat runs"]

## Running it again

Step 4's second run is a new `delegate_task` call with the same prompt and the `lines: <numbers>` scopes. A `hermes chat -q` or `--oneshot` run may start at most `delegation.oneshot_max_children` sub-agents in total, two by default, so the second run is the last one such a run can start. [user-guide/configuration, "Delegation"; user-guide/features/delegation, "Depth Limit and Nested Orchestration"]
