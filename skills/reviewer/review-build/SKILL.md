---
name: review-build
description: >-
  Reviews one finished commit against the test plan written before it, through a fresh-context
  reviewer agent that reads the diff cold, and reports each finding tagged important, nit or
  pre-existing with its file and line. It changes no tracked file: in the repo it touches only the
  line `.context/` in `.git/info/exclude` and a temporary worktree under `.context/`, which it
  removes. Where the harness needs a permission rule to keep the build from editing the reviewer's
  files, and a part of it is missing, as on its first run, it sets the rule up.
when_to_use: >-
  Use when a build has a commit or a pull request ready for review, when a designer asks for a
  code review against the checks, or when a later round of fixes needs reviewing again. Trigger
  phrases "review this", "review the PR", "review the build", "check this commit against the
  plan", "round 2". Not for writing the checks, which `test-plan` does, or for running a build's
  flows, which `qa-run` does.
argument-hint: "[commit, branch or pull request]"
compatibility: >-
  Reads the test plan and the misses checklist from the tests folder inside the plans slot of
  captain.json (references/captain-lookup.md). With plans null or no captain.json, the review asks
  for the test plan's text, keeps no checklist and saves no report, and the permission rule is not
  offered. With plans absent, it asks once where the test plan is. Reads git.trunk, checks.test,
  checks.typecheck and checks.lint from the host file found through captain.json, falling back to
  .agents/host.json. With git.trunk absent the base is the pull request's base, or the remote's
  default branch; with it null the review asks for the base. A null or absent check is not run,
  and the report names it under Didn't test.
metadata:
  suite: captain-phil
  hand: reviewer
  host: [git.trunk, checks.test, checks.typecheck, checks.lint]
  captain: [plans, products]
---

# Review a build

This skill reviews one commit against the checks that were written before it. A fresh reviewer agent reads the diff cold, this session checks every finding it returns, and the designer gets a report they can act on. No tracked file changes. The only things the review touches in the repo are the line `.context/` in `.git/info/exclude`, added where it is missing, and a temporary worktree under `.context/`, which it removes, as `references/scratch-worktrees.md` says.

The short version: pin the commit, make a fresh worktree at it, read the rules from outside the change, hand the diff to the reviewer agent, check each finding, report it, and clean up.

## Hard rules

- **Review a commit, not a branch.** Record the SHA at the top of the report. Where a commit lands while you work, finish on the one you pinned and say so. A pass on an older commit does not count for a newer one.
- **The rules come from outside the change.** The test plan and the checklist come from the brain, and any spec or test used for acceptance comes from the base branch (`git show origin/<base>:<path>`). A change that edits a check judging it is an important finding by itself.
- **Read-only.** Never push, commit, merge, approve, or comment on the pull request. The designer posts what they choose to.
- **Never review in the main checkout.** Use a fresh worktree at the pinned commit, made and removed as `references/scratch-worktrees.md` says. Read through git objects only for a code read the designer chose, after they declined the exclude line. A code read never stands in for a browser run without them choosing it.
- **A refused exclude line ends the turn.** Print the line, ask the designer, and save no report and no verdict until they answer.
- **Ask before reading the designer's own harness settings.** They sit outside the repo and the brain. The harness file names them.
- **Never edit a saved report.** A later answer goes in the next message, not into the file.
- **Every finding has a severity and a place:** `important`, `nit` or `pre-existing`, with file and line, plus the command or the steps that show it. No place, no finding.
- **The level sets the rounds,** counted per branch (`captain-phil-mode` § Levels):
  - **Careful:** three rounds, then the designer. Where the same check fails a third time on one branch, stop and hand it to them. There is no fourth round.
  - **Normal:** one pass plus the fix. Round 2 checks only the fix: whether each important finding is gone, and whether the fix broke anything. Where one still fails, hand it to the designer. There is no third round.
  - **Silly:** no review until the designer says "harden it".
- **Never write "looks good".** A clean review says what it checked.

## Steps

### 1. Find the reviewer's files

Resolve the `plans` slot and the product through `references/captain-lookup.md`. The test plan and the checklist sit in `<plans>/tests/`, which step 2 keeps out of the build's reach. Reports go in `<plans>/reviews/`, outside it, because a report judges nothing. Take the test plan the designer names, or the one whose `build` matches the commit. Where none matches, ask once for its path, and offer `test-plan` where there is none.

### 2. Keep the build out of the reviewer's files

A review is worth something only where the build that made the change could not edit what judges it: the test plans and the checklist in `<plans>/tests/`, this skill's folder, and the reviewer's brief. How that holds depends on how the reviewer runs:

- **The build and the review run in one person's harness.** A permission rule in that person's own settings stops every build session from editing those files. Ask before reading the settings, set the rule up wherever a part of it is missing, and say so in the report where the designer declined the read. The steps are in `references/harness/claude-code.md`.
- **The reviewer runs as its own bot.** Its own lane and its locked skills give that independence: no build session runs as the reviewer, and nothing can write to the suite's skill folders. There is nothing to set up, and step 4's check of `<plans>/tests/` catches a build that edited the one folder they don't cover. What the lane and the lock cover, and what they don't, is in `references/harness/hermes.md`.

### 3. Pin the commit and the round

