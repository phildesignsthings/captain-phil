---
house_style: true
---

# Captain Phil mode in Claude Code

How Claude Code runs this skill's roll call, greeting, unattended runs, hooks, drivers and model tiers. The skill itself stays harness-free; this file holds the Claude Code specifics.

## The roll call

The skill's folder is `.claude/skills/captain-phil-mode/` in the project, and `~/.claude/skills/captain-phil-mode/` for a global install. Both are links into the installer's `.agents/skills/` folder.

1. Run `node <this skill's folder>/scripts/roll-call.mjs`.
2. If that path doesn't exist, try `$CLAUDE_PROJECT_DIR/.claude/skills/captain-phil-mode/scripts/roll-call.mjs`, then `~/.claude/skills/captain-phil-mode/scripts/roll-call.mjs`.
3. If none of them runs, or it prints nothing, treat the answer as unknown.

Run it as a plain step. A `` !`…` `` command line in the skill would end a `claude -p` session at turn 0, before the model runs.

## The greeting

The greeting is the first reply of the session, before `confirm-scope` reads the request back. A `claude -p` run that reports to a person greets the same way. A run whose output is a commit, a pull request or a job's report for people at work carries no greeting.

## Unattended runs

A run is unattended where either of these is true:

- `echo $CLAUDE_CODE_ENTRYPOINT` prints `sdk-cli`, which means a one-shot `claude -p` run. In a chat it prints `cli`.
- The brief says nobody will answer.

The final reply is the job's result. Where the job needs an answer from a person, put the questions there, with where to see what's done so far, and end the turn. Don't use the AskUserQuestion tool.

## The hooks

When the two hooks run depends on how the suite was installed:

- **Installed as skills,** Claude Code registers the two hooks from this skill's frontmatter when the skill is invoked, and runs them for the rest of the session: `UserPromptSubmit` runs `phil-hooks.mjs prompt` before each reply, and `Stop` runs `phil-hooks.mjs stop` after it.
- **Installed as the plugin,** the same two hooks sit in the plugin's `hooks/hooks.json` instead of the frontmatter, so they run in every session, in every repo, whether or not this skill was invoked.

Under the skills install, the hook command finds the script in the installer's own layout: `.agents/skills/captain-phil-mode/` in the folder the hook runs from, which is the session's folder (an app's folder in a monorepo), then at the top of the project's git repo, then `~/.agents/skills/captain-phil-mode/`. A working copy linked only into `.claude/skills/`, as `npm run link-skills` does in the captain-phil repo, runs the hooks of the global install instead. The plugin runs the script from its own copy of the skill, under `${CLAUDE_PLUGIN_ROOT}/skills/captain-phil-mode/`.

## Loading a driver

In a solo session, load a hand's driver with the Skill tool, by its name: `builder-mode`, `reviewer-mode` and so on. It stays loaded for the rest of the session.

## Model tiers

Set `model` on every Agent tool call.

| Tier | Model |
|:---|:---|
| strong | `opus` |
| fast | `sonnet` |
