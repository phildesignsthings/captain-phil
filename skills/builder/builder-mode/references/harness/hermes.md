---
house_style: true
---

# The builder in Hermes

How the builder bot ends a card in Hermes. The card itself stays harness-free.

## Ending a card

A card whose work needs review ends with `kanban_request_review`, never `kanban_complete`:

```text
kanban_request_review(
    summary="<what changed; repo path, branch and commit SHA; the test plan's path; what was verified on screen and what wasn't>",
    reviewer="reviewer",
)
```

The card moves to the `review` column and goes to the reviewer bot on the same card; nobody files a review card. [user-guide/features/kanban, the `kanban_request_review` tool and "kanban.review_dispatch"]

A card needs review when its brief names a reviewer, or, where the brief says nothing, when the work changed a repo. A card whose brief says "no review" ends with `kanban_complete`, and so does one that changed nothing.

The summary names the repo path, the branch and the SHA, because the reviewer may not find an unpushed commit on its own and can't ask anyone mid-run. The reviewer runs in this card's workspace, so keep the clone in a subfolder of the workspace, never at its top: a checkout at the top would hand the change's own project files to the reviewer's agent.

## A card sent back

When the reviewer sends the card back, it returns to `ready` with the builder as its assignee, and the next run's context carries the reviewer's reason and its report as a comment. Fix each important finding on the same branch, then end with `kanban_request_review` again. Leave `reviewer` out this time: the card goes back to the same reviewer. After the third failed round the reviewer blocks the card for the designer, and the builder stops.

## What the builder never does

It never completes a card whose work needs review, never files a review card, and never merges. Completing a card that needs review marks it done, so the cards waiting on it start and no reviewer ever reads the work. Hermes also refuses unattended merges from a kanban worker.
