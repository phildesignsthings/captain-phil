# [<heavy or light>] <[paper] where the leg draws in Paper, else nothing> Leg <n> of <total>: <title>

**Hand:** <the hand that takes it: navigator, designer, builder, reviewer or scribe>
**Weight:** <heavy (drawing in Paper, a build that runs the dev server, a long review) or light (a line of docs, a quick check, a small fix)>
**Paper:** <yes or no>
**Review:** <the hand that reviews the work and the test plan it reviews against, or "none" and why>

## Goal

<One or two sentences on what is true when this leg is done. Then what it starts from: the earlier legs' results it needs (a commit, a board, a verdict), copied here, because nothing else carries them to a fresh context.>

## Files

<The files and folders this leg may change, one per line. Anything not listed is out of bounds.>

## Pass lines

<Numbered checks, each one a person or a script can run and answer yes or no. The leg is done when every line passes.>

<Where the repo keeps scope or workflow docs (a `scope/` folder, or files that write down the product's steps and stories), the last line is always this one, with the repo's own folder in place of `scope/`: "Scope: the PR's Scope line names the IDs changed, or none (cosmetic), and any behavior change has its matching scope/ edit in the same PR." A repo with no such docs leaves it out.>

## Don't touch

<What this leg leaves alone: files another leg holds, the trunk, anything shared, anything that sends or merges.>

## Budget

<The most this leg may spend before it stops and reports: turns, minutes, or both. The same failure twice inside the budget also stops it.>

## Computer notes

<The path to the filled copy of `computer-notes.template.md` for the computer this leg runs on, to read before starting, or "none".>

## Harness

<Where the leg runs: the harness, and the model tier from the hand's driver. A leg handed on to another harness names that one too, and its report says which ran it.>
