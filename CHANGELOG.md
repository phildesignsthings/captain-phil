---
house_style: true
---

# Changelog

Each release says what it adds, and whether an install needs `npx skills update` or the install command again. [INSTALL.md](INSTALL.md#updating) has both.

## Silly, Normal and Careful

- **Each job has a level that sets how hard it is checked.** A Silly job is a throwaway in a project of its own: you try it before any review, and what was left out is listed in its `SKIPPED.md`. Say "harden it" and the review starts from that list. Normal, the level when the ask doesn't make it clear, is one review pass plus a check of the fix. Careful keeps up to three rounds, and covers passwords or keys, deleting files, real user or client data, and anything that ships or goes online. [`captain-phil-mode`](skills/all-hands/captain-phil-mode/SKILL.md#levels) defines them.

**`update` is enough.** No skill is added or removed.

## Faster Paper drawing

- **`paper` writes a page in one call, and screenshots each screen once.** Boards and notes go into the page as top-level frames in one `write_jsx`, in place of a small write and a screenshot per group. The new `references/one-write.md` shows a review page written that way. `show-me` also stops redrawing a repeated pattern on every screen: two or three examples, and one line naming the rest. `audit-design` and `designer-mode` carry the matching lines.

**`update` is enough.** No skill is added or removed.

## v1

**What v1 adds.** v1 lets any designer drive the suite from their own brain, with Phil's taste as the default.

- **The brain's `captain.json`.** One index file at the root of your brain lists each product repo and the place its host file is kept, plus your taste overrides, plans folder and tools. Every skill that reads the host file finds it through `captain.json`, and an offer to record an answer writes to the brain, never into the product repo. [The brain index spec](captain/README.md) holds the slots.
- **The default taste.** It loads only when the work needs it. A skill that makes or judges a design call loads `design-process`, which loads the pieces for that moment and lays your overrides on them. Anything that animates loads `motion`, which takes no overrides. A `[bar]` rule holds no matter what the overrides say, and a `[style]` rule is yours to change.
- **Six skills.** `taste-grill` writes your overrides one question at a time. `plan-it` turns an idea into a gated plan. `test-plan`, `review-build` and `qa-run` write the checks before a build, review a commit against them through a fresh reviewer agent, and run them against a live build. `house-style` holds new code to the patterns of the repo's own code. [The articles](skills/all-hands/articles/references/articles.md) give each one's moment and hand.
- **The reviewer's files are protected.** On its first run, `review-build` adds a rule to `~/.claude/settings.json` that stops a build session editing the test plans or the reviewer's own folder, unless you say no. The rule blocks the file-editing tools, and doesn't fully cover shell commands: a build session that writes to those files through the shell can still change them. The product repo is never touched.

**Run the install command again, not only `update`.** `update` skips the six skills, because it walks the lock file and they are not in it. [Step 1 of INSTALL.md](INSTALL.md#step-1-install-the-skills) adds them and leaves the rest alone.

**Migrate before you update.** This release still reads a repo's own `.agents/host.json` when the brain has no host file for it, and prints a one-line warning naming `captain.json`. The fallback will be removed in a future release, and a repo still relying on it then reads as having no host file. Move each host file into the brain and list its repo in `captain.json` before you update to that release. [Migrating from the in-repo host file](captain/README.md#migrating-from-the-in-repo-host-file) holds the steps.

## Since the release check

A cold run of v1 in a fresh brain found two bugs that stopped setup and a handful of smaller ones. These changes fix them, and apply the calls made after the run.

- **The roll call runs in print mode.** `captain-phil-mode` and `crewman` run the roll-call script as a plain step, so a `claude -p` session no longer ends before its first turn. With no answer, the greeting says "shipmate".
- **A failed fetch leaves no file.** Step 2 and Add a product repo in [INSTALL.md](INSTALL.md), and the host file spec's template fetch, write to a temporary file and move it into place only when the fetch succeeds. Add a product repo says what a `null` slot means, and the minimal template leaves `docs.index` and `issues.retired` absent.
- **The taste loads on demand.** `captain-phil-mode` no longer loads a taste when the session opens. The default taste is split into an index, `design-process`, and seven pieces it loads for each design moment, with no rule lost in the split and one rule added: copy drafts are brought for the designer to react to. Motion is its own skill, `motion`, and takes no overrides. An override under the clarity heading or a motion heading is set aside and reported, never applied.
- **`house-style` has a quality floor.** New code matches the repo's conventions, but never copies its defects: a short list of `[bar]` rules holds whatever the example code does, and the report names the example's weak spots by file and line.
- **The reviewer skills check more.** `test-plan` writes a pass line for each control of a kind, not one sample. `review-build` counts review rounds per branch. `new-screen` stops every server it started before it hands back.
- **`new-screen` runs the design checks.** It loads `design-checks` with the intent, and runs its pre-flight list and the unslop design check on every state before it hands back. The default taste also covers a settings page's title and row weight, a reading column on wide screens, a switch that names its state, an error that says what to do next, and 3:1 contrast on controls.
- **`ask-issue-status` is retired.** No skill calls it, and the slots it read have other readers. To take an installed copy out of a repo, run `npx -y skills@1.9.0 remove ask-issue-status -y` there.
- **The brain is a folder, not a repo.** The docs and the lookup call it "your brain", not "brain repo", because the lookup takes any folder and never needs git. `captain.json`, `CAPTAIN_BRAIN` and the pointer file work as before.
- **The captain hand is renamed the first mate.** Phil is the captain, so no bot holds that title. `start-project`, `gate` and `wrap-gate` sit under `skills/first-mate/` and carry `metadata.hand: first-mate`.

**Run the install command again, not only `update`.** This adds nine skills: `design-process`, its seven pieces and `motion`. `update` skips them for the same reason it skips v1's six. With `ask-issue-status` removed, a full install holds 45 skills.

## Hand drivers

Each hand has a driver, and `captain-phil-mode` is the index that routes work to them. A solo session works as before.

- **A driver per hand.** `first-mate-mode`, `navigator-mode`, `designer-mode`, `builder-mode`, `reviewer-mode` and `scribe-mode` are role cards in seven parts: what the hand owns, what it gets, what it hands on, what it borrows from other hands, the moments it passes on, its hard stops, and its model tier. A hand bot loads its own driver and skills, the all-hands skills and its borrows, and nothing else.
- **`captain-phil-mode` is the index.** It keeps the shared rules and the checklists, adds a map from each moment to the hand and driver that take it, and in a solo session loads a hand's driver when the work reaches that hand. How Claude Code and Hermes run its roll call, greeting, hooks and model tiers moved to its `references/harness/` files.
- **The mode's hooks look in the installer's folder.** They find their script under `.agents/skills/` in the folder the session runs in, then at the top of its git repo, then in your home folder, so a project install in a monorepo app's folder works. The guard runs each hook command in each install layout. In the captain-phil repo itself, where `npm run link-skills` links only `.claude/skills/`, they run the global install's copy.
- **`verify-ui` belongs to all hands.** It moved from the reviewer, so every hand can prove a screen rendered. Installs are flat, so nothing changes in your repo.
- **`paper` belongs to all hands.** It moved from the designer, so any hand can draw a plan, a flow or a diagram in Paper, not only a screen. It also points at Paper's components, and a Hermes hand bot's `setup-bot` prints the paper MCP server entry for its config. Installs are flat, so nothing changes in your repo.
- **`show-me` covers review and plans.** Anything you judge goes through it: options as before, and finished work or a larger plan as a Paper review board. The board explains itself, with sticky notes beside what they're about, a summary at the top-left, and sections in rows of four or five, read left to right. `paper` defers to it for how a review page reads, and every driver points at it where it hands you work to judge. Installs are flat, so nothing changes in your repo.
- **[CONTRIBUTING.md](CONTRIBUTING.md)** says how to change a hand: add or move a skill, borrow another hand's skill, and keep a driver's shape.
- **A review rides on the card it reviews.** The builder, the designer and the scribe send a finished job on to the reviewer on the same card, and the reviewer closes it on a pass or sends it back naming each important finding. A third failed round stops it for the designer. The first mate files no review jobs of their own, and raises the pull request once the review passes. The new reviewer skill `sdlc-review` is the way in: Hermes loads a skill of that name on every review run, so the suite ships its own and the reviewer follows `review-build`. In Claude Code, `run-voyage` starts the reviewer after the hand. Hermes hand bots need the new managed scope from `setup-bot`, which turns `kanban.review_dispatch` on. Run the install command again to add `sdlc-review`.
- **A hand bot runs Claude Code only through the `claude_code` tool.** The builder, designer and reviewer drivers say so, and a bot whose tool finds no `crew` tmux session blocks its card as a capability gap instead of trying another route. The plugin's hook blocks a `claude -p` typed into a bot's terminal, which runs under the host gateway and isn't logged in, including behind `bash -c`, `sudo`, `xargs`, `caffeinate`, `npx` and shell words like `then`; it catches a bot sliding back into the habit, not one set on getting round it, and `captain-phil-mode`'s Hermes reference lists what it doesn't cover. `lock-check` gains a fifteenth line, `crew_session`: the session is open and its Claude Code is logged in to claude.ai, or the fix in one line.

**Run the install command again, not only `update`.** This adds five skills, the drivers other than `reviewer-mode`, and a full install holds 51 skills.

## Portable paths

Ten skills say what to do in plain words, and keep how Claude Code and Hermes each do it in their own `references/harness/claude-code.md` and `references/harness/hermes.md`: `audit-design`, `crewman`, `drift-check`, `review-build`, `run-spike`, `start-project`, `tidy-comments`, `verify-ui`, `workflow-reflection` and `wrap-gate`. Nothing changes in a Claude Code session.

- **`review-build`'s reviewer is built from two files.** The brief is `assets/reviewer.md`, and the agent file's frontmatter is `references/harness/reviewer-frontmatter.txt`. Your `~/.claude/agents/reviewer.md` is the two joined, so the first review after the update finds it differs and offers to reinstall it. With the permission rule on, it prints the two commands for you to run in your own terminal. In Hermes the reviewer bot's own lane and lock keep the build out of its files, and no rule is set up.
- **`workflow-reflection` reads Hermes sessions.** A new `scripts/read-hermes-export.mjs` turns a `hermes sessions export` file into transcripts, and `digest.mjs --harness hermes` digests them. Claude Code digests are the same as before.
- **`verify-ui`'s prober prompt is `assets/ui-prober.md`.** It was `ui-prober.agent.md`. A prober already written into your repo's `.claude/agents/` keeps working.
- **`crewman`'s off-switch hook finds its script from the session's folder first,** then the repo's top folder, then your home folder, so it works from an app in a subfolder of a monorepo.
- **Sub-agent calls wait for their answer.** Claude Code skills that start a sub-agent set `run_in_background: false`, because Claude Code 2.1.341 ran one in the background when it was left unset.
- **Sub-agent briefs go through Hermes word for word.** Hermes refuses a sub-agent goal that holds a placeholder of more than one word in angle brackets, such as `<test plan path>`, so a bot had to reword `review-build`'s brief to send it. The briefs in `audit-design`, `drift-check`, `review-build`, `tidy-comments` and `verify-ui` write those placeholders in square brackets, and the guard fails one that doesn't. `review-build`'s brief changed, so the next review offers to reinstall your Claude Code reviewer agent.

**`update` is enough.** No skill is added or removed.

## Lasting the five-hour window

A crew that shares one seat ran out of usage in its first hours, almost all of it the model rereading its own session one small step at a time. These changes let it last the whole window.

- **`paper` writes a page in one call.** Boards and notes go into the page's root node as top-level frames in one `write_jsx`, each placed by its own `left` and `top`. Rows and notes come from data arrays, each finished screen gets one screenshot, and an image check runs once at the end of a leg. The new `references/one-write.md` shows a review page in three calls. This replaces Paper's own advice to write one small group per call, which is meant for a person watching. `show-me` and `designer-mode` point at it. On a fixed test board (one screen, three notes, a summary; two runs each), the calls fell from 41 to 13 and the tokens from 1.5M to 0.6M.
- **`run-voyage` runs the road actively.** At every wake the first mate triages what waits (what blocks other work, then what the designer needs next, then what the client was promised), marks each leg heavy or light, and files only as many as the road's lanes allow. The fuel check's `FILE` line ends with the road's width: two heavy lanes and four light ones, narrowed to one and two at 60% of the five-hour window, or earlier whenever the window is spent faster than its hours pass, so the fuel lasts the whole window. Every held leg gets a one-line reason. The leg brief gains a Weight line, and where the repo keeps scope or workflow docs, a last pass line that the reviewer checks: the pull request's Scope line names the IDs it changed, or none (cosmetic), and any behavior change brings its matching scope doc edit in the same pull request.
- **The lanes count across the whole board.** Each gate had its own first mate counting only its own legs, so three gates started in one evening ran five heavy legs at once. The new `lane-check.mjs` in `run-voyage` counts every running or in-review card on the board by weight, whichever first mate filed it, against the road's width, and prints `FILE` or `HOLD · waiting for a lane` with who holds the lanes. Legs carry a `[heavy]` or `[light]` tag at the start of their title, and an untagged card counts as heavy. In Hermes, a first mate on a dispatched card reads the board read-only (a worker gets no `kanban_list`), and parks its own card for 15 minutes while it holds a leg for a lane, so it looks again when another gate frees one. The Hermes harness file names the dispatcher's own caps, `kanban.max_in_progress` and `kanban.max_in_progress_per_profile`, and why they can't replace the count.
- **Paper's tools load up front, and the designer draws on the fast tier.** `setup-bot` writes `tools.tool_search.enabled: off` for the designer and the reviewer, so a Paper call is one step instead of a search, a describe and a wrapped call. `designer-mode` moves to the fast tier; a fresh direction still stops at the brief gate for the person. The scribe was already fast, and the reviewer, first mate and navigator stay strong. Hermes hand bots pick both up from a `setup-bot` rerun.
- **A job reads only what it needs.** `captain-phil-mode` gains a checklist for a job that starts from a card: the brief and the newest comment, a summary comment instead of a long thread, only the plan section and rules the brief names, each file once and only the part needed, and long output to a file. `run-voyage` keeps each brief to the leg's plan section, its rules and a short summary of any long thread.
- **`hermes captain-phil crew-report` measures it.** Per hand and day: sessions, tokens, tool calls, cards done, tokens per finished card, the start load (system prompt plus first message) and the median context per call. With `--sample` on a schedule, it also logs the fuel, the road's width and the running legs by weight, and the report shows them over the day. It reads only `hermes sessions export`, `hermes kanban list --json` and the fuel meter's file.
- **A stale fuel reading no longer stops the voyage.** A reading more than 30 minutes old but under 6 hours is the fallback: the fuel check decides on it, says `stale reading` on its line, and keeps a filed card to one heavy lane and two light. Past 6 hours it still decides, on one lane in all, heavy or light, so a meter that stopped reading slows the crew to one leg instead of stopping it.
- **The fuel meter says when it can't read, and finds the Usage tab.** It asks `claude auth status` first and stops at once where Claude Code isn't signed in, instead of waiting 45 seconds on a Usage tab that shows only the session's cost. Where the settings panel opens on another tab, it steps right until Usage is showing.
- **Hermes bots take fresh fuel readings themselves, and say when they can't.** The meter needs Claude Code's login, which only the crew's tmux session has, so readings stopped whenever nothing ran there. The plugin's new `fuel_read` tool takes a reading in that session on demand, and `hermes captain-phil fuel-watch` does it on a 15-minute no-agent cron job. When the reading is still more than an hour old, the watch prints one 🚧 line for the crew's feed, once per stale reading. `setup-bot first-mate` prints the cron job; install it once per host.
- **The fuel meter reads the usage screen during a promotion.** A promotion adds a suffix such as ` · 2x` to the window headings, so every read failed with no week block. Both headings read with or without one, and a heading the meter can't read is an error, never a missing five-hour window.
- **The lane check holds to one lane in all.** On a reading more than 6 hours old the road is one leg, heavy or light, and `lane-check.mjs` counts every live leg against it instead of letting one heavy and one light leg run together.
- **A board with a broken entry holds the leg.** An entry that isn't a card, such as `null`, prints `HOLD · the board can't be read` instead of crashing the lane check.
- **One leg draws in Paper at a time.** The Paper app is one shared desktop process. A leg that draws in it is filed with `[paper]` after its weight tag, the leg brief gains a Paper line, and `lane-check.mjs --paper` holds the leg while any running or in-review card holds Paper. A card tagged `[paper]` or saying `**Paper:** yes` holds it, and otherwise one saying `**Paper:** no` doesn't. Otherwise a card holds it when its brief's Hand line says designer or it's assigned to the designer. Failing both, it doesn't when the Hand line names the navigator, builder, reviewer or scribe. A card with neither a Hand line nor a Paper tag or mark holds it too, unless it's running and assigned to the navigator, builder or scribe, because review moves a card off its designer.
- **Two heavy test steps at a time per machine.** A full test suite run, a recorded check run or a map or screen shot sweep waits for one of two slots, taken with `captain-phil-mode`'s new `scripts/heavy-slot.mjs` and released after, pass or fail. A slot older than 3 hours is taken over. Hands still write code in parallel.

**`update` is enough.** No skill is added or removed.

## Repeating a node in Paper

- **`paper` says one thing about repeating a node.** Use `duplicate_nodes`. Clone inside `write_html`, which Paper marks deprecated, only where each copy needs a set place in the order. The reason it gives for writing a page in one call holds for a designer working alone.

**`update` is enough.** No skill is added or removed.

## Jobs that run alone

- **A job run alone no longer waits for a person.** `captain-phil-mode` gains one hard rule for every step, in any skill, that waits for a nod, a choice, a sign-off or a login. Where nobody can answer before the run ends and the brief doesn't fully answer the question, the job ends and says what it needs, and never guesses. A live chat still asks and waits. The Claude Code and Hermes pages say how to tell a run is unattended and how to end it.
- **The hand pages say why a card that needs review is never completed.** Completing it starts the cards waiting on it, and no reviewer reads the work. The line is in the builder's, designer's and scribe's Hermes pages.
- **A blank page for notes about a computer.** `run-voyage` ships `assets/computer-notes.template.md`, to copy once per computer and keep outside any product repo. The leg brief gains a Computer notes heading that points at the copy, and [INSTALL.md](INSTALL.md#notes-about-a-computer) says how to set one up.
- **A branch that is behind its base is left alone unless it needs the update.** `captain-phil-mode` gains a short checklist: update it only where it conflicts with its base, its work or checks need something only the base has, or the brief or the repo's rules ask for it.

**`update` is enough.** No skill is added or removed, and the new page sits inside `run-voyage`, so it arrives with that skill.
