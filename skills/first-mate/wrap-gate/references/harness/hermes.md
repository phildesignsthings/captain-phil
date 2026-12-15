---
house_style: true
---

# Wrap a gate in Hermes

Where Hermes keeps the two files `scripts/check-baseline.mjs` looks for, besides the host file. The skill itself stays harness-free; this file and `paths.json` beside it hold the Hermes specifics.

## The brain's pointer file

Hermes has no pointer file of its own, so the `hermes` entry in `references/harness/paths.json` is `null`. The script finds the brain from the working directory or `CAPTAIN_BRAIN`, as `references/captain-lookup.md` step 1 describes. Where the same macOS user also runs Claude Code, its pointer file is read too, because the script tries every harness's entry in `paths.json`.

## The legacy baseline file

Hermes never had a per-repo baseline file, so the entry is `null` here too. A repo that still keeps Claude Code's is read the same way in a Hermes session.

## Running the script

Run it with the terminal tool, from inside the project. `skill_view wrap-gate` names the skill's folder in its result, as `skill_dir`; the docs don't list the result's fields, and this is what Hermes v1.0.3 returns.
