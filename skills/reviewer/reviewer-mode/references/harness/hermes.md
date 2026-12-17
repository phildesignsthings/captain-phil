---
house_style: true
---

# The reviewer in Hermes

How the reviewer bot gets its lane in Hermes. The card itself stays harness-free; this file holds the Hermes specifics.

## How the bot is built

The bot is a Hermes profile made with `hermes profile create reviewer --no-skills`, so it starts with no bundled skills. The Captain Phil plugin's `hermes -p reviewer captain-phil setup-bot reviewer` reads this skill's `metadata.borrows` and `metadata.model` and writes the profile's `config.yaml`:

- `skills.external_dirs` lists the release's `skills/all-hands`, `skills/reviewer` and `skills/designer` folders. The designer's folder is there only for the borrows.
- `skills.disabled` lists every skill in the designer's folder that isn't borrowed, so `skill_view` refuses them by name.
- `skills.auto_load` is `captain-phil-mode` and `reviewer-mode`, so this card loads in every session, kanban workers included.
- The write gates (`skills.write_approval`, `memory.write_approval`) stage any skill or memory change for a person to approve, and the nudges and the background review are off.
- `model.default` comes from the tier map in the plugin's `tiers.json`. Strong maps to the bigger model.

## Where jobs arrive

A review job is a kanban card assigned to `reviewer`. One gateway per host, run from the default profile, serves every hand bot and dispatches their cards; the bot has no gateway of its own. The worker is a `hermes -p reviewer chat -q` run, so the auto-loaded card applies.

Most review jobs come in the review lane: the hand that did the work ends its card with `kanban_request_review(reviewer="reviewer")`, and with `kanban.review_dispatch: true` (pinned by the managed scope) the dispatcher spawns the reviewer on that same card, with `sdlc-review` loaded. The reviewer ends the card with `kanban_complete` on a pass, `kanban_request_changes` naming each important finding on a fail, or `kanban_block` after the third failed round. The reviewer never files a review card and never completes a card it didn't review. The calls, the round count and why the skill carries Hermes's name are in the `sdlc-review` skill's `references/harness/hermes.md`.

A card filed straight to `reviewer` (a test plan, a QA pass the first mate asked for) ends with `kanban_complete`: the summary opens with pass or fail, and the findings carry file and line.

## The lock

- The release folder belongs to an admin user and is read-only to the bots' macOS user, so no tool can write to a suite skill, `execute_code` included.
- Every suite skill is locked with `hermes curator lock <skill>`, so `skill_manage`, `write_file`, `patch` and `terminal` refuse with a message the bot understands.
- The profile's own `skills/` folder is empty and admin-owned, so the bot can't create a local skill that shadows a suite skill. Only the folder is the admin's: the lock record Hermes keeps inside it (`.usage.json`, its lock file and `.hub/`) stays with the bots' user, or the bot can't read its own locks.
- `hermes -p reviewer captain-phil lock-check` checks all of this and exits non-zero on any miss.

## The hook

The plugin's one `pre_tool_call` hook holds two rules: it blocks pirate words in `git commit` and `gh pr create` text, and it blocks a `claude -p` from the terminal, since the bot runs Claude Code only through the `claude_code` tool (`captain-phil-mode`'s `references/harness/hermes.md`, Running Claude Code). File permissions and the managed scope do the locking.
