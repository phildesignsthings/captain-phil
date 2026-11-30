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

Do this before making any worktree, and make none until the check in step 1 or step 3 exits 0.

1. Run `git check-ignore -q .context/` from the product repo's root. Exit 0 means the folder is ignored already: go on to Make the worktree.
2. Exit 1 means it is not. Print the exclude file's absolute path with `git rev-parse --path-format=absolute --git-path info/exclude`, and append the line `.context/` to that file. Every worktree of the repo reads this one file, so the line covers them all.
3. Run `git check-ignore -q .context/` again. Exit 0 means the line is in place: go on.
4. Where the append was refused, as Claude Code refuses a write under `.git/` as a sensitive file, or the check still exits 1, end the turn here. Print the command with the absolute path from step 2, such as `printf '.context/\n' >> /abs/repo/.git/info/exclude`, ask the designer to run it in their own terminal, outside Claude Code, and wait for their answer. Until they answer, run nothing else, read nothing through git objects, and save no report and no verdict. Run step 3 again once they say it is done.
5. Where the designer declines, make no worktree, so no browser run happens. `qa-run` stops and says why. `review-build` asks whether to do a code read through git objects instead, and does one only where the designer chooses it.
6. Write what happened on the report's Measured line when the report is first written, not only in the chat: `.context/ exclude: append refused, the designer added the line`, or `declined, no worktree made`.
7. Never make a worktree in a `.context/` that is not ignored. The main checkout would show `?? .context/`, and `git add -A` would stage the worktree as an embedded repo.
8. Never add `.context/` to `.gitignore`, and never commit anything under it.

## Make the worktree

1. Note which of `<repo root>/.context/` and `<repo root>/.context/worktrees/` exist before you make anything (`ls -d <path>`). The clean-up removes only the folders this run created.
2. Run `git worktree add --detach <repo root>/.context/worktrees/<name> <sha>`, with the absolute path and the `<name>` the calling skill gives, such as `review-<short sha>`.
3. Never make the worktree in the shell's temp folder, or anywhere else outside the product repo. One there outlives a run that stops early, where nobody looks for it.

## Remove it

Every time, pass or fail:

1. Copy anything you want to keep out of the worktree first. `git worktree remove` deletes ignored files with it, screenshots included.
2. Run `git worktree remove <path>` for each worktree the run made.
3. Where it exits 128 because the worktree "contains modified or untracked files", list them with `git -C <path> status --short`. Where every file listed is one this run made or changed inside the worktree, such as a test-results file, copy out what you want to keep and run `git worktree remove --force <path>`. Where any file is not, leave the worktree in place, and name its path and those files in the report and to the designer.
4. Where step 1 of Make the worktree found `.context/worktrees/` missing, run `rmdir <repo root>/.context/worktrees`. Where it found `.context/` missing too, run `rmdir <repo root>/.context` after that. `rmdir` removes only an empty folder, so one still holding another run's worktree or any evidence stays, and its "Directory not empty" error is the right result. Where the `rmdir` is refused instead, as Claude Code refuses a path outside the session's working directories, end the turn here. Print each `rmdir` with its absolute path, ask the designer to run them in their own terminal, outside Claude Code, and wait for their answer.
5. Run `git worktree list`, and check it lists none of this run's paths.

Run each command on its own. Some permission setups refuse a chained command.
