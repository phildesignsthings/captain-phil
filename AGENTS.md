---
house_style: true
---

# Editing this repo

This repo publishes agent skills that install into other people's repos. Every rule below exists because a mistake here lands in a repo the author never sees.

## What this repo is

- `skills/<hand>/<skill>/SKILL.md` is one skill, filed under the hand that would run it. Its `references/`, `scripts/` and `assets/` folders install with it and are the only things it can read off disk. The installer drops the hand folder, so a consuming repo gets `.agents/skills/<skill>/` and reads the hand only from `metadata.hand`. The articles' `## Hands` section lists every hand and its skills.
- `host/` is the questionnaire a consuming repo answers in a host file kept in the designer's brain, found through `captain.json`, with the repo's own `.agents/host.json` read as a fallback that will be removed in a future release; see the roadmap: https://github.com/phildesignsthings/captain-phil/projects. It holds the questionnaire, its schema, and three filled templates. **The installer copies skills and nothing else, so `host/` never reaches a consuming repo** — that is why `INSTALL.md` has separate steps for the host file and `captain.json`, and why a template is fetched rather than copied. Read [the host file spec](host/README.md) before touching a slot.
- `captain/` is the spec for the brain's index, `captain.json`: its README, schema, one filled template, and two canonical files a skill copies into its own `references/`. `lookup.md`, the lookup that finds the brain, is copied to `references/captain-lookup.md`. `overrides-format.md`, the format of the designer's taste overrides, is copied to `references/overrides-format.md`. Like `host/`, it never reaches a consuming repo, apart from those copies.
- The default taste ships as skills. `design-process` is the index, and loads seven pieces by design moment: six in the designer hand, and `design-checks` in the reviewer hand. `motion` holds the motion taste and takes no overrides. Each taste heading sits in exactly one of these skills, and `design-process` § Where each heading lives lists them all, motion's included, so an overrides entry finds its rule. A taste heading added, renamed or moved changes that table in the same commit.
- `scripts/skills-guard.mjs` enforces the invariants. Run `npm run guard` before every commit.
- `skills/all-hands/articles/references/articles.md` indexes the skills, and is the suite's manual. It lives inside a skill so it installs, where `README.md` never reaches a consuming repo. A skill and its table row land in the same commit, and so does its row in the README's `## What's in it` table. `INSTALL.md` is the install runbook an agent follows. `README.md` is the overview for a person, and points at both. `CHANGELOG.md` holds the release notes.
- `npm run link-skills` links every skill into `.claude/skills/`, so a session here runs the working copy. The links are gitignored, because a committed one would sit in the repo the installer clones. Run it again after adding, renaming or deleting a skill.

## The rules

- **A portable skill names no host repo's paths.** Apply the generic-versus-host test to every sentence: would the rule hold in a repo that shares none of this one's files? Yes, and it is bundled under the skill's `references/`. No, and it cites the host file by slot.
- **A skill that reads a slot declares it twice** — in `compatibility` as the prose fallback, and in `metadata.host` as the machine-readable list. The guard fails a body that reads an undeclared slot.
- **A `null` slot is an answer.** The repo said it has none of that thing, so the skill skips the step, says so in one line, and never asks.
- **Never put a `SKILL.md` anywhere but `skills/<hand>/<skill>/SKILL.md`.** The installer treats every `SKILL.md` it finds as a skill named after its parent folder, so a stray one publishes a skill nobody wrote. One in a hand folder publishes the hand as a skill. Installs are flat, so two skills of one name under different hands install over each other.
- **A bundled script compares REAL paths in its main-module guard.** A skill installs as `.agents/skills/<name>/` with `.claude/skills/<name>` symlinked at it, so `import.meta.url` is resolved while the entry path a user types is not. Comparing the two raw strings makes the script exit 0 having run nothing, and a check that silently passes is worse than no check. Use `realpathSync` on both sides, as `skills/scribe/write-doc/scripts/house-style.mjs` does.
- **Never add a dependency.** `package.json` is `private` with no `dependencies`, and the guard runs on the standard library alone. A guard that needs an install step is a guard that stops running.
- **A copy of a canonical file matches it byte for byte.** An installed skill reads nothing outside its folder, so every skill that declares `metadata.captain` ships a copy of `captain/lookup.md`, and every skill that reads the `taste` slot ships a copy of `captain/overrides-format.md`. Edit the canonical file, then copy it over every copy in the same commit. The guard fails a copy that drifts, and a `taste` reader with no copy.
- **No `` !`…` `` command line in a skill.** Claude Code refuses one under `claude -p` before the model runs, so the session ends at turn 0 for every headless runner. Write a plain step that says to run the command instead, with its fallbacks as prose.
- **Cite a bundled reference by its path inside the skill** — `references/criteria.md`, never a path that walks out of the folder. An installed skill is one directory and nothing above it exists.
- **Write to the house style.** `skills/scribe/write-doc/scripts/house-style.mjs` is the single copy of the mechanical rules; the guard runs it over every markdown file in the repo.
- **Run a command verbatim before writing it down.** Every command this repo hands a user gets pasted into an empty directory first, and the result read. Two rounds shipped a command nobody had run: a `cp` whose path only resolves inside captain-phil, and a single-agent install that writes twenty-four real copies instead of symlinks. Both die in ten seconds in a scratch directory.
- **The install commands have one home, and it is `INSTALL.md`.** Anywhere else cites a step by name rather than repeating the flags. A second copy is a copy that keeps the old flags: the commit that took `--all` out of the README left it in this file, and the whole subject of that commit was removing `--all`. The one exception is step 1's project command in `README.md`, for people who type it themselves, and the guard fails it when it differs from `INSTALL.md`.
- **Every hand has a driver, `skills/<hand>/<hand>-mode/`, with seven parts in this order: Mine, Gets, Hands on, Borrows, Not mine, Stops, Model.** Its `metadata.borrows` is a list and its `metadata.model` is `strong` or `fast`. The guard fails a driver missing a part, holding one out of order or carrying an extra one. A hand with no driver yet sits in `DRIVERS_PENDING` with the gate that writes it. [CONTRIBUTING.md](CONTRIBUTING.md) says how to change a hand.
- **A skill calls another hand's skill only through a borrow line.** Its hand's driver lists the skill in `metadata.borrows`, because a hand bot loads its own skills, the all-hands skills and its borrows, and nothing else. The guard fails a skill that names another hand's skill, in backticks or as a slash command, without one.
- **A skill names no harness.** The body says what to do in plain words, and `references/harness/claude-code.md` and `references/harness/hermes.md` say how. The guard reads every markdown file in a skill outside `references/harness/`, and every other file there that holds no NUL byte, its scripts and assets included. It fails one that names one harness's folders, variables or tools, such as `~/.claude`, `$CLAUDE_PROJECT_DIR`, the Agent tool, `claude -p` or `delegate_task`. A skill that still does sits in `HARNESS_PENDING` with the gate that moves it.
- **A new skill, or a change to a skill's steps, tools or harness reference, gets a smoke test in Claude Code and in Hermes before it merges.** Wording, examples and typo fixes don't. The guard prints a reminder when a diff looks like one, and never fails on it.
- **A brief a skill sends to a sub-agent holds no placeholder of more than one word in angle or curly brackets.** Hermes refuses a `delegate_task` goal that carries one, so a brief writes it in square brackets instead. Every skill whose `references/harness/hermes.md` names `delegate_task` lists its brief files in `SUBAGENT_BRIEFS`, and the guard fails a marker in one of them, or a skill with no entry.
- **`npm run guard:selftest` runs each of the five checks above on its fixtures in `scripts/guard-fixtures/`, and fails when a check lets one through.** A fixture's skill files are named `SKILL.fixture.md`, because the installer publishes a `SKILL.md` wherever it finds one.

