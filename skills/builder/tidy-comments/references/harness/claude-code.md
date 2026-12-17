---
house_style: true
---

# Tidy comments in Claude Code

How Claude Code runs step 3's sub-agent. The skill itself stays harness-free; this file holds the Claude Code specifics.

## Starting the sub-agent

Call the Agent tool once, with `subagent_type: general-purpose` and `agent.md`'s prompt as the whole `prompt`, its two inputs filled in. Set `run_in_background: false`, so the call returns only when the sub-agent has finished, and its return is the tool result. Left unset, Claude Code 2.1.341 ran a sub-agent in the background.

The sub-agent starts with none of this session's context, so the prompt is all it knows. It loads `unslop` and `write-doc` itself with the Skill tool, as the prompt says.

## Running it again

Step 4's second run is a new Agent tool call with the same prompt and the `lines: <numbers>` scopes. It never resumes the first sub-agent, which has already returned.
