---
house_style: true
---

# Captain Phil mode in Hermes

How Hermes runs this skill's roll call, greeting, hooks, drivers and model tiers, in a hand bot and in a solo session. The skill itself stays harness-free; this file holds the Hermes specifics.

## Loading this skill and a driver

- **A hand bot** is a Hermes profile the Captain Phil plugin's `setup-bot <hand>` writes. Its `skills.auto_load` is this skill and the hand's own driver, so both load in every session, kanban workers included. Its `skills.external_dirs` holds the all-hands folder, its own hand's folder and the folders it borrows from, and `skills.disabled` hides every skill in a borrowed folder that the driver doesn't list.
- **A solo session** loads a hand's driver with `skill_view` by its name, such as `skill_view builder-mode`, when the work reaches that hand.

## The roll call

`skill_view captain-phil-mode` returns the skill's folder. Run `node <that folder>/scripts/roll-call.mjs` with the terminal tool. A bot's macOS user has none of the Captain's logins, so an empty file at `~/.config/captain-phil/captain` on that user makes the roll call answer `captain`.

## The greeting

In chat, the greeting is the first reply of a new session. A kanban worker carries no greeting: the card's result is work output, and stays plain.

## The hooks

Hermes doesn't run a skill's frontmatter hooks, so the two asking hooks don't run in a Hermes session. Keep the asking checklist by hand. The Captain Phil plugin's `pre_tool_call` hook keeps pirate words out of `git commit` and `gh pr create` text.

## Model tiers

A driver names a tier, never a model. `setup-bot` reads the driver's `metadata.model`, looks the tier up in the plugin's `tiers.json`, and writes it to the profile's `model.default`.
