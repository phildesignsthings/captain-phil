---
house_style: true
---

# The review lane in Claude Code

Claude Code has no board and no review column, so nothing loads this skill on its own there. The first mate plays the lane by hand: when a hand's subagent returns a leg whose brief names a reviewer, the first mate starts a reviewer subagent with the brief and the hand's result, and acts on its verdict. A fail starts the hand again with the findings; a third fail stops the voyage for the designer. The first mate's own Claude Code notes for running a voyage have the steps.
