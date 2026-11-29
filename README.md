---
house_style: true
---

# captain-phil

![Captain Phil raising a tankard by a beach fire in Nassau, his crew around him and the ship at anchor under a full moon](.github/captain-phil-nassau.jpg)

Run your agents as Captain Phil runs his company, and I'll thank you to note the mustache while you're at it. These are the articles my crew sails under, packed as skills that stow aboard any repo. Under them the crew works a long voyage in gates, and heaves to at each one for my review. They put every question to me in one fashion and report every finished job in another. Not a hand swears a screen is rendered till some soul has clapped eyes on it. Hail my crew in the pirate's tongue, mind, and they'll have your name on the articles before the tide turns.

## Install

Installing captain-phil takes three commands, not one. `npx skills add` installs skills and nothing else, and neither the host file nor the brain index is a skill, so steps 2 and 3 are separate fetches. Skip either one and every skill runs its own degraded fallback instead of reading the repo's answers, because a skill finds the host file through `captain.json`. The one exception is the in-repo host file: a repo that still keeps it at `.agents/host.json` is read from there, with a warning, and that fallback will be removed in a future release.

### Step 1. The skills

Into one project:

```bash
npx skills add phildesignsthings/captain-phil --skill '*' --agent universal --agent claude-code -y
```

Globally, for every session on the machine:

```bash
npx skills add phildesignsthings/captain-phil -g --skill '*' --agent universal --agent claude-code -y
```

List what the repo publishes without installing any of it:

```bash
npx skills add phildesignsthings/captain-phil -l
```

Refresh every installed skill from `main`:

```bash
npx skills update -p -y
```

The installer writes `.agents/skills/<name>/` with a symlink from `.claude/skills/<name>/`, and records each skill's content hash in `skills-lock.json`.

**Name both `universal` and `claude-code`, and do not use `--all`.** The installer picks its layout from how many distinct directories it is writing to. Name one agent and it sees a single destination, skips the shared folder, and writes a real copy of every skill into `.claude/skills/` instead. Naming `universal` as well gives it the second directory it needs, so it writes each skill once and links to it. `--all` is shorthand for `--skill '*' --agent '*' -y`. That second wildcard installs into every agent the tool knows, not only the ones the repo uses, so it drops an unprefixed `agent/` folder for Eve into repos that do not use Eve.

### Step 2. The host file

Several skills need to know things only the repo can answer: which command starts the app, which branch a pull request goes to, where the design records live. The repo answers once in its host file, and every skill reads its answers by slot. The host file is kept in your brain repo rather than in the product repo, so the product repo stays untouched, and step 3 lists it in the brain's `captain.json`.

Three templates ship in `host/templates/`. Pick the one that matches the repo, set `NAME` to the product repo's name, and paste its block from the root of the brain repo. Each writes `hosts/$NAME.json` and prints the name of the template it wrote, so you see a wrong pick straight away. Each downloads to a temporary file and moves it into place only when the fetch succeeds, so a failed or interrupted fetch leaves no file behind and can simply be run again. Each refuses to overwrite an existing host file, because that file holds answers the template lacks. Move it aside first to start again.

**Expo, React Native.** Starts with `npx expo start --ios`, checks with `tsc --build` and `npx expo lint`, screens under `src/app/`, primitives under `src/components/ui/`.

```bash
(set -o pipefail; f="hosts/${NAME:?set NAME to the repo name}.json"; t="$f.$$"; trap 'rm -f "$t"' EXIT INT TERM; mkdir -p hosts && gh api "repos/phildesignsthings/captain-phil/contents/host/templates/react-native-expo.json" \
  --jq .content | base64 -d > "$t" && [ -s "$t" ] && ln "$t" "$f") && grep '"template"' "hosts/$NAME.json"
```

**React on the web.** Starts with `npm run dev` on port 5173, adds a Prettier check, routes under `src/routes/`, shadcn components under `src/components/ui/`.

