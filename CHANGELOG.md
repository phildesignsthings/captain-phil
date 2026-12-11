---
house_style: true
---

# Changelog

Each release says what it adds, and whether an install needs `npx skills update` or the install command again. [INSTALL.md](INSTALL.md#updating) has both.

## v1.0.0 (2026-12-10)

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
