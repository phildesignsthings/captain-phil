---
house_style: true
---

# Audit a designed surface in Claude Code

How Claude Code runs step 3's scorer. The skill itself stays harness-free; this file holds the Claude Code specifics.

## Starting the scorer

Call the Agent tool once, with `subagent_type: general-purpose`. The `prompt` is `scorer.md`'s prompt verbatim, with the two absolute paths filled in, and nothing else: none of what `scorer.md` § What the scorer never sees lists. Leave `run_in_background` unset, so the call returns only when the scorer has finished, and its table is the tool result.

The scorer starts with none of this session's context, which is the fresh context step 3 asks for.
