---
house_style: true
---

# Crewman in Hermes

How Hermes runs this skill's roll call, and why its hook doesn't run. The skill itself stays harness-free; this file holds the Hermes specifics. The Hermes docs pages are named in brackets.

## The roll call

`skill_view captain-phil-mode` names that skill's folder in its result, as `skill_dir`. The docs don't list the result's fields; this is what Hermes v1.0.3 returns. Run `node <that folder>/scripts/roll-call.mjs` with the terminal tool. In a hand bot both skills sit in the all-hands folder, so the script is also at `<this skill's folder>/../captain-phil-mode/scripts/roll-call.mjs`.

A bot's macOS user has none of the Captain's logins, so an empty file at `~/.config/captain-phil/captain` on that user makes the roll call answer `captain`. `captain-phil-mode`'s own `references/harness/hermes.md` says the same.

## The hook

Hermes doesn't read hooks from a skill's frontmatter. A Hermes shell hook is declared in the agent's `config.yaml`, and its events are Hermes's own. So the `UserPromptSubmit` hook in this skill's frontmatter never runs in a Hermes session, and rule 6's off switch is watched by hand. [user-guide/features/skills, "SKILL.md Format"; user-guide/features/hooks, "Shell Hooks"]

Hermes's nearest event is `pre_llm_call`, which fires where Claude Code's `UserPromptSubmit` does, and injects context from a `{"context": "..."}` reply. `crewman-hooks.mjs` replies in Claude Code's `hookSpecificOutput` shape instead, so it can't be wired up there as it stands. A hand bot's `config.yaml` is the bot's own, and the suite doesn't add hooks to it. [user-guide/features/hooks, "JSON wire protocol" and the `pre_llm_call` example under "Shell Hooks"]

## Reading the references

Load each file with `skill_view crewman <path>`, such as `skill_view crewman references/lexicon.md`, or open it with the file tool by its path in this skill's folder. [user-guide/features/skills, "Progressive Disclosure"]
