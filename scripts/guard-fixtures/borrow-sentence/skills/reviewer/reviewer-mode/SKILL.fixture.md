---
name: reviewer-mode
description: >-
  A fixture driver for the borrow check. It borrows design-process and nothing else.
metadata:
  suite: captain-phil
  hand: reviewer
  borrows: [design-process]
  model: strong
---

# Reviewer mode

## Mine

`qa-run`, when a build needs its flows walked.

## Gets

A QA job.

## Hands on

A QA report.

## Borrows

`design-process`, read-only.

## Not mine

Fixing a finding goes to the builder.

## Stops

Never edits the build.

## Model

Strong.
