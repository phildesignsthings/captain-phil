---
house_style: true
---

# Wrap a gate in Claude Code

Where Claude Code keeps the two files `scripts/check-baseline.mjs` looks for, besides the host file. The skill itself stays harness-free; this file and `paths.json` beside it hold the Claude Code specifics.

## The brain's pointer file

`~/.claude/captain.json` holds `{"brain": "<path>"}`. The script reads it after the working directory and `CAPTAIN_BRAIN`, as `references/captain-lookup.md` step 1 describes.

## The legacy baseline file

`<project>/.claude/checks-baseline.json` is the per-repo baseline file from before the host file existed. The script looks for it in each folder it walks up through, where a `.agents/host.json` in the same folder that answers `checks` wins over it, and `--record` writes back into it when it's the file read. Moving its checks into the host file retires it.

## `paths.json`

The script reads these two paths from the `claude-code` entry in `references/harness/paths.json`, so the script itself names no harness. Change a path there, and this file with it.
