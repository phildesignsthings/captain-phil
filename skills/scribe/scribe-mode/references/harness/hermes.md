---
house_style: true
---

# The scribe in Hermes

How the scribe bot ends a card in Hermes. The card itself stays harness-free.

## Ending a card

A card whose work needs review ends with `kanban_request_review`, never `kanban_complete`. Completing marks the card done, so the cards waiting on it start and no reviewer ever reads the work. The call:

```text
kanban_request_review(
    summary="<what was written; each file's path, and the commit where it's in a repo; who reads it>",
    reviewer="reviewer",
)
```

The card moves to the `review` column and goes to the reviewer bot on the same card; nobody files a review card. [user-guide/features/kanban, the `kanban_request_review` tool and "kanban.review_dispatch"]

A card needs review when its brief names a reviewer, or, where the brief says nothing, when the work changed a repo. A note kept only in the brain ends with `kanban_complete`.

## A card sent back

When the reviewer sends the card back, it returns to `ready` with the scribe as its assignee, and the next run's context carries the reviewer's reason and its report as a comment. Fix each important finding, then end with `kanban_request_review` again, leaving `reviewer` out: the card goes back to the same reviewer. After the third failed round the reviewer blocks the card for the person, and the scribe stops.
