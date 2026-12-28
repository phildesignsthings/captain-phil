---
house_style: true
read_when:
  - "Somebody asks what the captain-phil skills are, what one of them does, or where to start"
  - "Somebody asks how gates work, or what the host file is for"
---

# The articles

captain-phil is a set of agent skills for product designers who build with coding agents. It plans long work in gates you review, puts every question to you in one shape, reports finished work in one shape, and never calls a screen done until it has looked at it. This file is the suite's manual, and it installs with the `articles` skill.

## Where to start

1. Install the skills, the host file and `captain.json` by [INSTALL.md](https://github.com/phildesignsthings/captain-phil/blob/main/INSTALL.md).
2. Invoke `captain-phil-mode` at the start of a session. Its checklists call the right skill at each moment, and its map loads each hand's driver when the work reaches that hand.
3. Without the mode, invoke `confirm-scope` with your request, or name a skill, such as `open-pr` or `verify-ui`.

## Skills

Each heading is the moment a skill runs. Opening, Asking, Correcting, Finishing and Committing are the checklists `captain-phil-mode` turns on, in the order a session reaches them.

### Switching on

| Skill | What it does |
|:---|:---|
| `captain-phil-mode` | Indexes the suite: the shared rules, the map from each moment to its hand, and the checklists that call the right skill |
| `first-mate-mode` | The first mate's role card: what it owns, what it gets and hands on, what it borrows, and where it stops |
| `navigator-mode` | The navigator's role card: what it owns, what it gets and hands on, what it borrows, and where it stops |
| `designer-mode` | The designer's role card: what it owns, what it gets and hands on, what it borrows, and where it stops |
| `builder-mode` | The builder's role card: what it owns, what it gets and hands on, what it borrows, the harness it may drive, and where it stops |
| `reviewer-mode` | The reviewer's role card: what it owns, what it gets and hands on, what it borrows, and where it stops |
| `scribe-mode` | The scribe's role card: what it owns, what it gets and hands on, and where it stops |
| `taste-grill` | Asks where your taste differs from the default, one question at a time, and writes your overrides |
| `articles` | Answers what the suite is, what a skill does, and where to start |
| `crewman` | Talks to you as Rodger, a pirate of the crew in 1716. Code and commands stay plain |

### Opening

| Skill | What it does |
|:---|:---|
| `confirm-scope` | Reads a request back in a fixed template and waits for your go |
| `gate` | Opens the next gate in a fresh chat from the record the last gate left |

### Asking

| Skill | What it does |
|:---|:---|
| `show-me` | Builds what you judge as something you can see: options before you choose, and review boards in Paper for finished work and plans |
| `decision-request` | Asks for a decision as a link and numbered steps to reach the thing |
| `unslop` | Cuts the patterns that make writing read as machine-written |

### Correcting

| Skill | What it does |
|:---|:---|
| `grill-me` | Interviews you about a plan until every branch is settled |

### Finishing

| Skill | What it does |
|:---|:---|
| `wrap-gate` | Closes a gate: runs the checks, opens each changed screen to check it, and stops for review |
| `verify-ui` | Opens a changed screen in a browser and checks it looks right |
| `clean-done` | Stops what the session started and writes down anything that exists only in the chat |
| `work-report` | Writes the one-screen report: a verdict, what changed, what to review, and the next action |

### Committing

| Skill | What it does |
|:---|:---|
| `tidy-comments` | Rewrites the comments a change touched and deletes the ones that restate the code |
| `open-pr` | Opens or updates a pull request with its checks run and a verification table |

### Planning

| Skill | What it does |
|:---|:---|
| `plan-it` | Turns an idea into a written plan split into gates, one decision at a time |

### Running the crew

| Skill | What it does |
|:---|:---|
| `cut-gates` | Cuts a scoped gate into legs, each one small enough for one hand to finish in a fresh context |
| `run-voyage` | Re-decides at every wake which legs run: triage, a fuel read, as many lanes as the road allows by weight, and a reason on each held leg |

### Reviewing

| Skill | What it does |
|:---|:---|
| `test-plan` | Writes the pass lines before a build starts, in your brain where the build cannot edit them |
| `review-build` | Reviews one commit against its test plan through a fresh reviewer agent |
| `qa-run` | Runs a test plan against a live build and reports pass or fail with evidence |
| `design-checks` | Holds the default taste's checks, run before anybody sees a design |
| `sdlc-review` | Takes a finished job on its own card, runs the right review, and closes the card or sends it back |

### Starting a product

| Skill | What it does |
|:---|:---|
| `start-project` | Sets up a new product: a branch, the connectors, project notes, the product record and the first surface |
| `new-surface` | Scaffolds a prototype or flow once you agree the design intent |
| `receive-prototype` | Moves a prototype into a real application, with real data and the demo code stripped |

### Building

| Skill | What it does |
|:---|:---|
| `new-screen` | Builds a screen in all four data states after you approve its layout |
| `house-style` | Writes down the repo's code patterns before the first edit, and holds new code to them |
| `add-primitive` | Installs a missing component and adds it to the repo's catalogue |
| `ingest-theme` | Turns a theme export or brand colours into the repo's theme |

### Designing

| Skill | What it does |
|:---|:---|
| `paper` | Designs boards in Paper Desktop from the components the code ships |
| `get-creative` | Rolls dice for constraints and shows you odd directions before anything is built |
| `audit-design` | Scores a page of boards against the product record's six criteria |
| `record-design` | Writes a surface's design record from the screens it shipped |
| `design-process` | Indexes the default taste, and loads the pieces a design moment needs with your overrides |
| `design-start` | Holds the taste for starting a design: the user's moment, real data and every state |
| `design-data` | Holds the taste for data and density: counts that add up and stats that change the next step |
| `design-delight` | Holds the taste for delight: a few hero moments, and none where the stakes are high |
| `design-systems` | Holds the taste for systems: no one-off variants, and one meaning per shape and colour |
| `design-copy` | Holds the taste for UI copy: plain, specific and short |
| `design-practice` | Holds the taste for working with people: the three-option loop and critique |
| `motion` | Holds the taste for motion: timing and easing tokens, with no overrides |

### Investigating

| Skill | What it does |
|:---|:---|
| `run-spike` | Answers a gate's open questions by measuring before anything is built |
| `drift-check` | Lists where a built feature has grown past the agreed scope |
| `workflow-reflection` | Reads someone's session transcripts and writes up their method and gaps |

### Writing

| Skill | What it does |
|:---|:---|
| `write-doc` | Writes a doc or a skill in the right place, to house style |
| `freeze-memory` | Retires a project note that an outside document has replaced |

## Gates

A gate is one reviewable piece of work, sized to fit one session. The suite plans anything longer as gates, and you review each one before the next starts.

- **Write a gate** as a `## Gate <id>` heading in the plan, so the gate skills can find it.
- **Close a gate** with `wrap-gate`. It writes the gate's record to `gate-state.md` in the project's gitignored scratch folder.
- **Open the next gate** with `gate` in a fresh chat. It reads the record and refuses when the last gate is still open.

## The host file

The host file answers the questions only a repo can answer, such as the command that starts the app or the branch a pull request goes to. It lives in your brain, and a skill finds it through `captain.json`. Each slot is in one of three states.

- **A value** is the repo's answer. The skill uses it.
- **A `null`** says the repo has none of that thing. The skill skips the step and says so in one line.
- **An absent slot, or no host file,** means nobody answered. The skill runs its fallback and offers once to record the answer in the brain.

A repo's own `.agents/host.json` still works, with a warning, until a future release drops it. [Add a product repo in INSTALL.md](https://github.com/phildesignsthings/captain-phil/blob/main/INSTALL.md#add-a-product-repo) fetches a host file. [The host file spec](https://github.com/phildesignsthings/captain-phil/blob/main/host/README.md) gives every slot.

## Hands

Each skill belongs to one hand, the member of the crew who runs it, tagged as `metadata.hand`. The suite's source files each skill under its hand's folder, and an install drops that folder, so in your repo the tag is the only place the hand shows. Every hand loads the all-hands skills.

Each hand has a driver, `<hand>-mode`: a role card in seven parts, always in this order. Mine is the skills it owns and when each runs. Gets is the work that reaches it, and Hands on is what it passes on. Borrows is the other hands' skills it may load, listed in `metadata.borrows`, with any harness it may drive. Not mine is each outside moment and the hand that takes it. Stops is its hard stops, and Model is its tier, strong or fast. `captain-phil-mode` is the index: it maps each moment to its hand, and in a solo session it loads a hand's driver when the work reaches that hand.

- **all-hands**: captain-phil-mode, articles, crewman, unslop, confirm-scope, grill-me, show-me, decision-request, clean-done, work-report, verify-ui, paper
- **first-mate**: first-mate-mode, start-project, gate, wrap-gate, cut-gates, run-voyage
- **navigator**: navigator-mode, run-spike, drift-check, workflow-reflection, plan-it
- **designer**: designer-mode, get-creative, ingest-theme, new-surface, taste-grill, design-process, design-start, design-data, design-delight, design-systems, design-copy, design-practice, motion
- **builder**: builder-mode, new-screen, add-primitive, receive-prototype, tidy-comments, open-pr, house-style
- **reviewer**: reviewer-mode, audit-design, test-plan, review-build, qa-run, design-checks, sdlc-review
- **scribe**: scribe-mode, write-doc, record-design, freeze-memory

## Keeping the suite current

Never edit an installed skill. The next update overwrites it without warning. Changing a skill needs written permission from the owner. See [LICENSE](https://github.com/phildesignsthings/captain-phil/blob/main/LICENSE). [Updating in INSTALL.md](https://github.com/phildesignsthings/captain-phil/blob/main/INSTALL.md#updating) has the commands.
