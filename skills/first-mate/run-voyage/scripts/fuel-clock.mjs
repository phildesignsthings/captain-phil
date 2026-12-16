// The clock the fuel meter and the fuel check share, so the two can't disagree on it.
//
//   - A reading may be dated up to MAX_AHEAD_MINUTES ahead of the clock. Past that, the check holds
//     the card and the meter replaces the file. One limit, so a reading the check holds as
//     future-dated is always one the meter replaces on its next read.
//   - CAPTAIN_PHIL_FUEL_NOW, an ISO time, stands in for the clock. Only the tests set it.
//
// The check imports this from its own folder, and the meter from the skill's.

export const MAX_AHEAD_MINUTES = 2;

// Whether a reading dated `readAt` is too far ahead of `now` to trust. Both are epoch milliseconds.
export function tooFarAhead(readAt, now) {
  return readAt - now > MAX_AHEAD_MINUTES * 60_000;
}

// The clock: CAPTAIN_PHIL_FUEL_NOW when it's set, else the real time. A value that isn't a time
// throws, and the message is the line both scripts print before they exit 2.
export function fuelNow(env = process.env) {
  const fixed = env.CAPTAIN_PHIL_FUEL_NOW;
  if (!fixed) return new Date();
  const t = Date.parse(fixed);
  if (Number.isNaN(t)) throw new Error(`CAPTAIN_PHIL_FUEL_NOW is ${JSON.stringify(fixed)}, not a time`);
  return new Date(t);
}
