---
house_style: true
---

# Run a voyage in Hermes

How each harness-specific step of `run-voyage` runs in Hermes. The skill itself stays harness-free. Every Hermes claim here cites the Hermes 1.0 docs page it comes from.

## Running the fuel check

Run `node <skill dir>/scripts/fuel-gate.mjs` with the terminal tool. When a skill loads, its activation message names the skill's folder as `[Skill directory: /abs/path]` [developer-guide/creating-skills, "Referencing bundled scripts from SKILL.md"].

## Running the fuel meter

The meter is `packages/shared/fuel-meter.mjs` in the suite's release checkout; the skills folder a bot reads doesn't carry it. It needs tmux and a Claude Code login on the same seat as the bots, because the usage screen it reads is Claude Code's. Neither the terminal tool nor the gateway's own jobs have that login: Hermes keeps credentials out of the tools' environment [user-guide/security, "Environment Variable Passthrough"], and the keychain is locked to a gateway that runs as a service. Run there, the meter stops at once with "isn't signed in to a plan in this shell" and writes nothing. Only the crew's tmux session, opened in the bots' user's logged-in account, has the login.

So two things in the captain-phil plugin run it there, in a new window of that session, the way `claude_code` runs Claude Code:

- **The `fuel_read` tool**, when the check says the reading is stale or missing. It reads the usage screen; where that gives nothing, it sends one word to the cheapest model and reads the run's `rate_limit_event`, which costs a sliver of usage. Then it returns what `fuel_left` does, plus `fresh_read`: how the reading was taken, or why it failed. Never run the meter from the terminal tool.
- **The fuel watch**, `hermes captain-phil fuel-watch`, on a schedule: a no-agent cron job on the default profile, every 15 minutes [user-guide/features/cron, "No-agent mode (script-only jobs)"]. `setup-bot first-mate` prints its script and its `cron create` line. Each run takes a fresh reading the same way. When the reading is still more than an hour old after that, it prints one 🚧 line saying how old it is and what the fuel check does on it (files, and on how many lanes, or holds, and why), and appends it to `--feed-file` too. A failed read leaves no run folder behind; the line carries the reason. It prints that line once per stale reading, so a meter that stays down posts once, not every 15 minutes. With the cron job's output delivered to the crew's feed, that one line is how the designer hears.

Both need the meter's folder (`~/fuel`, or `CAPTAIN_PHIL_FUEL_CWD`) to exist and be trusted by Claude Code in that session: the meter never answers the trust question. Where the session is gone, both say so and name the fix, and the check runs on the last reading: the narrow road up to 6 hours, one lane in all past that, and the 85% holds still hold at any age.

A Claude Code run on that seat also keeps the reading fresh between scheduled reads. Start it with the plugin's `claude_code` tool, never `claude -p` from the terminal (Running Claude Code in `captain-phil-mode`'s Hermes harness reference), and put `--output-format stream-json --verbose` in its `args`. Once `claude_code(action="wait")` returns, point the meter at the run's log, the path in the result's `log`: `node <release checkout>/packages/shared/fuel-meter.mjs --events <that run.log>`. The meter writes the run's `rate_limit_event` only when it's newer than the reading already in the file.

## Filing a card

File each card with `kanban_create`: `title`, `assignee` set to the hand's bot, and the leg's brief as `body`. Leave `parents` out. A card with parents waits in `todo`, and the dispatcher promotes it to `ready` on its own once every parent is `done` [user-guide/features/kanban, "Core concepts" and "How workers interact with the board"], so a card filed to follow another goes out with no fuel read.

A parent link is also how a finished card's summary reaches the next one [user-guide/features/kanban, "Handing context to follow-up cards (the parent link)"]. With no link, nothing carries it, which is why the brief's goal copies in what the leg starts from.

### The review lane

A leg with a review is still one `kanban_create` call to the hand that does the work; the brief's Review line names the reviewer. The hand ends the card with `kanban_request_review(reviewer="reviewer")`, and with `kanban.review_dispatch: true`, which `setup-bot` pins in the managed scope, the dispatcher spawns the reviewer on the same card. The reviewer ends it with `kanban_complete` on a pass, `kanban_request_changes` on a fail (the card goes back to the hand, and its next review comes back to the same reviewer), or `kanban_block` after the third failed round. [user-guide/features/kanban, the `kanban_request_review` and `kanban_request_changes` tools, "kanban.review_dispatch"]

So the first mate files no review card, links no review card to a build card, and completes no card for a hand or the reviewer. A card in the `review` column with no reviewer running is the dispatcher's to pick up; where one sits there past a dispatcher tick, check `hermes kanban show <id>` for a `skipped_nonspawnable` event, which means the reviewer bot isn't in `kanban.dispatch_profiles`, and tell the designer.

## Hearing back

A gateway agent that files a card from a chat is subscribed to that card's completion and block notifications in the same thread [user-guide/features/kanban, "Enabling tools for a chat agent"]. Each notification is a wake: run the voyage again from its triage. Read the result with `kanban_show` before checking it against the pass lines. A card with a review notifies only when the reviewer completes or blocks it, so a completion means the review passed: the reviewer's summary and the hand's handoff are both in `kanban_show`. Raise the pull request then, with `open-pr`.

## Holding a card

Count what's running with `kanban_list`, reading each card's weight from its brief [user-guide/features/kanban, "Two surfaces"]. A held leg is one that isn't filed yet, so its `held ·` line goes in a `kanban_comment` on the first mate's own card for the gate. Never file a card early to park it: a filed card in `ready` is the dispatcher's to start, and a dispatched worker changes only its own card [user-guide/features/kanban, the comparison table's Coordination row].

The hand bots run with the `cronjob` toolset off, which `setup-bot` writes, so the first mate can't set itself a wake-up. Tell the designer the resume time. The voyage carries on at the first turn after it, starting from the triage.

## Fuel questions

The captain-phil plugin's `fuel_left` tool reads the same file and returns each window's percent used and left, its reset and the reading's age in minutes. On a seat with no five-hour window, `session` is `null` and a `note` says so. Where the reading is old, `fuel_read` takes a fresh one first and returns the same answer.

## Measuring the crew

`hermes captain-phil crew-report` prints each hand's day: sessions, tokens, tool calls, cards done, tokens per finished card, the start load and the context per call, read from `hermes sessions export` and `hermes kanban list --json`. Run `hermes captain-phil crew-report --sample` on a schedule as the bots' user, every 15 minutes say, and the report adds the day's fuel readings, the road's width and the running legs by weight, so the pacing shows over the window.
