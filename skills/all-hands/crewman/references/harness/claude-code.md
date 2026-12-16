---
house_style: true
---

# Crewman in Claude Code

How Claude Code runs this skill's roll call and its hook. The skill itself stays harness-free; this file holds the Claude Code specifics.

## The roll call

`captain-phil-mode` sits beside this skill, so the script is at `<this skill's folder>/../captain-phil-mode/scripts/roll-call.mjs`. This skill's folder is `.claude/skills/crewman/` in the project, and `~/.claude/skills/crewman/` for a global install. Both are links into the installer's `.agents/skills/` folder.

1. Run `node <this skill's folder>/../captain-phil-mode/scripts/roll-call.mjs`.
2. If that path doesn't exist, try `$CLAUDE_PROJECT_DIR/.claude/skills/captain-phil-mode/scripts/roll-call.mjs`, then `~/.claude/skills/captain-phil-mode/scripts/roll-call.mjs`.
3. If none of them runs, or it prints nothing, treat the answer as unknown.

## The hook

Claude Code registers the `UserPromptSubmit` hook from this skill's frontmatter when the skill is invoked, and runs it before each later reply for the rest of the session. It runs `crewman-hooks.mjs prompt`, which adds a line to the context when a message looks like rule 6's off switch.

The hook command finds the script in the installer's own layout: `.agents/skills/crewman/` in the folder the hook runs from, which is the session's folder (an app's folder in a monorepo), then at the top of the project's git repo (or the working folder outside one), then `~/.agents/skills/crewman/`.

## Reading the references

Open each file with the Read tool, by its path in this skill's folder. A Glob or Grep search can skip the symlinked folder.