1. Resolve what the designer named to one SHA (`git rev-parse <ref>`), and to the branch it is on. For a pull request, read its head, its head branch and its base. For a bare commit, take the one branch `git branch -r --contains <sha>` lists, and ask the designer where it lists none or several.
2. Resolve the base: the pull request's base, then `git.trunk`, then the remote's default branch. Run `git fetch` first, and diff against `origin/<base>`, never a local branch that can lag.
3. Count the round per branch, from the reports in `<plans>/reviews/` for this test plan and this branch, as `references/review-report.md` § Rounds names them. A review of another branch against the same test plan does not count. Where there is nowhere to save reports, ask the designer which round this is. A round past the level's last one stops here.
4. End the turn where `.context/` is not ignored and the exclude line can't be added. Run the check in `references/scratch-worktrees.md` § Ignore the scratch folder locally. Where the append is refused, or the check still exits 1, print the exact `printf` line with the absolute path, ask the designer to run it in their own terminal, and stop. Read nothing through git objects, run no other step, and save no report and no verdict until they answer. Once they say it is done and the check exits 0, go on to step 5.
5. Where the designer declines the line, ask whether they want a code read through git objects (`git show <sha>:<path>`) with no browser run, or no review. Do a code read only where they choose it. Skip `qa-run` in § 6. Check every finding, and write `not measured: no browser run (<reason>)` under Didn't test, such as `(you declined the .context/ exclude line)`.
6. Otherwise make a fresh worktree at the SHA named `review-<short sha>`, in the product repo's `.context/worktrees/`, as `references/scratch-worktrees.md` says.

**After "harden it",** the first round reads the whole project, not one change. Read `SKIPPED.md` at the commit first, and check each of its lines. A new project may have no remote, so in step 3 skip the fetch and the base, and take the branch that is checked out. The base is the empty tree, `git hash-object -t tree /dev/null`, here and in step 4, where the changed files are `git diff --name-only <base> <sha>`. Give the reviewer in step 5 that hash and `SKIPPED.md`, and tell it to diff with `git diff <base> <sha>` and read messages with `git log <sha>`, because a tree takes no `...` or `..` range.

### 4. Read the rules from outside the change

1. Where the brain is a git repo, run `git -C <brain> status --short -- <plans>/tests`. A modified file there is a finding against the run, reported first. An untracked one means nobody has committed it yet: say so in one line, and offer to commit it in the brain, so the next round can check it.
2. Read the test plan and the checklist from the brain.
3. List the changed files (`git diff --name-only origin/<base>...<sha>`). Mark each one that judges the change: a test, a check's config, the spec, a baseline.
4. Keep the checklist items whose trigger matches the diff, and only those.
5. Where the diff changes anything that renders, load the `design-process` skill and its `design-checks` piece. Judge the rendered change against their rules yourself, and report each break as a finding of the same shape. The reviewer agent reviews the code alone.

### 5. Hand the diff to a fresh reviewer

Start one fresh sub-agent with the reviewer's brief, `assets/reviewer.md`, and give it the SHA, the worktree path, the base, the test plan's path and the triggered checklist items. It starts with none of this session's context, so it reads the change cold, and it edits nothing. Where each harness keeps the brief and how it starts the sub-agent is in `references/harness/claude-code.md` and `references/harness/hermes.md`.

Where the diff spans several areas, such as data, layout and tests, start one reviewer per area in parallel, each told which area is theirs.

### 6. Check every finding

The agent's return is a draft. For each finding:

1. Open the place it names, in the worktree, and run its repro.
2. Keep it as confirmed where the repro shows it. Move it to Only looked at as a hunch where you cannot make it show.
3. Drop it where the place does not exist.
4. Check the severity against `references/review-report.md` § Severity, and move it where it is wrong.

Where the test plan names a tier, run `qa-run` on the pinned SHA, and fold its flow results into the report. Where no browser run happens, for any reason, never skip it quietly: say `not measured: no browser run (<reason>)` under Didn't test, and end the report as `references/review-report.md` § The shape says for a review with no browser run.

### 7. Report and clean up

1. Write the report in the shape `references/review-report.md` gives, and show it to the designer.
2. Save it as `<plans>/reviews/<test plan name>--<branch>-r<round>.md`, with each `/` in the branch name written as `-`. Once saved, it stays as written.
3. Remove the worktree and any folder this run created for it, as `references/scratch-worktrees.md` § Remove it says, and delete any copy of the source a reviewer made inside the repo.
4. Where a miss turns up, follow `references/review-report.md` § Misses become rules.

## When you need

| You need | Read |
|---|---|
| Where the brain is, the `plans` slot's states, the product's entry and its host file | `references/captain-lookup.md` |
| Where the worktree goes, keeping `.context/` out of git, and removing it after | `references/scratch-worktrees.md` |
| The report's shape, the severity tags, rounds, and when a miss becomes a checklist item | `references/review-report.md` |
| The reviewer's brief | `assets/reviewer.md` |
| How each harness keeps the build out of the reviewer's files and starts the reviewer | `references/harness/claude-code.md` and `references/harness/hermes.md` |
| The misses checklist's starting file | `assets/checklist.template.md` |
| Running the test plan's flows on the build | the `qa-run` skill |
