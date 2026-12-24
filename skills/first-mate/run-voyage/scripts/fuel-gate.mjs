#!/usr/bin/env node
// The fuel check run-voyage makes before it files a card: reads the fuel meter's last reading and
// says FILE or HOLD, with the time a held card can go out.
//
//   fuel-gate.mjs [--fuel <file>]
//
// The reading is at --fuel, else CAPTAIN_PHIL_FUEL, else ~/.config/captain-phil/fuel.json, in the
// shape the meter writes (references/fuel.md). The rules:
//
//   - At or past 85% of the five-hour window, hold until two minutes after the window resets.
//   - At or past 85% of the week, hold until two minutes after the week resets: the last 15% is the
//     designer's.
//   - A window turns over two minutes after its reset, and from then reads 0%. The two minutes let
//     the seat's own count catch up, so a card never goes out on the old window.
//   - A seat with no five-hour window (session null) is judged on the week alone.
//   - A reading older than 30 minutes is stale. Up to 6 hours old it is still the fallback: the
//     rules above run on it, the line says it's stale, and a filed card gets the narrow road.
//   - Past 6 hours the rules still run on it, but the road is one lane in all, heavy or light, so a
//     meter that stopped reading slows the voyage to one leg rather than stopping it.
//   - A reading dated more than 2 minutes ahead of the clock, a missing file or a malformed one
//     holds the card, with no resume time, until the meter runs again.
//   - A filed card also gets the road's width: 2 heavy lanes and 4 light ones, narrowed to 1 and 2
//     at 60% of the five-hour window, when the window's percent used runs more than 15 points
//     ahead of the percent of its five hours gone, or when the reading is stale.
//
// The 2-minute limit and the clock come from fuel-clock.mjs, which the meter reads too, so a
// reading held here as future-dated is one the meter replaces. CAPTAIN_PHIL_FUEL_NOW, an ISO time,
// stands in for the clock. Only the tests set it.
//
// Prints one line. Exits 0 on FILE, 1 on HOLD, 2 on bad usage.
import { readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { MAX_AHEAD_MINUTES, tooFarAhead, fuelNow } from "./fuel-clock.mjs";

export const HOLD_AT = 85;
export const WEEK_RESERVE = 15;
export const MAX_AGE_MINUTES = 30;
export const FALLBACK_MAX_AGE_MINUTES = 6 * 60;
export const RESUME_AFTER_MINUTES = 2;
const RESUME_AFTER_MS = RESUME_AFTER_MINUTES * 60_000;
export const NARROW_AT = 60;
export const PACE_SLACK = 15;
export const LANES = { open: { heavy: 2, light: 4 }, narrow: { heavy: 1, light: 2 }, single: { heavy: 1, light: 1, total: 1 } };
const WINDOW_MS = 5 * 60 * 60_000;

export function fuelPath(env = process.env, home = homedir()) {
  if (env.CAPTAIN_PHIL_FUEL) return resolve(env.CAPTAIN_PHIL_FUEL.replace(/^~(?=\/)/, home));
  return join(home, ".config", "captain-phil", "fuel.json");
}

const when = (iso) => {
  const t = typeof iso === "string" ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? null : t;
};

function windowOf(reading, name, now) {
  const w = reading[name];
  if (w === null && name === "session") return null;
  if (!w || typeof w !== "object") throw new Error(`no \`${name}\` window`);
  const used = w.used_percent;
  if (typeof used !== "number" || !(used >= 0 && used <= 100)) throw new Error(`\`${name}.used_percent\` is ${JSON.stringify(used)}, not a number from 0 to 100`);
  const resets = when(w.resets_at);
  if (w.resets_at != null && resets === null) throw new Error(`\`${name}.resets_at\` is ${JSON.stringify(w.resets_at)}, not a time`);
  // A window turns over two minutes after its reset, the time a held card resumes.
  const turned = resets !== null && resets + RESUME_AFTER_MS <= now;
  return { used: turned ? 0 : used, resets: turned ? null : resets };
}

const hold = (reason, resumes_at = null) => ({ verdict: "hold", reason, resumes_at });

// A span of minutes as people say it: "1 minute", "2.4 minutes", "40 minutes".
const minutes = (n) => {
  const shown = Math.round(n * 10) / 10;
  return `${shown} ${shown === 1 ? "minute" : "minutes"}`;
};

// The verdict on one reading at `now`: { verdict: "file" | "hold", reason, resumes_at }.
export function decide(reading, now = new Date()) {
  const t = now.getTime();
  let session, week, age, readAt;
  try {
    if (!reading || typeof reading !== "object") throw new Error("it isn't a JSON object");
    readAt = when(reading.read_at);
    if (readAt === null) throw new Error(`\`read_at\` is ${JSON.stringify(reading.read_at)}, not a time`);
    // Unrounded, so a reading 2.4 minutes ahead or 30.4 minutes old is past its limit.
    age = (t - readAt) / 60_000;
    session = windowOf(reading, "session", t);
    week = windowOf(reading, "week", t);
  } catch (error) {
    return hold(`the fuel reading is malformed (${error.message}); run the meter again`);
  }
  if (tooFarAhead(readAt, t)) return hold(`the fuel reading is dated ${minutes(-age)} ahead of the clock, more than the ${MAX_AHEAD_MINUTES} minutes allowed; check the clock and run the meter again`);
  // A stale reading still decides, so a meter that can't read doesn't stop the voyage, but it
  // says so on every line and keeps the road narrow until a fresh reading comes in. Past 6 hours
  // the road is one lane in all, and a held card's line never says so.
  const held = [];
  if (session && session.used >= HOLD_AT) held.push({ why: `the five-hour window is at ${session.used}%, at or past the ${HOLD_AT}% line`, at: session.resets });
  if (week.used >= 100 - WEEK_RESERVE) held.push({ why: `the week is at ${week.used}%, inside the ${WEEK_RESERVE}% kept for the designer`, at: week.resets });
  const tooOld = age > FALLBACK_MAX_AGE_MINUTES;
  const stale = tooOld
    ? `stale reading ${minutes(age)} old, past the ${FALLBACK_MAX_AGE_MINUTES / 60}-hour fallback${held.length ? "" : ", so one lane in all"}; run the meter again`
    : age > MAX_AGE_MINUTES
      ? `stale reading ${minutes(age)} old, past the ${MAX_AGE_MINUTES}-minute limit, used as the fallback for up to ${FALLBACK_MAX_AGE_MINUTES / 60} hours; run the meter again`
      : null;

  if (held.length) {
    const times = held.map((h) => h.at);
    const resumes = times.includes(null) ? null : new Date(Math.max(...times) + RESUME_AFTER_MS).toISOString();
    return { ...hold([held.map((h) => h.why).join(", and "), stale].filter(Boolean).join("; "), resumes), stale: Boolean(stale) };
  }
  const five = session ? `five-hour window at ${session.used}%` : "no five-hour window on this seat";
  const fresh = stale ?? (Math.round(age * 10) < 0 ? `reading dated ${minutes(-age)} ahead of the clock` : `reading ${minutes(Math.max(age, 0))} old`);
  const width = tooOld
    ? { ...LANES.single, why: `no reading in ${FALLBACK_MAX_AGE_MINUTES / 60} hours` }
    : stale ? { ...LANES.narrow, why: "stale reading" } : road(session, t);
  return { verdict: "file", reason: `${five}, week at ${week.used}%, ${fresh}`, resumes_at: null, road: width, stale: Boolean(stale) };
}

// How wide the road is: how many heavy and light legs may run at once. Narrow at 60% of the
// five-hour window, or when the window is being spent faster than it passes, so the fuel lasts
// the whole window instead of hitting the wall in the first hour.
export function road(session, t) {
  if (!session) return { ...LANES.open, why: "no five-hour window to pace" };
  const gone = session.resets === null ? null : Math.min(Math.max(100 - ((session.resets - t) / WINDOW_MS) * 100, 0), 100);
  const pace = gone === null ? "" : `, ${Math.round(gone)}% of the window gone`;
  if (session.used >= NARROW_AT) return { ...LANES.narrow, why: `at or past ${NARROW_AT}%${pace}` };
  if (gone !== null && session.used > gone + PACE_SLACK) return { ...LANES.narrow, why: `ahead of pace${pace}` };
  return { ...LANES.open, why: gone === null ? "no reset time to pace against" : `on pace${pace}` };
}

export const lanesLine = (r) => r.total
  ? `road: ${r.total} ${r.total === 1 ? "lane" : "lanes"} in all, heavy or light (${r.why})`
  : `road: ${r.heavy} heavy ${r.heavy === 1 ? "lane" : "lanes"}, ${r.light} light (${r.why})`;

export function check(path, now = new Date()) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return hold(`no fuel reading at ${path}: the meter hasn't run yet`);
    return hold(`the fuel reading at ${path} can't be read: ${error.message}`);
  }
  let reading;
  try {
    reading = JSON.parse(text);
  } catch (error) {
    return hold(`the fuel reading at ${path} isn't JSON (${error.message}); run the meter again`);
  }
  return decide(reading, now);
}

function main(argv, env = process.env) {
  if (argv.length && !(argv.length === 2 && argv[0] === "--fuel")) {
    console.error("usage: fuel-gate.mjs [--fuel <file>]");
    return 2;
  }
  let now;
  try {
    now = fuelNow(env);
  } catch (error) {
    console.error(error.message);
    return 2;
  }
  const got = check(argv.length ? resolve(argv[1]) : fuelPath(), now);
  if (got.verdict === "file") {
    console.log(`FILE · ${got.reason} · ${lanesLine(got.road)}`);
    return 0;
  }
  console.log(`HOLD · ${got.reason} · ${got.resumes_at ? `resumes ${got.resumes_at}` : "resumes after the meter reads again"}`);
  return 1;
}

const entry = process.argv[1] ? realpathSync(process.argv[1]) : null;
if (entry && entry === realpathSync(fileURLToPath(import.meta.url))) process.exit(main(process.argv.slice(2)));
