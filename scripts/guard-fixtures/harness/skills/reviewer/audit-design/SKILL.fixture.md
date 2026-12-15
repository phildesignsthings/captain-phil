---
name: audit-design
description: >-
  A fixture skill whose body names one harness's tool, with no entry in the harness pending map.
metadata:
  suite: captain-phil
  hand: reviewer
---

# Audit design

1. Collect the findings.
2. Launch one general-purpose agent in the foreground with the scorer's prompt. That names Claude Code's agent tool in the body, so it must fail the harness check.
