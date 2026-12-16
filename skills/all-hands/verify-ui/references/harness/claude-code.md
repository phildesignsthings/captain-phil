---
house_style: true
---

# Verify UI in Claude Code

How Claude Code keeps and starts the optional prober. The skill itself stays harness-free; this file holds the Claude Code specifics.

## Setting the prober up

The prober is a Claude Code agent file in the repo: `.claude/agents/ui-prober.md`. Write it from `assets/ui-prober.md` with its four values in angle brackets filled in, under this frontmatter:

```markdown
---
name: ui-prober
description: Measures one route of the running app and returns the numbers, the probe exit codes and what it left unmeasured. Use whenever a rendered value has to be proved rather than assumed.
tools: Bash, Read, Grep, Glob
model: inherit
color: cyan
---
```

Add the repo's browser-driving server under an `mcpServers:` key in that frontmatter, matching whatever `verify.mcp` names. The `tools` line leaves out Edit and Write, so the prober can't change a file through them; the prompt's own rule covers Bash.

## Starting it

Call the Agent tool with `subagent_type: ui-prober` and the route to measure as the `prompt`. Set `run_in_background: false`, so its return is the tool result. Left unset, Claude Code 2.1.341 ran a sub-agent in the background.
