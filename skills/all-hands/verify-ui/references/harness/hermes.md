---
house_style: true
---

# Verify UI in Hermes

How Hermes keeps and starts the optional prober. The skill itself stays harness-free; this file holds the Hermes specifics. The Hermes docs pages are named in brackets.

## Setting the prober up

A Hermes sub-agent is a `delegate_task` call, and its prompt is the call's `goal`. [user-guide/features/delegation, "Single Task"] So the Hermes prober is the filled prompt itself: copy `assets/ui-prober.md` into the repo, at a path the designer picks, and fill in its four values in angle brackets.

A `verify.agent` slot that names a Claude Code agent file works too: read the file and drop its frontmatter, and the body is the prompt.

## Starting it

Call `delegate_task` with the filled prompt as the `goal` and the route to measure as the `context`. The child starts with a fresh conversation, and only its final answer, the return the prompt asks for, comes back. [user-guide/features/delegation, "Single Task" and "How Subagent Context Works"]

The child gets the parent's toolsets, the browser and the file tools included, and the call can't narrow them. So the prompt's rule against editing a source file is the only thing that holds it, where Claude Code's agent file also takes the edit tools away. [user-guide/features/delegation, "Inherited Tool Access"]

In a chat session the child runs in the background, and its return arrives later as a new message. In a one-shot `hermes chat -q` run, a kanban worker or a cron job, the call waits for it. [user-guide/features/delegation, the opening section]
