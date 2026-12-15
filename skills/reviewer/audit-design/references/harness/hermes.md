---
house_style: true
---

# Audit a designed surface in Hermes

How Hermes runs step 3's scorer. The skill itself stays harness-free; this file holds the Hermes specifics. The Hermes docs pages are named in brackets.

## Starting the scorer

Call `delegate_task` once. The `goal` is `scorer.md`'s prompt verbatim, with the two absolute paths filled in. Leave `context` empty, so none of what `scorer.md` § What the scorer never sees lists reaches it. The child starts with a fresh conversation, knows nothing of this one, and hands back only its final answer, which is the fresh context step 3 asks for. [user-guide/features/delegation, "How Subagent Context Works"]

The child gets the parent's toolsets, Paper's included where the parent has them, and a `delegate_task` call can't narrow them. So the prompt's rule against reading the boards is what keeps the scorer off them. [user-guide/features/delegation, "Inherited Tool Access"]

When the parent has a workspace folder, the child's system prompt also carries that folder's project files, such as `AGENTS.md`. Keep earlier scores and the bar out of those files. [user-guide/features/delegation, "How Subagent Context Works"]

## Waiting for it

In a one-shot `hermes chat -q` run, a kanban worker or a cron job, `delegate_task` waits for the scorer and returns its table in the same call. In a chat session the scorer runs in the background, and its table arrives later as a new message. There, end the turn after the call, and run `scripts/score.mjs` when the table is in. [user-guide/features/delegation, the opening section and "Finite chat runs"]

## Sending one finding back

To argue one severity, as `scorer.md` § Turn order step 3 allows, continue the same child with `delegate_task(action="continue")` and the one finding. A finished child continues on its own conversation, so it still has nothing this session told the auditor. [user-guide/features/kanban, "Kanban vs. `delegate_task`"]