```bash
(set -o pipefail; f="hosts/${NAME:?set NAME to the repo name}.json"; t="$f.$$"; trap 'rm -f "$t"' EXIT INT TERM; mkdir -p hosts && gh api "repos/phildesignsthings/captain-phil/contents/host/templates/react-web.json" \
  --jq .content | base64 -d > "$t" && [ -s "$t" ] && ln "$t" "$f") && grep '"template"' "hosts/$NAME.json"
```

**Anything else.** Sets the trunk to `main`, leaves every `checks` command, `docs.index` and `issues.retired` absent, sets the two lists, `records.design` and `surfaces.harnessMarkers`, to empty, and sets every other slot to `null`. A `null` is an answer: it says the repo has none of that thing, so a skill skips that step, says so in one line, and never asks. An absent slot means nobody answered yet, so a skill runs its fallback and offers to record what it finds. Start here when no other template is close, then replace each `null` the repo does have an answer for.

```bash
(set -o pipefail; f="hosts/${NAME:?set NAME to the repo name}.json"; t="$f.$$"; trap 'rm -f "$t"' EXIT INT TERM; mkdir -p hosts && gh api "repos/phildesignsthings/captain-phil/contents/host/templates/minimal.json" \
  --jq .content | base64 -d > "$t" && [ -s "$t" ] && ln "$t" "$f") && grep '"template"' "hosts/$NAME.json"
```

Open the file afterwards and correct the paths the repo does not match, most often `surfaces.root`, `components.dir` and `theme.dir`. Point the `checks` commands at scripts the repo really has. [The host file spec](host/README.md) gives each slot's meaning, the three states a slot can be in, and which skills read it.

A repo with no host file still works. Each skill names its fallback in its `compatibility` frontmatter, runs that degraded path, and offers once to write the answer into the brain's host file, never into the product repo.

### Step 3. The brain's captain.json

The brain is the designer's own repo of taste, plans and notes, laid out however they like. Its root holds `captain.json`, which lists each product repo the designer works in and where that repo's host file is kept in the brain. A skill finds the host file through it, and falls back to the repo's `.agents/host.json` with a warning. The fallback will be removed in a future release; [Migrating from the in-repo host file](captain/README.md#migrating-from-the-in-repo-host-file) links the roadmap.

From the root of the brain repo, fetch the filled template. It downloads to a temporary file and moves it into place only when the fetch succeeds, so a failed or interrupted fetch leaves no file behind and can simply be run again. It refuses to overwrite an existing `captain.json`:

```bash
(set -o pipefail; t="captain.json.$$"; trap 'rm -f "$t"' EXIT INT TERM; gh api "repos/phildesignsthings/captain-phil/contents/captain/templates/captain.json" \
  --jq .content | base64 -d > "$t" && [ -s "$t" ] && ln "$t" captain.json) && cat captain.json
```

Edit its values to match the brain, then point sessions started outside the brain at it. [The brain index spec](captain/README.md) gives the pointer file, the `CAPTAIN_BRAIN` variable, each slot's meaning, and how to move a host file into the brain.

## Skills

The manual is [the articles](skills/whole-sloop/articles/references/articles.md): what each skill does, grouped by the moment it runs, plus how gates work and what the host file answers. It installs with the `articles` skill, so in a consuming repo `/articles` answers the questions this section would. Add a skill's row there, in the commit that adds the skill.

## Versioning

`main` means released. Develop on a branch, merge when a skill is finished, and every consumer's next `npx skills update -p -y` pulls the change.

**`update` refreshes the skills a repo installed. It does not add skills the suite gained since.** It walks the lock file, so it never sees a skill merged to `main` after the repo's install. A consumer picks up a new skill by running the install command again, which adds the missing folders and leaves the rest alone. Each release says which of the two its consumers need.

