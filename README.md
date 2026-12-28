---
house_style: true
---

# captain-phil

![Captain Phil raising a tankard by a beach fire in Nassau, his crew around him and the ship at anchor under a full moon](.github/captain-phil-nassau.jpg)

captain-phil is a set of agent skills for product designers who build with coding agents. It works in any product repo, reads your taste and plans from a brain you keep beside it, and lets you run a coding agent the way you'd run a design review. You stay on the product experience, while the agents turn each call into a solid prototype or production-ready code. The full manual is [the articles](skills/all-hands/articles/references/articles.md).

## How it works

- **Gates you approve.** Work longer than one session splits into gates. The agent stops at each one for your review, and the next gate starts in a fresh chat from the record the last one left.
- **Decisions you answer in a line.** Every question comes to you as a link and numbered steps to the exact screen it's about, so you decide from what you see, not from the code.
- **Reports on one screen.** Finished work comes back as a one-screen report: a verdict, what changed, what to review, and the next action.
- **Done means seen.** Before the agent calls a screen done, it opens that screen in a browser and checks it looks right, so nothing reaches you that it hasn't looked at.

### Your brain

Your brain is your own folder of taste, plans and notes, kept apart from the product repos the skills work in.

Each product repo gets a host file in your brain. It tells the skills how that repo runs: how to start it, which URL to open, and how to run its checks. [The host file spec](host/README.md) lists every question it answers.

`captain.json` sits at your brain's root and points the skills at your taste, plans and host files. [The brain index spec](captain/README.md) lists every setting.

### The map

Solid arrows are a session's path through the moments. Dotted arrows are questions coming back to you, and the brain every skill reads.

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 260}}}%%
flowchart TD
  you([You]) --> mode[<b>Switching on</b><br/>captain-phil-mode]
  brain[(<b>Your brain</b><br/>captain.json<br/>taste<br/>host files<br/>plans)] -. read by every skill .-> mode
  mode --> open[<b>Opening</b><br/>confirm-scope<br/>gate]
  open --> plan[<b>Planning</b><br/>plan-it<br/>run-spike]
  plan --> build[<b>Building</b><br/>new-screen<br/>add-primitive]
  build <--> design[<b>Designing</b><br/>design-process<br/>paper]
  build --> finish[<b>Finishing</b><br/>verify-ui<br/>wrap-gate]
  finish --> review[<b>Reviewing</b><br/>test-plan<br/>review-build<br/>qa-run]
  review --> commit[<b>Committing</b><br/>tidy-comments<br/>open-pr]
  commit --> report[<b>work-report</b>]
  report --> you
  design <-. "see it, steer it" .-> look([You])
  open -. questions .-> ask[<b>Asking</b><br/>decision-request<br/>show-me]
  ask -.-> you
