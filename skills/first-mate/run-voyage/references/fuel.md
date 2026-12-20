---
house_style: true
---

# Fuel

The seat's usage is the voyage's fuel. Every hand, every inner run and the designer's own sessions draw on one allowance, with a five-hour window and a weekly one, so the first mate checks it before every card. `scripts/fuel-gate.mjs` applies the rules below to the fuel meter's last reading and prints one line.

## The rules

| Reading | What the first mate does |
|:---|:---|
| The five-hour window below 85% and the week below 85% | Files the card |
| The five-hour window at 85% or more | Holds the card until two minutes after the window resets, and tells the designer when that is |
| The week at 85% or more | Holds the card until two minutes after the week resets: the last 15% of the week is the designer's |
| A window whose reset passed two minutes ago or more | Reads that window as 0%, because it has turned over since the reading |
| No five-hour window in the reading | Judges on the week alone; some plans show only a weekly window |
| A reading more than 30 minutes old but no more than 6 hours | Decides on it anyway by the rules above, says `stale reading` on the line, and keeps a filed card to the narrow road |
| A reading more than 6 hours old | Decides on it anyway by the rules above, and keeps the road to one lane in all, heavy or light |
| A reading dated more than 2 minutes ahead of the clock, no reading, or one that can't be read | Holds the card until the meter reads again |

Where both windows hold a card, it resumes two minutes after the later of the two resets. The two minutes give the seat's own count time to turn over, so a card never goes out on the old window.

A stale reading is a fallback, so a meter that can't read for a while doesn't stop the voyage. A window whose reset has passed since the reading still reads as 0%, and the narrow road keeps the spend low until a fresh reading comes in. Past 6 hours the voyage slows to one leg at a time instead of stopping.

## The road

A filed card's line also says how many legs may run at once, by weight, so the fuel lasts the whole five-hour window rather than running out in its first hour.

| Reading | Heavy lanes | Light lanes |
|:---|---:|---:|
| The window's percent used is no more than 15 points ahead of the percent of its five hours gone, and under 60% | 2 | 4 |
| More than 15 points ahead of pace, such as 36% used an hour in | 1 | 2 |
| 60% or more, whatever the pace | 1 | 2 |
| A stale reading, 30 minutes to 6 hours old | 1 | 2 |
| A reading more than 6 hours old | 1, shared with light | 1, shared with heavy |
| 85% or more | held | held |

A seat with no five-hour window, or a reading with no reset time, can't be paced, and keeps two heavy lanes and four light ones.

The 2-minute limit on a reading dated ahead of the clock lives in `scripts/fuel-clock.mjs`, and the meter reads the same file, so a reading the check holds as future-dated is always one the meter replaces on its next read.

## The reading

The fuel meter writes one JSON file from either of two readings, and keeps whichever is newer:

- **The usage screen**, read between runs: the meter opens the harness, types `/usage`, steps to the Usage tab if the panel opens on another one, and reads the screen. The harness must be signed in to the seat's plan where the meter runs; a signed-out one shows no plan usage, and the meter stops with an error that says so.
- **A run's `rate_limit_event`**, read live: a headless run that streams its output as JSON prints one, with the seat's windows as fractions used. Feed the meter a finished run's stream, or pipe a running one through it so the reading stays fresh while a voyage runs.

The meter ships with the suite's packages, not with this skill, and runs on a schedule or by hand; `references/harness/<harness>.md` says how for each harness. The check reads the file at `CAPTAIN_PHIL_FUEL`, or at `~/.config/captain-phil/fuel.json`.

```json
{
  "read_at": "2026-12-16T05:30:05Z",
  "read_via": "/usage",
  "session": { "used_percent": 40, "resets_at": "2026-12-16T09:00:00Z" },
  "week": { "used_percent": 62, "resets_at": "2026-12-22T07:00:00Z" }
}
```

`read_via` is `/usage` or `rate_limit_event`, and `read_at` is when that reading was taken: the screen's read, or the event's own time. `session` is the five-hour window, and is `null` on a plan that has none. `week` is the weekly window across all models. Each `resets_at` is a UTC time, or `null` where the reading showed none. A reading replaces the file only when it's newer than the one there, so an old run's stream never overwrites a fresh screen read, or the other way round.

## What the check prints

| Line | Exit | Meaning |
|:---|:---|:---|
| `FILE · five-hour window at 40%, week at 62%, reading 3 minutes old · road: 2 heavy lanes, 4 light (on pace, 43% of the window gone)` | 0 | File into a free lane |
| `FILE · five-hour window at 9%, week at 30%, stale reading 90 minutes old, past the 30-minute limit, used as the fallback for up to 6 hours; run the meter again · road: 1 heavy lane, 2 light (stale reading)` | 0 | File into the narrow road, and run the meter |
| `FILE · five-hour window at 0%, week at 40%, stale reading 420 minutes old, past the 6-hour fallback, so one lane in all; run the meter again · road: 1 lane in all, heavy or light (no reading in 6 hours)` | 0 | Run one leg at a time, and run the meter |
| `HOLD · the five-hour window is at 86%, at or past the 85% line · resumes 2026-12-16T09:02:00.000Z` | 1 | Hold it until that time, then read again |
| `HOLD · no fuel reading at <path>: the meter hasn't run yet · resumes after the meter reads again` | 1 | Run the meter, then read again |

A bad argument exits 2.
