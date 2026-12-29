---
house_style: true
---

# Captain Phil mode in Hermes

How Hermes runs this skill's roll call, greeting, unattended runs, hooks, drivers and model tiers, in a hand bot and in a solo session. The skill itself stays harness-free; this file holds the Hermes specifics.

## Loading this skill and a driver

- **A hand bot** is a Hermes profile the Captain Phil plugin's `setup-bot <hand>` writes. Its `skills.auto_load` is this skill and the hand's own driver, so both load in every session, kanban workers included. Its `skills.external_dirs` holds the all-hands folder, its own hand's folder and the folders it borrows from, and `skills.disabled` hides every skill in a borrowed folder that the driver doesn't list.
- **A solo session** loads a hand's driver with `skill_view` by its name, such as `skill_view builder-mode`, when the work reaches that hand.

## The roll call

`skill_view captain-phil-mode` returns the skill's folder. Run `node <that folder>/scripts/roll-call.mjs` with the terminal tool. A bot's macOS user has none of the Captain's logins, so an empty file at `~/.config/captain-phil/captain` on that user makes the roll call answer `captain`.

## The greeting

In chat, the greeting is the first reply of a new session. A kanban worker carries no greeting: the card's result is work output, and stays plain.

## Unattended runs

A kanban worker is unattended, and so is a one-shot or scheduled run.

- **A run with a card** blocks it when it has a question for a person: `kanban_block(kind="needs_input", reason="<the question, and where to see what's done>")`. Never use `clarify`, because nobody is there to answer, and never `kanban_complete`, because the work isn't finished.
- **Where the questions don't fit in a sentence or two,** put them in a `kanban_comment` first, then block the card and point at the comment.
- **A run with no card** puts the questions in its final reply.

## The hooks

Hermes doesn't run a skill's frontmatter hooks, so the two asking hooks don't run in a Hermes session. Keep the asking checklist by hand. The Captain Phil plugin's `pre_tool_call` hook keeps pirate words out of `git commit` and `gh pr create` text, and blocks a `claude -p` started from the terminal (Running Claude Code, below).

## Running Claude Code

A hand bot runs Claude Code only through the plugin's `claude_code` tool, never `claude` from the terminal tool. The bot runs under the host gateway, a LaunchDaemon, which can't read the bots' keychain, so a `claude -p` from its terminal isn't logged in, and the token in the bots' `.env` doesn't reach the terminal either. `claude_code` starts the run in a new window of the `crew` tmux session, opened in the bots' logged-in macOS account, where the Claude login and the claude.ai connectors live.

- **Start a run** with `claude_code(action="start", prompt=..., cwd=..., args=[...])`, naming every MCP tool the run may use in `args` as `--allowedTools`. When it comes back `running`, call `claude_code(action="wait", run=<id>)`.
- **When the result's `via` is `direct`,** its `note` says the `crew` session is missing, so the run had no connectors. Don't use its output for work that needs them, and try no other route: no `claude` in the terminal, no `tmux send-keys`, no token pasted in. End the card with `kanban_block(kind="capability", reason="crew tmux session missing: the captain reopens it")`.
- **The plugin's hook** catches a bot sliding back into the habit, not one set on getting round it. In the terminal tool's command and in input typed into a process with `process_manage`, it blocks `claude -p`, `claude --print` and `claude --print=<x>` where `claude` is the command, named or by path, or is the npx package `@anthropic-ai/claude-code`. That's at the start of a line, after `;`, `&`, `|`, `(`, a backtick or `$(`, or as the script of `bash -c`, `zsh -lc` or `sh -c` wherever that shell is named as a whole word, behind any of `VAR=value`, `env`, `exec`, `command`, `nohup`, `time`, `timeout <n>`, `sudo [-u <user>]`, `xargs [flags]` (`-I {}`, `-n 1`, `-P 4`, `-0` and the long forms included), `caffeinate [flags]`, `npx [flags]`, `then`, `do`, `else` and `{`. Its message says to use the `claude_code` tool and how to block the card. `claude auth status`, `claude mcp list`, a `-p` after `--` (it belongs to the command `claude mcp add` starts), a heredoc's body (its closing word quoted any way, `<<\EOF` too) and text that only names the command pass. Two kinds of text still block, because the hook fails closed: `claude -p` right after a separator, even inside quotes (`echo "a; claude -p"`), and anything that names a `bash -c 'claude -p'` run (an `echo`, a `grep`, a commit message), since the `bash -c` opener isn't tied to a command position, which is what catches one handed to `ssh`, `watch` or `tmux new-window`.
- **Not covered:** `execute_code`, `tmux send-keys`, `browser_exec` and any other tool that runs code on the host; other wrappers (`script`, `expect`, `osascript`, `ssh`, a shell script on disk, a heredoc or here-string fed to a shell); and a command split up or built by the shell (quotes inside the word, a variable or alias for `claude`). The rule above still holds for all of them.
- **`lock-check`'s `crew_session` line** says whether the session is open and its Claude Code is logged in to claude.ai, and on a miss names the fix. Only the captain can do it, in the bots' account's own Terminal: `tmux new -s crew`, `claude`, `/login`, detach with Ctrl-b d.

## Model tiers

A driver names a tier, never a model. `setup-bot` reads the driver's `metadata.model`, looks the tier up in the plugin's `tiers.json`, and writes it to the profile's `model.default`.