## Adding a skill

1. Create `skills/<hand>/<skill>/SKILL.md` with `name`, `description` and `when_to_use` folded as `>-`. The folder is named after the skill and sits in the folder of the hand that runs it.
2. Set `metadata.suite: captain-phil`, `metadata.hand` to that hand, `metadata.host` where the skill reads any host slot, and `metadata.captain` where it reads a `captain.json` slot, copying `captain/lookup.md` to `references/captain-lookup.md`. Where it reads the `taste` slot, also copy `captain/overrides-format.md` to `references/overrides-format.md`.
3. Write `compatibility` naming the fallback for every slot listed.
4. Add `argument-hint` where the body reads `$1`.
5. Bundle whatever the skill reads off disk under `references/`, `scripts/` or `assets/`.
6. Add one row to the `## Skills` table in `skills/all-hands/articles/references/articles.md`, under the moment the skill runs, saying what it does. Add the skill to its hand's bullet in the `## Hands` section, and add the same row to the README's `## What's in it` table. Add a row to the Mine table of its hand's driver, `skills/<hand>/<hand>-mode/SKILL.md`, saying when it runs.
7. Run `npm run link-skills`.
8. Run `npm run guard`.

## Retiring a skill

1. Delete `skills/<hand>/<skill>/`.
2. Remove its row from the `## Skills` table and its name from its hand's bullet in the `## Hands` section of `skills/all-hands/articles/references/articles.md`, its row from the README's `## What's in it` table, and its row from the Mine table of its hand's driver.
3. Remove every other mention: skills that call it, `host/README.md`, and the slot descriptions in `host/host.schema.json`. `git grep -n <skill>` then finds it only in `CHANGELOG.md`.
4. Check each slot it read still has a reader. A slot left with none is removed, by the reverse of `host/README.md` § Adding a slot.
5. Say in `CHANGELOG.md` that it is retired, with the command that takes an installed copy out of a repo, `npx -y skills@1.9.0 remove <skill> -y`.
6. Run `npm run link-skills`, then `npm run guard`.

## Adding a slot

`host/README.md` § Adding a slot holds the six steps. Do not add a slot no skill reads.

## Checking a change reached a consuming repo

The guard never runs in a consuming repo, so a rule about how an installed skill behaves has to be tested by installing it:

1. Create a scratch repo and run the project form of [step 1 of INSTALL.md](INSTALL.md#step-1-install-the-skills) in it.
2. Confirm `.claude/skills/<name>` is a symlink into `.agents/skills/`.
3. From a scratch brain, run [step 2](INSTALL.md#step-2-set-up-captainjson) to set up its `captain.json`, then [Add a product repo](INSTALL.md#add-a-product-repo) to give the scratch repo a host file and list it there, picking the block whose template matches the scratch repo.
4. Invoke the skill in a fresh session and read what it does with an absent slot and a `null` one.
