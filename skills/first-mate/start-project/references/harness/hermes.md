---
house_style: true
---

# Start a project in Hermes

How Hermes answers step 4's Impeccable check. The skill itself stays harness-free; this file holds the Hermes specifics. The Hermes docs pages are named in brackets.

## Is Impeccable installed?

Impeccable ships as a Claude Code plugin. A Hermes plugin is a different package, a `plugin.yaml` with a Python `register()`, so the Claude Code plugin check means nothing here. [user-guide/features/plugins; user-guide/features/hooks, "Comparison at a glance"] The route is open in Hermes only where a skill named `impeccable` resolves for the agent: run `skill_view impeccable`, and treat an error as not installed. [user-guide/features/skills, "Progressive Disclosure"]

Where it resolves, every resolved skill is also a slash command, so the hand-off is `/impeccable init` as in Claude Code. A hand bot's skills come only from the suite's folders, with project skills off, and the suite doesn't ship Impeccable, so a hand bot takes the manual route. [user-guide/features/skills, "Using Skills" and "External Skill Directories"]
