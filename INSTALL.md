---
house_style: true
---

# Installing captain-phil

This is a runbook for an agent. Run the steps in order, and confirm each "Done when" line before the next step.

Setup happens once per designer, in two steps: install the skills, then set up the brain's `captain.json`. It needs no product repo. Adding a product repo is a separate part, run at setup where the designer has one, or any time later. `npx skills add` installs skills and nothing else, so `captain.json` and each host file are separate fetches. Where either is missing, every skill runs its fallback in place of the answers.

| Part | Writes | Where |
|:---|:---|:---|
| Step 1 | The skills | Globally (default), or the product repo if the team asked |
| Step 2 | `captain.json`, the brain's index, and the pointer file to it | The brain's root, and `~/.claude/captain.json` |
| Notes about a computer (optional) | One page of notes per computer | Outside any product repo, such as the brain |
| Add a product repo | One host file per product repo, `hosts/<repo>.json`, and the repo's entry in `captain.json` | The brain |
| The packages | The skills as a Claude Code plugin, or as a Hermes package for hand bots, in place of step 1 | A clone of this repo |

## Setup, once per designer

### Before you start

1. Confirm `npx` and `gh` run, and that `gh auth status` shows a logged-in account. Step 2 and adding a product repo fetch through `gh api`.
2. Get the brain's path from the designer. The brain is the designer's own folder of taste, plans and notes, laid out however they like. It can be a git repo, but it doesn't have to be. Where they have none, ask before creating one.
3. Ask whether the designer already has a product repo, the repo the skills work in. The skills don't live there: they install globally (item 4). A product repo is optional at setup. Where they have one, get its path, and add it after setup in [Add a product repo](#add-a-product-repo).
4. The skills install globally by default, so they go with the designer into every repo and the product repo stays untouched. **Warning:** don't install into the product repo unless the designer says their team wants the skills committed there. Don't ask; global is the answer unless they bring it up.

Done when: you hold the brain's path, the product repo's path where the designer has one, and `gh auth status` exits 0.

### Step 1. Install the skills

Run the global form unless the team asked for a project install (item 4). Never install into the brain: Claude Code loads project skills only from the folder the session runs in, and the designer works in the product repo.

- The default, the global form, from anywhere:

  ```bash
  npx skills add phildesignsthings/captain-phil -g --skill '*' --agent universal --agent claude-code -y
  ```

- Only if the team asked for it (item 4), the project form, from the folder the designer starts sessions in: the product repo's root, or the app's folder in a monorepo. It isn't the default because it puts every skill in the suite into someone else's repo, often committed, where teammates and clients see them.

  ```bash
  npx skills add phildesignsthings/captain-phil --skill '*' --agent universal --agent claude-code -y
  ```

**Name both `universal` and `claude-code`, and never use `--all`.** The installer picks its layout from how many directories it writes to. With one agent named, it writes a real copy of every skill into `.claude/skills/`. With `universal` named too, it writes each skill once into `.agents/skills/` and links to it. `--all` means `--skill '*' --agent '*' -y`, and the second wildcard installs into every agent the tool knows, which leaves folders for agents the designer doesn't use.

To list what the repo publishes without installing anything, run `npx skills add phildesignsthings/captain-phil -l`.

Done when, for the global form:

- `~/.agents/skills/articles/SKILL.md` exists.
- `readlink ~/.claude/skills/articles` prints `../../.agents/skills/articles`.

Done when, for the project form, in the product repo:

- `.agents/skills/articles/SKILL.md` exists.
- `readlink .claude/skills/articles` prints `../../.agents/skills/articles`.
- `skills-lock.json` exists and records each skill's content hash.

### Step 2. Set up captain.json

`captain.json` sits at the brain's root. It names the taste overrides file and the plans folder, and lists each product repo and the place its host file is kept. A skill finds the host file through it.

1. From the brain's root, fetch the filled template. It refuses to overwrite an existing `captain.json`:

   ```bash
   (set -o pipefail; t="captain.json.$$"; trap 'rm -f "$t"' EXIT INT TERM; gh api "repos/phildesignsthings/captain-phil/contents/captain/templates/captain.json" \
     --jq .content | base64 -d > "$t" && [ -s "$t" ] && ln "$t" captain.json) && cat captain.json
   ```

   The block downloads to a temporary file and moves it into place only when the fetch succeeds, so a failed or interrupted fetch leaves no file behind and can run again.

