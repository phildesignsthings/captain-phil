---
house_style: true
---

# Drift check in Claude Code

How Claude Code runs steps 4 and 5's fresh sub-agents. The skill itself stays harness-free; this file holds the Claude Code specifics.

## The build agents, all at once

Send one Agent tool call per slice, every one in the same message, so they run side by side. Give each `subagent_type: general-purpose` and the build agent's prompt as the whole `prompt`, with its slice's file list and the harness markers filled in. Set `run_in_background: false` on each: the message's tool results then come back only when every sub-agent has finished. Left unset, Claude Code 2.1.341 ran the build agents in the background, and the session had to wait for each to report back before it could start step 5.

Each sub-agent starts with none of this session's context, so it never sees the scope.

## The compare agent

One more Agent tool call, sent after every build agent has returned, with the compare agent's prompt as the whole `prompt`, the agreed scope and the build agents' outputs filled in, and `run_in_background: false`.
