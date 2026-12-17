---
house_style: true
---

# Changelog

Each release says what it adds, and whether an install needs `npx skills update` or the install command again. [INSTALL.md](INSTALL.md#updating) has both.

## v1.0.0 (2026-12-16)

**Updating from the November `main`.** Run [step 1 of INSTALL.md](INSTALL.md#step-1-install-the-skills) again, not only `update`: v1.0.0 adds 23 skills that `update` never sees, and a full install holds 53. Then take out the retired `ask-issue-status` with `npx -y skills@1.9.0 remove ask-issue-status -g -y`, dropping `-g` for a project install. The parts below say what each change brings, and the install note it carried when it landed on `staging`.

**What v1 adds.** v1 lets any designer drive the suite from their own brain, with Phil's taste as the default.

- **The brain's `captain.json`.** One index file at the root of your brain lists each product repo and the place its host file is kept, plus your taste overrides, plans folder and tools. Every skill that reads the host file finds it through `captain.json`, and an offer to record an answer writes to the brain, never into the product repo. [The brain index spec](captain/README.md) holds the slots.
- **The default taste.** It loads only when the work needs it. A skill that makes or judges a design call loads `design-process`, which loads the pieces for that moment and lays your overrides on them. Anything that animates loads `motion`, which takes no overrides. A `[bar]` rule holds no matter what the overrides say, and a `[style]` rule is yours to change.
- **Six skills.** `taste-grill` writes your overrides one question at a time. `plan-it` turns an idea into a gated plan. `test-plan`, `review-build` and `qa-run` write the checks before a build, review a commit against them through a fresh reviewer agent, and run them against a live build. `house-style` holds new code to the patterns of the repo's own code. [The articles](skills/all-hands/articles/references/articles.md) give each one's moment and hand.
- **The reviewer's files are protected.** On its first run, `review-build` adds a rule to `~/.claude/settings.json` that stops a build session editing the test plans or the reviewer's own folder, unless you say no. The rule blocks the file-editing tools, and doesn't fully cover shell commands: a build session that writes to those files through the shell can still change them. The product repo is never touched.

**Run the install command again, not only `update`.** `update` skips the six skills, because it walks the lock file and they are not in it. [Step 1 of INSTALL.md](INSTALL.md#step-1-install-the-skills) adds them and leaves the rest alone.

**Migrate before you update.** This release still reads a repo's own `.agents/host.json` when the brain has no host file for it, and prints a one-line warning naming `captain.json`. The fallback will be removed in a future release, and a repo still relying on it then reads as having no host file. Move each host file into the brain and list its repo in `captain.json` before you update to that release. [Migrating from the in-repo host file](captain/README.md#migrating-from-the-in-repo-host-file) holds the steps.

### Fixed and changed since the release check

A cold run of v1 in a fresh brain found two bugs that stopped setup and a handful of smaller ones. These changes fix them, and apply the calls made after the run.

- **The roll call runs in print mode.** `captain-phil-mode` and `crewman` run the roll-call script as a plain step, so a `claude -p` session no longer ends before its first turn. With no answer, the greeting says "shipmate".
- **A failed fetch leaves no file.** Step 2 and Add a product repo in [INSTALL.md](INSTALL.md), and the host file spec's template fetch, write to a temporary file and move it into place only when the fetch succeeds. Add a product repo says what a `null` slot means, and the minimal template leaves `docs.index` and `issues.retired` absent.
- **The taste loads on demand.** `captain-phil-mode` no longer loads a taste when the session opens. The default taste is split into an index, `design-process`, and seven pieces it loads for each design moment, with no rule lost in the split and one rule added: copy drafts are brought for the designer to react to. Motion is its own skill, `motion`, and takes no overrides. An override under the clarity heading or a motion heading is set aside and reported, never applied.
- **`house-style` has a quality floor.** New code matches the repo's conventions, but never copies its defects: a short list of `[bar]` rules holds whatever the example code does, and the report names the example's weak spots by file and line.
- **The reviewer skills check more.** `test-plan` writes a pass line for each control of a kind, not one sample. `review-build` counts review rounds per branch. `new-screen` stops every server it started before it hands back.
- **`new-screen` runs the design checks.** It loads `design-checks` with the intent, and runs its pre-flight list and the unslop design check on every state before it hands back. The default taste also covers a settings page's title and row weight, a reading column on wide screens, a switch that names its state, an error that says what to do next, and 3:1 contrast on controls.
- **`ask-issue-status` is retired.** No skill calls it, and the slots it read have other readers. To take an installed copy out of a repo, run `npx -y skills@1.9.0 remove ask-issue-status -y` there.
- **The brain is a folder, not a repo.** The docs and the lookup call it "your brain", not "brain repo", because the lookup takes any folder and never needs git. `captain.json`, `CAPTAIN_BRAIN` and the pointer file work as before.
- **The whole-sloop hand is renamed all hands.** Its skills sit under `skills/all-hands/` and carry `metadata.hand: all-hands`.
- **The captain hand is renamed the first mate.** Phil is the captain, so no bot holds that title. `start-project`, `gate` and `wrap-gate` sit under `skills/first-mate/` and carry `metadata.hand: first-mate`.

**Run the install command again, not only `update`.** This adds nine skills: `design-process`, its seven pieces and `motion`. `update` skips them for the same reason it skips v1's six. With `ask-issue-status` removed, a full install holds 45 skills.

### Hand drivers

Each hand has a driver, and `captain-phil-mode` is the index that routes work to them. A solo session works as before.

- **A driver per hand.** `first-mate-mode`, `navigator-mode`, `designer-mode`, `builder-mode`, `reviewer-mode` and `scribe-mode` are role cards in seven parts: what the hand owns, what it gets, what it hands on, what it borrows from other hands, the moments it passes on, its hard stops, and its model tier. A hand bot loads its own driver and skills, the all-hands skills and its borrows, and nothing else.
- **`captain-phil-mode` is the index.** It keeps the shared rules and the checklists, adds a map from each moment to the hand and driver that take it, and in a solo session loads a hand's driver when the work reaches that hand. How Claude Code and Hermes run its roll call, greeting, hooks and model tiers moved to its `references/harness/` files.
- **The mode's hooks look in the installer's folder.** They find their script under `.agents/skills/` in the folder the session runs in, then at the top of its git repo, then in your home folder, so a project install in a monorepo app's folder works. The guard runs each hook command in each install layout. In the captain-phil repo itself, where `npm run link-skills` links only `.claude/skills/`, they run the global install's copy.
- **`verify-ui` belongs to all hands.** It moved from the reviewer, so every hand can prove a screen rendered. Installs are flat, so nothing changes in your repo.
- **[CONTRIBUTING.md](CONTRIBUTING.md)** says how to change a hand: add or move a skill, borrow another hand's skill, and keep a driver's shape.

**Run the install command again, not only `update`.** This adds five skills, the drivers other than `reviewer-mode`, and a full install holds 51 skills.

### Portable paths

Ten skills say what to do in plain words, and keep how Claude Code and Hermes each do it in their own `references/harness/claude-code.md` and `references/harness/hermes.md`: `audit-design`, `crewman`, `drift-check`, `review-build`, `run-spike`, `start-project`, `tidy-comments`, `verify-ui`, `workflow-reflection` and `wrap-gate`. Nothing changes in a Claude Code session.

- **`review-build`'s reviewer is built from two files.** The brief is `assets/reviewer.md`, and the agent file's frontmatter is `references/harness/reviewer-frontmatter.txt`. Your `~/.claude/agents/reviewer.md` is the two joined, so the first review after the update finds it differs and offers to reinstall it. With the permission rule on, it prints the two commands for you to run in your own terminal. In Hermes the reviewer bot's own lane and lock keep the build out of its files, and no rule is set up.
- **`workflow-reflection` reads Hermes sessions.** A new `scripts/read-hermes-export.mjs` turns a `hermes sessions export` file into transcripts, and `digest.mjs --harness hermes` digests them. Claude Code digests are the same as before.
- **`verify-ui`'s prober prompt is `assets/ui-prober.md`.** It was `ui-prober.agent.md`. A prober already written into your repo's `.claude/agents/` keeps working.
- **`crewman`'s off-switch hook finds its script from the session's folder first,** then the repo's top folder, then your home folder, so it works from an app in a subfolder of a monorepo.
- **Sub-agent calls wait for their answer.** Claude Code skills that start a sub-agent set `run_in_background: false`, because Claude Code 2.1.341 ran one in the background when it was left unset.
- **Sub-agent briefs go through Hermes word for word.** Hermes refuses a sub-agent goal that holds a placeholder of more than one word in angle brackets, such as `<test plan path>`, so a bot had to reword `review-build`'s brief to send it. The briefs in `audit-design`, `drift-check`, `review-build`, `tidy-comments` and `verify-ui` write those placeholders in square brackets, and the guard fails one that doesn't. `review-build`'s brief changed, so the next review offers to reinstall your Claude Code reviewer agent.

**`update` is enough.** No skill is added or removed.

### Hand bots on Hermes

A hand bot is a Hermes profile that runs one hand's skills from a locked release folder. None of this changes an install made with `npx skills add`.

- **`reviewer-mode` is the first locked bot's driver.** It borrows `design-process` and its pieces, and runs on the strong tier.
- **`setup-bot` writes a bot's config.** `hermes captain-phil setup-bot <hand> --release <folder>` reads the hand's driver and writes the bot's `config.yaml`, then prints the steps the admin runs to lock it. It never runs them itself.
- **The crew runs under one host gateway.** The first real install, on a second Mac, found that Hermes runs one gateway per machine for every bot. `setup-bot` prints one launcher for the host, hands the admin only the bot's skills folder, leaves the lock record with the bot, and points the default profile's dispatcher at each hand.
- **`lock-check` proves the lock.** `hermes captain-phil lock-check` runs 14 checks, from the skills hash against the release manifest to the launcher and the dispatcher, and exits 1 on any miss.
- **The tool guard keeps pirate words out of commits and pull requests.** It reads the text of `git commit` and `gh pr create`, including a message sent through a pipe, a file, a shell variable or a substitution, and blocks the call when the text holds a pirate word.
- **`fuel_left` tells a bot how much of the seat is left.** The plugin tool reads the fuel meter's file and returns used and left percent for the five-hour window and the week, the reset times and the reading's age.
- **`claude_code` runs a bot's Claude Code in the crew tmux session.** A bot under the host gateway can't reach the keychain, so a `claude -p` it starts has no claude.ai connectors. Where a tmux session named `crew` is running, the tool starts the run in a window of it, where the connectors are signed in. `CAPTAIN_PHIL_CREW_SESSION` changes the name.
- **A proof kit for the reviewer bot.** `fixtures/hermes-proof/` builds a throwaway product repo with one planted bug, a brain and a test plan, for a first real review.

**Set up a bot with [The Hermes package](INSTALL.md#the-hermes-package).** An admin with bots from an earlier build copies a fresh release folder, runs `setup-bot` again for each bot, and restarts the gateway, because it loads plugins only when it starts.

### The packages

The skills also ship as a Claude Code plugin and a Hermes package, built from this repo. `npx skills add` stays the default for a designer.

- **One build writes both.** `npm run build` writes `dist/claude-code/` and `dist/hermes/` from `skills/`, and `npm run build:check` fails when either package's skill text differs from the source. The tool guard is one file, copied into both.
- **The plugin runs the mode's hooks in every session.** The Claude Code plugin runs `captain-phil-mode`'s and `crewman`'s hooks from `hooks/hooks.json`, plus the tool guard, not only after a skill loads. Under `npx skills add` they register when the skill runs, as before.

**Pick one form per machine.** With the plugin and an `npx skills add` install both in place, every skill loads twice. [The packages](INSTALL.md#the-packages) has the build and both installs.

### The first mate's voyage

The first mate can run a whole gate as a voyage: cut it into legs, file each leg as a card, and hold a card while the seat is low on fuel.

- **`cut-gates` cuts a gate into legs.** Each leg has one hand, one outcome and its own files, with no decision halfway, sized to a budget. A review goes to a different hand from the build, and every pass line of the gate belongs to a leg.
- **`run-voyage` runs the legs in order.** It briefs a leg from `assets/leg-brief.template.md`, reads the fuel, files or holds the card, takes the result, and moves to the next leg. It files each card itself, with no parent link, so no card goes out without a fuel read.
- **The fuel check holds a card while the seat is low.** `scripts/fuel-gate.mjs` prints one `FILE` or `HOLD` line. At 85% of the five-hour window or of the week, it holds until two minutes after that window resets, so the last 15% of the week stays the designer's. A reading older than 30 minutes, dated more than two minutes ahead of the clock, missing or malformed holds the card until the meter reads again.
- **The fuel meter reads the seat.** `packages/shared/fuel-meter.mjs` opens `claude` in a private tmux server, reads `/usage`, and writes the reading to `~/.config/captain-phil/fuel.json`, or to `CAPTAIN_PHIL_FUEL`. It also reads the `rate_limit_event` every headless stream-json run prints, so a voyage's own runs keep the reading fresh. Whichever reading is newer stays in the file.
- **A seat with no five-hour window works.** Some plans show only the week. The meter writes `"session": null` for them, and the fuel check and `fuel_left` judge the reading on the week.
- **`first-mate-mode` is finished.** Its driver owns the two skills, gets the fuel reading, hands on a held card's resume time, and stops on the fuel and no-link rules.

**Run the install command again, not only `update`.** This adds two skills, `cut-gates` and `run-voyage`, and a full install holds 53. The fuel meter isn't part of the installed skill: it runs from a clone of this repo, and needs tmux and a signed-in `claude`.

### For contributors

- **The guard checks the hands.** `npm run guard` fails a driver whose seven parts are missing or out of order, a skill that calls another hand's skill its driver doesn't borrow, a skill whose own text names a harness, a hook command that can't find its script in one of five install layouts, and a sub-agent brief Hermes would refuse.
- **`npm run guard:selftest` proves each check.** It runs every check against a fixture that plants the break, and fails when one gets through.
- **CI runs every check.** The workflow runs `guard`, `guard:selftest`, `build:check`, `build:selftest` and `test:packages` on a full clone.
