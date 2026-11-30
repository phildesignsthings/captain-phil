---
name: new-screen
description: >-
  Build a screen inside an existing surface — read only the lessons that apply, propose the
  layout archetype, the density and the one hero moment, wait for the designer's nod, then build
  all four data states, check the file shape, run the design checks on every state, and stop every
  server it started.
when_to_use: >-
  Use when a screen goes into an existing surface, when a screen is being redesigned, or when a
  screen is coming out as a stack of same-sized cards. Trigger phrases "add a screen", "build
  this screen", "redesign this page", "this looks generic", "what layout does this want".
compatibility: >-
  Reads docs.gotchas, surfaces.root, surfaces.doc, surfaces.compositionDoc, surfaces.limits,
  surfaces.seam, components.dir, dev.platform, checks.typecheck and checks.lint from the host file
  found through captain.json (references/captain-lookup.md), falling back to .agents/host.json.
  Without surfaces.compositionDoc, the archetype menu and the data-state rules in
  references/composition.md apply. With docs.gotchas null, step 1 is skipped in one line. With
  surfaces.limits null, file shape is judged by reading.
metadata:
  suite: captain-phil
  hand: builder
  host: [docs.gotchas, surfaces.root, surfaces.doc, surfaces.compositionDoc, surfaces.limits, surfaces.seam, components.dir, dev.platform, checks.typecheck, checks.lint]
  captain: [products]
---

# Build a screen

The short version: read the lessons that match, propose archetype plus density plus hero moment, wait for the nod, build the four data states in branch order, check the file shape, run the design checks on every state, then stop every server you started.

`references/composition.md` holds the archetype menu, the hierarchy rules, the four data states and the file-shape rules. The file named by `surfaces.compositionDoc` overrides it wherever the repo states its own. This skill is the order they get applied in, and **the pause in the middle is the point of it**.

## 1. Read only the lessons that match

1. Scan the rule lines in the index at `docs.gotchas`, and read the topic file or files whose rules match what this screen touches rather than all of them. Where the slot is `null`, the repo keeps no lessons file: say so in one line and carry on.
2. Read `surfaces.doc` for which layer each file lands in, and respect the import direction it states. Where the slot is absent, follow the layout the sibling screens already use rather than inventing a second convention.
3. Where `dev.platform` is `native`, read the repo's own narrow-width rules first. A layout that holds in a browser window is not evidence about a phone.

## 2. Propose the intent, then wait

Load the `design-process` skill first, and the pieces its recipe names for starting a screen. Load `design-checks` with them, so its checks shape the build rather than only judging it at the end. Then put three values in front of the designer and stop.

> **Archetype:** split-pane (member list + profile detail) · **Density:** dense, console-like ·
> **Hero:** the profile header band with display-type name · **Reference:** a well-known issue view

1. Name one archetype from the menu in `references/composition.md` § Choose the skeleton first. Two screens in one surface can take different archetypes, and that is usually a feature. Where `dev.platform` is `native`, also name where the screen lives. The choices are a tab stack, a sheet or a pushed screen, from § On a phone, the navigation is part of the skeleton.
2. Name the density once, for the whole screen. The unchosen middle — medium padding on everything — is where the generic look lives.
3. Name the single element that carries the screen, and keep everything else quiet.
4. Wait for the nod. The proposal is cheap to write and cheap to veto, which is what makes the compositional decision happen at all. It asks that one question and nothing else.
5. After the nod, where the designer has not named a review budget, ask for it as its own question, with a default they can take by saying "go": "Review budget: up to three review rounds, the most `review-build` runs on one branch. Say go, or name another." Never fold it into the proposal.

**A dashboard, or a grid of identical cards, needs an argument.** Both are the last layout to reach for rather than the first. Hierarchy comes from the heading ramp and whitespace, so a section is a heading with breathing room rather than a boxed card.

## 3. Build the four data states

Every screen that reads data has four states, and three of them get designed badly unless they get designed on purpose.

1. Branch on the data hook's named fields in this order: pending, error, empty, content.
2. Keep the states in their own file beside the page. Inline, they are the first thing that rots when the content layout changes.
3. Build the skeleton to reproduce the layout's own rhythm — the row heights, the divider cadence, the mass of a full-bleed band. A grey block answers none of the question a skeleton exists for.
4. Write empty as one quiet line, until the screen earns more. Write an error as what failed, whether anything was lost or changed, and the one next step, such as a retry. Keep it to one line only when all three fit.
5. Leave forcing a state to the demo harness at `surfaces.seam`. A screen describes its states and never drives them. Where the slot is `null`, data is fetched at the call site: keep the four branches anyway, and say that forcing a state means editing the fixture.

## 4. Stay on the repo's own vocabulary

- Compose primitives from `components.dir` inside your own skeleton, rather than copying the page scaffolding out of a component library's example. Copying the example's *page* is how the card stack sneaks in.
- Reach for the repo's named type ramp instead of a utility framework's numeric sizes, where it has one. A named ramp can step itself at a narrow width; a numeric ladder does not, and mixing them makes a screen two overlapping scales.
- Add a missing token by whatever move the repo's theme rules state, and both halves of it. A token registered in one place and absent from the other resolves to a neutral with nothing to warn you.
- Run `add-primitive` for a missing component rather than hand-rolling one.
- Leave the look to the theme. Composition is arrangement rather than decoration.

## 5. Check the shape before handing back

1. Run `checks.typecheck` and `checks.lint`, and compare each against its recorded baseline.
2. Run `surfaces.limits`. The component-body limit is the one doing the work, because a file well under the file limit can still be one component doing everything. Where the slot is `null`, judge by reading: one component carrying most of its file is the signal.
3. Split along the layer the file sits in, and cut at a seam that has a name. Two or three props means you found one; eleven means you cut through the middle of something.
4. Verify the screen with the `verify-ui` skill, including the loading, empty and error states. Record the process id and port of every server it or you start. Where its screenshots go into `.context/` and the folder is not ignored, ignore it as `verify-ui` says, through the exclude file and never through `.gitignore`, so the build commits nothing the brief did not ask for.

## 6. Run the design checks before presenting

`design-checks` loaded with the intent in step 2. Before the screen goes back to the designer, run its pass as well.

1. Take a screenshot of every state, at every width the screen supports, during the `verify-ui` run. Save them in the project root's `.context/`, ignored as `verify-ui` § 2. Look, step 2 says, and write nothing there until its check exits 0. On the web, this pass is the named layout concern `verify-ui` spends a screenshot on, so it keeps the text snapshot for everything else.
2. Run `design-checks` § Before showing anyone anything against those screenshots, the unslop design check included.
3. Fix what fails, then take the screenshots again. A check that can't pass goes in the report by name, with the reason.

## Before handing back

1. Stop every server this run started, by the process id you recorded, never by name or by port. Don't leave one running just so a link keeps working: a headless session waits on its background tasks and never exits. To show the screen, give the command that starts it instead.
2. Check each port is free: `lsof -nP -iTCP:<port> -sTCP:LISTEN` prints nothing.
3. Report the archetype built, the four states, the design checks that failed and what changed, anything the designer nodded at that the code did differently, and the servers stopped with their ports free. Keep the surface's readme honest as screens land.