```

### The crew

Every skill belongs to one hand on deck who'd run it. One agent can run the whole crew, loading each hand's driver, `<hand>-mode`, as the work reaches it. If you split the work across several agents, give each one a hand: its driver, its skills, the all-hands ones and what its driver borrows. Each skill's hand is in its `metadata.hand`.

| Hand | Runs |
|:---|:---|
| first mate | Starting a product, opening and closing gates, cutting gates into legs and sending them out |
| navigator | Plans, spikes, scope drift and workflow reviews |
| designer | Taste, screen boards, themes, creative directions |
| builder | Screens, components, comments and pull requests |
| reviewer | Test plans, reviews, QA runs and design checks |
| scribe | Docs, design records and retiring old notes |
| all-hands | What every hand needs: the index, questions, reports, plain writing, drawing in Paper and proving a screen rendered |

## Install

Tell your agent: install captain-phil from https://github.com/phildesignsthings/captain-phil/blob/main/INSTALL.md.

To type it yourself, run this from anywhere. It installs the skills only, globally by default, and [INSTALL.md](INSTALL.md) has the host file and `captain.json` steps.

```bash
npx skills add phildesignsthings/captain-phil -g --skill '*' --agent universal --agent claude-code -y
```

## What's in it

Each row is a moment in a session and the skill that runs then. For more detail, read [the articles](skills/all-hands/articles/references/articles.md). Too lazy? Prompt `/articles` in any repo with the suite and ask what you like.

| Moment | Skill | What it does |
|:---|:---|:---|
| Switching on | `captain-phil-mode` | Indexes the suite: the shared rules, the map from each moment to its hand, and the checklists that call the right skill |
| | `first-mate-mode` | The first mate's role card: what it owns, what it gets and hands on, what it borrows, and where it stops |
| | `navigator-mode` | The navigator's role card: what it owns, what it gets and hands on, what it borrows, and where it stops |
| | `designer-mode` | The designer's role card: what it owns, what it gets and hands on, what it borrows, and where it stops |
| | `builder-mode` | The builder's role card: what it owns, what it gets and hands on, what it borrows, the harness it may drive, and where it stops |
| | `reviewer-mode` | The reviewer's role card: what it owns, what it gets and hands on, what it borrows, and where it stops |
| | `scribe-mode` | The scribe's role card: what it owns, what it gets and hands on, and where it stops |
| | `taste-grill` | Asks where your taste differs from the default, one question at a time, and writes your overrides |
| | `articles` | Answers what the suite is, what a skill does, and where to start |
| | `crewman` | Talks to you as Rodger, a pirate of the crew in 1716. Code and commands stay plain |
| Opening | `confirm-scope` | Reads a request back in a fixed template and waits for your go |
| | `gate` | Opens the next gate in a fresh chat from the record the last gate left |
| Asking | `show-me` | Builds what you judge as something you can see: options before you choose, and review boards in Paper for finished work and plans |
| | `decision-request` | Asks for a decision as a link and numbered steps to the exact screen it's about |
| | `unslop` | Cuts the patterns that make writing read as machine-written |
| Correcting | `grill-me` | Interviews you about a plan until every branch is settled |
| Finishing | `wrap-gate` | Closes a gate: runs the checks, opens each changed screen to check it, and stops for review |
| | `verify-ui` | Opens a changed screen in a browser and checks it looks right |
| | `clean-done` | Stops what the session started and writes down anything that exists only in the chat |
| | `work-report` | Writes the one-screen report: a verdict, what changed, what to review, and the next action |
| Committing | `tidy-comments` | Rewrites the comments a change touched and deletes the ones that restate the code |
| | `open-pr` | Opens or updates a pull request with its checks run and a verification table |
| Planning | `plan-it` | Turns an idea into a written plan split into gates, one decision at a time |
| Running the crew | `cut-gates` | Cuts a scoped gate into legs, each one small enough for one hand to finish in a fresh context |
| | `run-voyage` | Re-decides at every wake which legs run: triage, a fuel read, as many lanes as the road allows by weight, and a reason on each held leg |
| Reviewing | `test-plan` | Writes the pass lines before a build starts, in your brain where the build cannot edit them |
| | `review-build` | Reviews one commit against its test plan through a fresh reviewer agent |
| | `qa-run` | Runs a test plan against a live build and reports pass or fail with evidence |
| | `design-checks` | Holds the default taste's checks, run before anybody sees a design |
| | `sdlc-review` | Takes a finished job on its own card, runs the right review, and closes the card or sends it back |
| Starting a product | `start-project` | Sets up a new product: a branch, the connectors, project notes, the product record and the first surface |
| | `new-surface` | Scaffolds a prototype or flow once you agree the design intent |
| | `receive-prototype` | Moves a prototype into a real application, with real data and the demo code stripped |
| Building | `new-screen` | Builds a screen in all four data states after you approve its layout |
| | `house-style` | Writes down the repo's code patterns before the first edit, and holds new code to them |
| | `add-primitive` | Installs a missing component and adds it to the repo's catalogue |
| | `ingest-theme` | Turns a theme export or brand colours into the repo's theme |
| Designing | `paper` | Designs boards in Paper Desktop from the components the code ships |
| | `get-creative` | Rolls dice for constraints and shows you odd directions before anything is built |
| | `audit-design` | Scores a page of boards against the product record's six criteria |
| | `record-design` | Writes a surface's design record from the screens it shipped |
| | `design-process` | Indexes the default taste, and loads the pieces a design moment needs with your overrides |
| | `design-start` | Holds the taste for starting a design: the user's moment, real data and every state |
| | `design-data` | Holds the taste for data and density: counts that add up and stats that change the next step |
| | `design-delight` | Holds the taste for delight: a few hero moments, and none where the stakes are high |
| | `design-systems` | Holds the taste for systems: no one-off variants, and one meaning per shape and colour |
| | `design-copy` | Holds the taste for UI copy: plain, specific and short |
| | `design-practice` | Holds the taste for working with people: the three-option loop and critique |
| | `motion` | Holds the taste for motion: timing and easing tokens, with no overrides |
| Investigating | `run-spike` | Answers a gate's open questions by measuring before anything is built |
| | `drift-check` | Lists where a built feature has grown past the agreed scope |
| | `workflow-reflection` | Reads someone's session transcripts and writes up their method and gaps |
| Writing | `write-doc` | Writes a doc or a skill in the right place, to house style |
| | `freeze-memory` | Retires a project note that an outside document has replaced |

## Versioning

`main` is the released suite. [Updating in INSTALL.md](INSTALL.md#updating) has the update commands and the migration a release needs. Your repo's git log of `.agents/skills/` is its version history, and `git revert` is its rollback.

## Release notes

[CHANGELOG.md](CHANGELOG.md) has every release's notes.

## Contributing

The repo is public and read-only: issues, discussions and the wiki are off, and only collaborators open pull requests. Changing a skill needs written permission from the owner. See [LICENSE](LICENSE). Collaborators run `npm run guard` before every commit. CI runs it again on every push and pull request, and a red run does not block a merge, so somebody has to read it. Each check is described above its function in `scripts/skills-guard.mjs`, [AGENTS.md](AGENTS.md) holds the rules for editing the repo, and [CONTRIBUTING.md](CONTRIBUTING.md) says how to change a hand.

## License

All rights reserved. See [LICENSE](LICENSE).
