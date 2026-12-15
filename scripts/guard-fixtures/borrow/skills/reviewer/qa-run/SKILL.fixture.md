---
name: qa-run
description: >-
  A fixture skill that calls another hand's skill its driver doesn't borrow.
metadata:
  suite: captain-phil
  hand: reviewer
---

# QA run

1. Read the design moment through `design-process`, which the driver borrows.
2. Rebuild the broken screen with `new-screen`. The reviewer's driver doesn't borrow it, so this line must fail the borrow check.