2. Set `taste` to the designer's overrides file, and `plans` to their plans folder.
3. Replace `products` with an empty list, `"products": []`, which removes the example `my-app` entry. An empty list says no repo is listed yet, and [Add a product repo](#add-a-product-repo) fills it.
4. Set any setting the brain has none of to `null`.
5. Run this once from the brain's root, so a session in a product repo can find the brain. It writes the pointer file `~/.claude/captain.json`, and refuses to overwrite one:

   ```bash
   mkdir -p ~/.claude && (set -C; printf '{"brain": "%s"}\n' "$PWD" > ~/.claude/captain.json)
   ```

   A designer with more than one brain sets `CAPTAIN_BRAIN` per shell instead, and the variable wins over the pointer file.

[The brain index spec](captain/README.md) gives each setting's meaning and the order a skill searches for the brain.

Done when:

- `node -e 'JSON.parse(require("fs").readFileSync("captain.json", "utf8"))'` exits 0 in the brain.
- `products` is `[]`, or lists only repos added through [Add a product repo](#add-a-product-repo).
- `cat ~/.claude/captain.json` prints the brain's path, or `CAPTAIN_BRAIN` holds it.

## Notes about a computer

This part is optional. Run it once for each new computer the skills work on, after step 1. The page holds what a job needs to know about that computer before it starts.

1. Find the blank page, which step 1 installed: `~/.agents/skills/run-voyage/assets/computer-notes.template.md` for a global install, or `.agents/skills/run-voyage/assets/computer-notes.template.md` in the project for a project install.
2. Copy it to a folder outside any product repo, such as the brain, and name the copy after the computer. Leave the installed page blank, because an update overwrites it.
3. Add notes as you learn them, one to a line. Never write down a password or a token: say where the login is kept.
4. Give the copy's path under "Computer notes" in the brief of each job that runs on that computer.

Done when: the copy exists outside every product repo, and holds no password or token.

## Add a product repo

Adding a product repo is optional at setup. Run it during setup where the designer has a repo, or any time later, once per repo. Each repo gets a host file in the brain and an entry in `captain.json`.

A repo with no host file still works. Each skill names its fallback in its `compatibility` frontmatter, runs it, and offers once to write the answer into the brain's host file, never into the product repo. A skill run in a repo `captain.json` doesn't list offers once to add its entry and create its host file.

The host file answers what only the product repo knows: the command that starts the app, the branch a pull request goes to, where the design records live. It lives in the brain, so the product repo stays untouched.

1. Pick the template that matches the product repo:

   | Template | Pick it for | What it sets |
   |:---|:---|:---|
   | `react-native-expo` | Expo and React Native | Starts with `npx expo start --ios`, checks with `tsc --build` and `npx expo lint`, screens in `src/app/`, primitives in `src/components/ui/` |
   | `react-web` | React on the web | Starts with `npm run dev` on port 5173, adds a Prettier check, routes in `src/routes/`, shadcn components in `src/components/ui/` |
   | `minimal` | Anything else | Trunk `main`. Every `checks` command, `docs.index` and `issues.retired` absent. `records.design` and `surfaces.harnessMarkers` empty. Every other setting `null` |

2. From the brain's root, set `NAME` to the product repo's name, such as `export NAME=my-app`.
3. Run the block for the template you picked. Each writes `hosts/$NAME.json` and prints the template it wrote.

   Expo and React Native:

   ```bash
   (set -o pipefail; f="hosts/${NAME:?set NAME to the repo name}.json"; t="$f.$$"; trap 'rm -f "$t"' EXIT INT TERM; mkdir -p hosts && gh api "repos/phildesignsthings/captain-phil/contents/host/templates/react-native-expo.json" \
     --jq .content | base64 -d > "$t" && [ -s "$t" ] && ln "$t" "$f") && grep '"template"' "hosts/$NAME.json"
   ```

   React on the web:

   ```bash
   (set -o pipefail; f="hosts/${NAME:?set NAME to the repo name}.json"; t="$f.$$"; trap 'rm -f "$t"' EXIT INT TERM; mkdir -p hosts && gh api "repos/phildesignsthings/captain-phil/contents/host/templates/react-web.json" \
     --jq .content | base64 -d > "$t" && [ -s "$t" ] && ln "$t" "$f") && grep '"template"' "hosts/$NAME.json"
   ```

   Anything else:

   ```bash
   (set -o pipefail; f="hosts/${NAME:?set NAME to the repo name}.json"; t="$f.$$"; trap 'rm -f "$t"' EXIT INT TERM; mkdir -p hosts && gh api "repos/phildesignsthings/captain-phil/contents/host/templates/minimal.json" \
     --jq .content | base64 -d > "$t" && [ -s "$t" ] && ln "$t" "$f") && grep '"template"' "hosts/$NAME.json"
   ```

4. Open `hosts/$NAME.json` and correct each path the product repo does not match, most often `surfaces.root`, `components.dir` and `theme.dir`.
5. Point each `checks` command at a script the product repo has.
6. Replace each `null` the product repo has an answer for.
7. Add the repo's entry to `products` in the brain's `captain.json`, with all five keys:

   ```json
   { "name": "my-app", "path": "~/code/my-app", "host": "hosts/my-app.json", "reference": null, "notes": "notes/my-app.md" }
   ```

   `name` is `$NAME`, `path` is the product repo's root, and `host` is the file the block wrote. `reference` names a second repo whose code style new code copies, and `notes` names the designer's notes on this repo's code. Set either to `null` where the designer has none, and never drop them.

A block downloads the same safe way as the `captain.json` fetch, and refuses to overwrite an existing host file, which holds answers the template lacks. To start again, move the old file aside.

A setting has three states. A value is the answer. A `null` says the repo has none of that thing, so a skill skips the step, says so in one line, and never asks. An absent setting means nobody answered, so a skill runs its fallback and offers to record what it finds. [The host file spec](host/README.md) gives each setting's meaning and the skills that read it.

Done when:

- The block printed the `"template"` line of the template you picked.
- `node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))' "hosts/$NAME.json"` exits 0.
- Every path in the host file exists in the product repo.
- `node -e 'JSON.parse(require("fs").readFileSync("captain.json", "utf8"))'` still exits 0 in the brain.
- The repo's `products` entry has `path` set to the product repo, and its `host` file exists in the brain.
- A fresh session in the product repo runs `/articles`, and it reports the host file found in the brain.

## The packages

The skills also ship as two packages, built from this repo: a Claude Code plugin, and a Hermes package for hand bots. Step 1's `npx skills add` keeps working, and stays the default for a designer. Pick one form per machine: with both, every skill loads twice.

### Build the packages

From any folder, with Node 22 or later:

```bash
git clone https://github.com/phildesignsthings/captain-phil.git && cd captain-phil && npm run build:check
```

It writes `dist/claude-code/` and `dist/hermes/`, then checks that both packages carry the source's skill text word for word.

Done when: the last line reads `build:check: ok`.

### The Claude Code plugin

From the clone's root:

```bash
claude plugin marketplace add ./dist/claude-code
claude plugin install captain-phil@captain-phil
```

The plugin reads its files from `dist/claude-code/` where they sit, so keep the clone. To update, run `git pull` and `npm run build:check` in it, then start a fresh session. Each skill's name takes the plugin's prefix, as in `/captain-phil:captain-phil-mode`.

**Warning:** the plugin runs three hooks in every session, not only after a skill loads: `captain-phil-mode`'s asking rules, `crewman`'s off switch, and a guard that blocks pirate words in a commit message or a pull request.

Done when:

- `claude plugin list` shows `captain-phil@captain-phil` with `Status: ✔ enabled`.
- `claude plugin details captain-phil` lists the skills and `Hooks (3)  PreToolUse, UserPromptSubmit, Stop`.

### The Hermes package

This part is for the admin who sets up hand bots. The release folder belongs to the admin and is read-only to the bots, so file permissions keep any bot from changing a skill.

1. From the clone's root, set `RELEASE` to a folder that doesn't exist yet, such as `export RELEASE=/Users/Shared/captain-phil`. Copy the package in and write its manifest:

   ```bash
   mkdir "$RELEASE" && cp -R dist/hermes/. "$RELEASE" && cd "$RELEASE" && find skills -type f ! -name .DS_Store -print0 | LC_ALL=C sort -z | xargs -0 shasum -a 256 > skills.sha256
   ```

2. Check the plugin loads:

   ```bash
   hermes plugins doctor "$RELEASE/plugin" --ci
   ```

3. For each bot, as the bots' user, with `HERMES_HOME` set to that bot's home, link the plugin in, enable it, and write the bot's config. The example writes the reviewer's:

   ```bash
   mkdir -p "$HERMES_HOME/plugins" && ln -s "$RELEASE/plugin" "$HERMES_HOME/plugins/captain-phil" && hermes plugins enable captain-phil
   hermes captain-phil setup-bot reviewer --release "$RELEASE"
   ```

   `setup-bot` prints the config it wrote, then the steps the admin runs to lock the bot. Restart the gateway afterwards, because it loads plugins only when it starts.

Done when:

- `ls "$RELEASE"` lists `plugin`, `skills` and `skills.sha256`.
- The doctor prints `OK` and `registrations: 1 tool(s), 1 hook(s)`.
- `setup-bot` prints the bot's config, starting `setup-bot: <hand>, from` the driver in `$RELEASE`.

## Updating

`main` is the released suite.

- **Refresh installed skills** with `npx skills update -g -y`. For a project install, run `npx skills update -p -y` in the product repo.
- **Add skills the suite gained** by running step 1's install command again. `update` walks the lock file, `~/.agents/.skill-lock.json` globally or `skills-lock.json` in a project, so it never sees a skill added after the install. Each release in [CHANGELOG.md](CHANGELOG.md) says which of the two it needs.
- **Remove a retired skill** with `npx -y skills@1.9.0 remove <skill> -g -y`. For a project install, drop `-g` and run it in the product repo.
- **Keep history** in a project install by committing `.agents/skills/` and `skills-lock.json`. `git log -- .agents/skills` is the record, and `git revert` is the rollback.
- **Pin a version** by not running `update`. The lock file records the hash you installed.
- **Never hand-edit an installed skill.** `update` reinstalls from source and overwrites the edit without warning. Changing a skill needs written permission from the owner. See [LICENSE](LICENSE).
- **Migrate before you update.** A repo that keeps its host file at `.agents/host.json` still works, with a warning naming `captain.json`. A future release stops reading it, so move each one into the brain first, by [Migrating from the in-repo host file](captain/README.md#migrating-from-the-in-repo-host-file).