- **Version history** is the consuming repo's own git log. Commit `.agents/skills/` and `skills-lock.json`, and `git log -- .agents/skills` is the record of what changed when.
- **Rollback** is `git revert` in the consuming repo, not a flag on the installer.
- **Pinning** is not running `update`. The lock file records the hash a repo installed.
- **Never hand-edit an installed skill.** `update` reinstalls from source and overwrites the edit without warning. Fix it in this repo, merge to `main`, then `npx skills update -p -y`.
- **Migrate before you update.** Skills find a repo's host file through the brain's `captain.json`, and read the repo's own `.agents/host.json` only as a fallback that prints a warning. The fallback will be removed in a future release, so move each host file into the brain before updating to it. [Migrating from the in-repo host file](captain/README.md#migrating-from-the-in-repo-host-file) holds the steps, and [the v1 release notes](#v1) say what else the update needs.

## Release notes

### v1

**What v1 adds.** v1 lets any designer drive the suite from their own brain repo, with Phil's taste as the default.

- **The brain's `captain.json`.** One index file at the root of your brain lists each product repo and the place its host file is kept, plus your taste overrides, plans folder and tools. Every skill that reads the host file finds it through `captain.json`, and an offer to record an answer writes to the brain, never into the product repo. [The brain index spec](captain/README.md) holds the slots.
- **The default taste.** It loads only when the work needs it. A skill that makes or judges a design call loads `design-process`, which loads the pieces for that moment and lays your overrides on them. Anything that animates loads `motion`, which takes no overrides. A `[bar]` rule holds no matter what the overrides say, and a `[style]` rule is yours to change.
- **Six skills.** `taste-grill` writes your overrides one question at a time. `plan-it` turns an idea into a gated plan. `test-plan`, `review-build` and `qa-run` write the checks before a build, review a commit against them through a fresh reviewer agent, and run them against a live build. `house-style` holds new code to the patterns of the repo's own code. [The articles](skills/whole-sloop/articles/references/articles.md) give each one's moment and hand.
- **The reviewer's files are protected.** On its first run, `review-build` adds a rule to `~/.claude/settings.json` that stops a build session editing the test plans or the reviewer's own folder, unless you say no. The rule blocks the file-editing tools, and doesn't fully cover shell commands: a build session that writes to those files through the shell can still change them. The product repo is never touched.

**Run the install command again, not only `update`.** `update` skips the six skills, because it walks the lock file and they are not in it. Step 1's install command adds them and leaves the rest alone.

**Migrate before you update.** This release still reads a repo's own `.agents/host.json` when the brain has no host file for it, and prints a one-line warning naming `captain.json`. The fallback will be removed in a future release, and a repo still relying on it then reads as having no host file. Move each host file into the brain and list its repo in `captain.json` before you update to that release. [Migrating from the in-repo host file](captain/README.md#migrating-from-the-in-repo-host-file) holds the steps.

## Contributing

Run `npm run guard` before every commit. CI runs it again on every push and every pull request, but a failing run does not block a merge. Somebody has to read a red run.

The guard checks the skills index against the filesystem both ways, validates the three host templates against `host/host.schema.json`, ties each skill's `metadata.host` to the slots its body reads, fails any skill body outside `references/` that names a particular repo's paths, and runs the house style over every markdown file. It also fails any `SKILL.md` outside `skills/<hand>/<skill>/`, and any skill whose `metadata.hand` disagrees with its folder or with the articles' `## Hands` list. On the brain side, it validates `captain/templates/` against `captain/captain.schema.json`, checks each skill's `metadata.captain` against the schema, and fails any skill's copy of the lookup that differs from `captain/lookup.md`.

`AGENTS.md` holds the rules for an agent editing this repo. `CLAUDE.md` symlinks to it.

## Access

The repo is public and read-only. Anyone can read it, install from it and fork it, but it takes no contributions: issues, discussions and the wiki are off, and only collaborators can open a pull request. To change a skill for your own use, fork the repo and install from the fork. This repo stays the only source for the suite, because `update` reinstalls every installed copy and a local edit does not survive it.

## License

MIT. See [LICENSE](LICENSE).
