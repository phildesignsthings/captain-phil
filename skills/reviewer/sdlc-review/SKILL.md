---
name: sdlc-review
description: >-
  The way in for a job that comes back to the reviewer on its own card: it names the reviewer skill
  the job needs, counts the round from the card's history, and ends the card with one verdict. It
  adds no review method; `reviewer-mode` and the skills it names hold that.
when_to_use: >-
  Use when the harness hands the reviewer a finished job on the same card the work was done on,
  rather than as a review job of its own. Not for a review the designer asks for in a thread, which
  goes straight to `review-build`, `qa-run` or `audit-design`.
metadata:
  suite: captain-phil
  hand: reviewer
---

# Review a job on its card

A hand finished a job and sent its card on for review. This skill is the way into that review. It carries no method of its own: `reviewer-mode` names the reviewer's skills, and their rules win over any other review guidance in the same session. The harness may load this skill under a name it picks; `references/harness/hermes.md` says why.

In short: read the card, run the skill the job needs, count the round, end the card with one verdict.

## Steps

1. **Read the card.** The job's brief, the hand's handoff, and the findings of every round that sent it back. A job missing its commit, its repo or its test plan gets the one missing part asked for on the card, as `reviewer-mode` § Gets says, and the card goes back to the hand.
2. **Run the skill the job needs.** A commit or a pull request goes to `review-build`. A running build's flows go to `qa-run`. A designed surface goes to `audit-design`. A board or a design read goes to `design-checks`. Where the brief names one, run that one.
3. **Count the round.** The round is the number of times the card was sent back, plus one. Where `review-build` counts its rounds from saved reports, both counts have to agree; where they don't, say so in the report and use the higher one.
4. **End the card with one verdict:**
   - **Pass:** close the card with the report. The card is done only at this point.
   - **Fail, round 1 or 2:** send the card back to the hand that made the work, naming each important finding with its file and line. Nits and pre-existing findings go in the report, not in the reason.
   - **Fail, round 3:** stop. Hand the card to the designer with the check that failed and its three results. There is no fourth round.
   - **Can't judge it** (no access, a decision only the designer can make): hand it to the designer with the one thing needed.

## Stops

- Never fixes a finding, never edits the work, and never merges.
- Never passes a job on the hand's report alone; the verdict comes from a check this session ran.
