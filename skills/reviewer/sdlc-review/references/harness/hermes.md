---
house_style: true
---

# The review lane in Hermes

How a job reaches the reviewer on its own card in Hermes, and why the suite ships a skill under Hermes's name for it.

## How the card gets here

A hand ends a card whose work needs review with `kanban_request_review(summary=..., reviewer="reviewer")`, never `kanban_complete`. The card moves to the `review` column and is reassigned to `reviewer`. With `kanban.review_dispatch: true`, which `setup-bot` pins in the managed scope, the host gateway's dispatcher claims it from that column and spawns the reviewer on the same card, in the card's workspace. [user-guide/features/kanban, "kanban.review_dispatch" and the `kanban_request_review` tool]

## Why this skill is called `sdlc-review`

On every review-lane run the dispatcher adds `sdlc-review` to the card's skills before it spawns the worker (Hermes 1.0.5, `hermes_cli/kanban_db_dispatch.py:1966` and `gateway/session_kanban.py:46`). The docs say only that the reviewer spawns "with the bundled sdlc-review skill". The name is fixed in code; no config key changes it.

The worker then preloads the card's skills, and when none of them loads it refuses to start (`kanban_skills_unavailable`, `gateway/session_kanban.py:437`). A disabled skill counts as missing there. A hand bot is made with `--no-skills` and its own `skills/` folder is empty, so Hermes's bundled `sdlc-review` isn't there. Without a skill of that name in the reviewer's lane, every review-lane run would fail before the model ran. Run under Hermes 1.0.5, calling the worker's own preload on a home built the way `setup-bot` builds the reviewer:

| The reviewer's home | `sdlc-review` | The worker |
|:---|:---|:---|
| As `setup-bot` builds it, before this skill | missing | refuses to start |
| Hermes's bundled `sdlc-review` copied into `skills/` | Hermes's copy loads | starts |
| The bundled copy, listed in `skills.disabled` | missing | refuses to start |
| This skill in the reviewer's folder | this skill loads | starts |

So this skill fills the name. It lives in the reviewer's folder, so `setup-bot` puts it in the reviewer's lane, locks it with the rest of the release, and lists it in `skills.disabled` for every other hand. Hermes's bundled copy stays out of the bots: it counts rounds by its own lenses, has no three-round stop, and changes with each Hermes update rather than with a release of the suite.

## The verdict, as kanban calls

| Verdict | Call |
|:---|:---|
| Pass | `kanban_complete(summary=<the report's first lines>, metadata={"review_outcome": "pass", "round": n})` |
| Fail, round 1 or 2 | `kanban_comment` with the whole report, then `kanban_request_changes(reason=<each important finding, file and line>)` |
| Fail, round 3 | `kanban_comment` with the report, then `kanban_block(reason="three review rounds failed: <the check>")` |
| Can't judge it | `kanban_block(reason=<the one thing needed>)` |

`kanban_request_changes` hands the card back to the hand that asked for the review, and its next `kanban_request_review` comes back to this reviewer without naming it. [user-guide/features/kanban, the `kanban_request_changes` tool]

## Counting the round

Each send-back is a run that ended `changes_requested`. Count them in `kanban_show`'s `runs` (or in the worker context's prior attempts), and add one.

## Merging

The reviewer never merges. Hermes also refuses unattended merges from a kanban worker, so a merge waits for a person in a live session.
