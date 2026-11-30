---
house_style: true
read_when:
  - "A skill is about to make a worktree of the product repo"
  - "A skill is cleaning up a worktree it made"
  - "A skill is about to write into the product repo's `.context/` folder"
---

# Scratch worktrees

A skill that runs a build away from the main checkout makes a detached worktree in the product repo's own scratch folder, and removes it after. `qa-run` and `review-build` both follow this file, so a run of either leaves nothing behind in the repo or outside it.

## Ignore the scratch folder locally

The scratch folder is `.context/` at the product repo's root. It is ignored through the repo's exclude file, never through `.gitignore`, so ignoring it changes no tracked file and nothing about it reaches a commit.

1. Run `git check-ignore -q .context/worktrees` from the product repo's root. Exit 0 means the folder is ignored already: go on.
2. Exit 1 means it is not. Print the exclude file's path with `git rev-parse --git-path info/exclude`, and append the line `.context/` to that file. Every worktree of the repo reads this one file, so the line covers them all.
3. Never add `.context/` to `.gitignore`, and never commit anything under it.

## Make the worktree

1. Note which of `<repo root>/.context/` and `<repo root>/.context/worktrees/` exist before you make anything (`ls -d <path>`). The clean-up removes only the folders this run created.
2. Run `git worktree add --detach <repo root>/.context/worktrees/<name> <sha>`, with the absolute path and the `<name>` the calling skill gives, such as `review-<short sha>`.
3. Never make the worktree in the shell's temp folder, or anywhere else outside the product repo. One there outlives a run that stops early, where nobody looks for it.

## Remove it

Every time, pass or fail:

1. Copy anything you want to keep out of the worktree first. `git worktree remove` deletes ignored files with it, screenshots included.
2. Run `git worktree remove <path>` for each worktree the run made.
3. Where step 1 of Make the worktree found `.context/worktrees/` missing, run `rmdir <repo root>/.context/worktrees`. Where it found `.context/` missing too, run `rmdir <repo root>/.context` after that. `rmdir` removes only an empty folder, so one still holding another run's worktree or any evidence stays, and its error is the right result.
4. Run `git worktree list`, and check it lists none of this run's paths.

Run each command on its own. Some permission setups refuse a chained command.
