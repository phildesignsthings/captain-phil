#!/usr/bin/env node
// The fuel check run-voyage makes before it files a card: reads the fuel meter's last reading and
// says FILE or HOLD, with the time a held card can go out.
//
//   fuel-gate.mjs [--fuel <file>]
//
// The reading is at --fuel, else CAPTAIN_PHIL_FUEL, else ~/.config/captain-phil/fuel.json, in the
// shape the meter writes (references/fuel.md). The rules:
//
//   - At or past 85% of the five-hour window, hold until the window resets.
//   - At or past 85% of the week, hold until the week resets: the last 15% is the designer's.
//   - A window whose reset has passed has turned over and reads 0%.
//   - A seat with no five-hour window (session null) is judged on the week alone.
//   - A reading older than 30 minutes, a missing file or a malformed one holds the card, with no
//     resume time, until the meter runs again.
//
// Prints one line. Exits 0 on FILE, 1 on HOLD, 2 on bad usage.
import { readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

export const HOLD_AT = 85;
export const WEEK_RESERVE = 15;
export const MAX_AGE_MINUTES = 30;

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
  // A reset that has passed means the window turned over after the reading.
  const turned = resets !== null && resets <= now;
  return { used: turned ? 0 : used, resets_at: turned ? null : w.resets_at ?? null };
}

const hold = (reason, resumes_at = null) => ({ verdict: "hold", reason, resumes_at });

// The verdict on one reading at `now`: { verdict: "file" | "hold", reason, resumes_at }.
export function decide(reading, now = new Date()) {
  const t = now.getTime();
  let session, week, age;
  try {
    if (!reading || typeof reading !== "object") throw new Error("it isn't a JSON object");
    const readAt = when(reading.read_at);
    if (readAt === null) throw new Error(`\`read_at\` is ${JSON.stringify(reading.read_at)}, not a time`);
    age = Math.round((t - readAt) / 60_000);
    session = windowOf(reading, "session", t);
    week = windowOf(reading, "week", t);
  } catch (error) {
    return hold(`the fuel reading is malformed (${error.message}); run the meter again`);
  }
  if (age > MAX_AGE_MINUTES) return hold(`the fuel reading is ${age} minutes old, past the ${MAX_AGE_MINUTES}-minute limit; run the meter again`);

  const held = [];
  if (session && session.used >= HOLD_AT) held.push({ why: `the five-hour window is at ${session.used}%, at or past the ${HOLD_AT}% line`, at: session.resets_at });
  if (week.used >= 100 - WEEK_RESERVE) held.push({ why: `the week is at ${week.used}%, inside the ${WEEK_RESERVE}% kept for the designer`, at: week.resets_at });
  if (held.length) {
    const times = held.map((h) => h.at);
    const resumes = times.includes(null) ? null : times.reduce((a, b) => (when(a) >= when(b) ? a : b));
    return hold(held.map((h) => h.why).join(", and "), resumes);
  }
  const five = session ? `five-hour window at ${session.used}%` : "no five-hour window on this seat";
  return { verdict: "file", reason: `${five}, week at ${week.used}%, reading ${age} minutes old`, resumes_at: null };
}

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

function main(argv) {
  if (argv.length && !(argv.length === 2 && argv[0] === "--fuel")) {
    console.error("usage: fuel-gate.mjs [--fuel <file>]");
    return 2;
  }
  const got = check(argv.length ? resolve(argv[1]) : fuelPath());
  if (got.verdict === "file") {
    console.log(`FILE · ${got.reason}`);
    return 0;
  }
  console.log(`HOLD · ${got.reason} · ${got.resumes_at ? `resumes ${got.resumes_at}` : "resumes after the meter reads again"}`);
  return 1;
}

const entry = process.argv[1] ? realpathSync(process.argv[1]) : null;
if (entry && entry === realpathSync(fileURLToPath(import.meta.url))) process.exit(main(process.argv.slice(2)));
