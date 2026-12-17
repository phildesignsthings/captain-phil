#!/usr/bin/env node
// The fuel meter: reads the seat's usage and writes one JSON file the first mate reads before it
// files a card. The fuel_left tool in packages/hermes/plugin/fuel.py reads the same file. It takes
// two readings, and whichever is newer is the one in the file:
//
//   fuel-meter.mjs [--out <file>] [--harness <bin>] [--cwd <dir>]
//   fuel-meter.mjs --from-pane <capture.txt> [--out <file>]
//   fuel-meter.mjs --events <stream.jsonl | -> [--out <file>]
//
// The usage screen, between runs. It opens the harness in a private tmux server, closes any
// one-time notice with Escape, types `/usage`, captures the pane once the screen has drawn, and
// kills the server. It never answers a question that changes anything: a folder-trust prompt ends
// the read with an error. `--from-pane` reads a saved capture instead, for tests and for checking a
// screen by hand.
//
// A run's rate_limit_event, live. Every `claude -p --output-format stream-json` run prints one or
// more `rate_limit_event` lines, each with the seat's windows as fractions used. `--events <file>`
// reads a finished run's stream and takes its last readable event. `--events -` reads a stream on
// stdin as it comes and weighs every event as it arrives, so a runner that pipes its run through the
// meter keeps the file fresh while the run goes on. An event is dated by its own `written_at` (or
// `timestamp`). An undated one is dated by the next dated line in a file, and by the clock it
// arrives on from stdin.
//
// The file, at --out, else CAPTAIN_PHIL_FUEL, else ~/.config/captain-phil/fuel.json:
//
//   { "read_at": ISO, "read_via": "/usage" or "rate_limit_event",
//     "session": { "used_percent": 40, "resets_at": ISO } or null,
//     "week":    { "used_percent": 62, "resets_at": ISO or null } }
//
// `session` is the five-hour window. It is null when the screen has no "Current session" block, or
// the event no `five_hour` window, which is how a plan with no five-hour window shows; a window
// that's there but can't be read is an error. `week` is "Current week (all models)", or the event's
// `seven_day`; a per-model week is never read in its place.
//
// A reading replaces the file only when it is newer than the one there. A file that's missing,
// unreadable or dated more than two minutes ahead of the clock is always replaced. The limit and
// the clock come from the fuel check's fuel-clock.mjs, so a file the check holds as future-dated is
// one the meter replaces. CAPTAIN_PHIL_FUEL_NOW, an ISO time, stands in for the clock. Only the
// tests set it.
//
// Exits 0 once a reading is taken, written or kept behind a newer one; 1 when no reading can be
// taken (the old file, if any, is left as it was); 2 on bad usage. From stdin, an event that can't
// be read is reported and skipped, and the exit is 1 only when no event in the stream could be read.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { tooFarAhead, fuelNow } from "../../skills/first-mate/run-voyage/scripts/fuel-clock.mjs";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAY_MS = 24 * 3600_000;

export function fuelPath(env = process.env, home = homedir()) {
  if (env.CAPTAIN_PHIL_FUEL) return resolve(env.CAPTAIN_PHIL_FUEL.replace(/^~(?=\/)/, home));
  return join(home, ".config", "captain-phil", "fuel.json");
}

// ── Reading the screen ──────────────────────────────────────────────────────

// A zone the screen names, checked once before any time is read in it, so a bad one fails with
// the meter's own message rather than the runtime's.
function checkZone(zone) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
  } catch {
    throw new Error(`"${zone}" isn't a time zone`);
  }
}

// The UTC instant of a wall-clock time in an IANA zone. The zone's offset is read at a first guess
// and read again at the corrected instant, which settles a guess that crossed a DST change.
function zonedToUtc(y, mo, d, h, mi, zone) {
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });
  const offset = (t) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - t;
  };
  const wall = Date.UTC(y, mo, d, h, mi);
  const first = wall - offset(wall);
  return wall - offset(first);
}

function zonedParts(t, zone) {
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" });
  const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { y: +p.year, mo: +p.month - 1, d: +p.day };
}

// A reset as the screen prints it, "Dec 22 at 1am (America/Chicago)" or "3am (America/Chicago)",
// as an ISO instant. A time with no date is its next occurrence after `now`, and a date with no
// year is the next one, so a January reset read in December lands in the new year.
export function parseReset(text, now = new Date()) {
  const m = /^(?:([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*(?:\(([^)]+)\))?\s*$/i.exec(text.trim());
  if (!m) throw new Error(`"${text}" isn't a reset time this meter can read`);
  const [, mon, day, hh, mm, ampm, zone] = m;
  if (!zone) throw new Error(`"${text}" names no time zone, so the reset can't be placed`);
  checkZone(zone);
  const hour = (+hh % 12) + (ampm.toLowerCase() === "pm" ? 12 : 0);
  const minute = mm ? +mm : 0;
  const t = now.getTime();
  if (mon) {
    const mo = MONTHS.indexOf(mon.toLowerCase());
    if (mo < 0) throw new Error(`"${text}" has a month this meter can't read`);
    const { y } = zonedParts(t, zone);
    let at = zonedToUtc(y, mo, +day, hour, minute, zone);
    if (at < t - DAY_MS) at = zonedToUtc(y + 1, mo, +day, hour, minute, zone);
    return new Date(at).toISOString();
  }
  const { y, mo, d } = zonedParts(t, zone);
  let at = zonedToUtc(y, mo, d, hour, minute, zone);
  if (at <= t) {
    const next = zonedParts(at + DAY_MS, zone);
    at = zonedToUtc(next.y, next.mo, next.d, hour, minute, zone);
  }
  return new Date(at).toISOString();
}

// The lines under a heading, up to the first blank line.
function block(lines, heading) {
  const at = lines.findIndex((l) => heading.test(l.trim()));
  if (at < 0) return null;
  const body = [];
  for (const line of lines.slice(at + 1)) {
    if (!line.trim()) break;
    body.push(line);
  }
  return body;
}

// One window's block: its percent used and its reset. A missing block is null where the window is
// optional, and an error where it's required. A block that's there but unreadable is always an
// error, so a changed screen never reads as a missing window.
function usageWindow(lines, label, { required, now }) {
  const body = block(lines, new RegExp(`^${label.replace(/[()]/g, "\\$&")}$`));
  if (!body) {
    if (required) throw new Error(`The usage screen has no "${label}" block`);
    return null;
  }
  const used = body.map((l) => /(\d+(?:\.\d+)?)%\s+used/.exec(l)).find(Boolean);
  if (!used) throw new Error(`The "${label}" block shows no "% used"`);
  const reset = body.map((l) => /^\s*Resets\s+(.*?)(?:\s+·.*)?\s*$/.exec(l)).find(Boolean);
  let resets_at = null;
  if (reset) {
    try {
      resets_at = parseReset(reset[1], now);
    } catch (error) {
      throw new Error(`The "${label}" block's reset can't be read: ${error.message}`);
    }
  }
  return { used_percent: Number(used[1]), resets_at };
}

// The two windows on a captured usage screen. `now` places reset times that carry no date or year.
export function parseUsage(text, now = new Date()) {
  const lines = text.split("\n");
  return {
    session: usageWindow(lines, "Current session", { required: false, now }),
    week: usageWindow(lines, "Current week (all models)", { required: true, now }),
  };
}

export function reading(text, now = new Date()) {
  return { read_at: now.toISOString(), read_via: "/usage", ...parseUsage(text, now) };
}

// ── Reading a run's rate_limit_event ────────────────────────────────────────

// One of the event's windows: a fraction used, 0 to 1, and a reset in epoch seconds.
function eventWindow(windows, key, { required }) {
  const w = windows[key];
  if (w === undefined || w === null) {
    if (required) throw new Error(`The rate_limit_event has no \`${key}\` window`);
    return null;
  }
  const used = w.utilization;
  if (typeof used !== "number" || !(used >= 0 && used <= 1)) throw new Error(`\`${key}.utilization\` is ${JSON.stringify(used)}, not a fraction from 0 to 1`);
  let resets_at = null;
  if (w.resetsAt !== undefined && w.resetsAt !== null) {
    if (typeof w.resetsAt !== "number" || !Number.isFinite(w.resetsAt) || w.resetsAt <= 0) throw new Error(`\`${key}.resetsAt\` is ${JSON.stringify(w.resetsAt)}, not a time in epoch seconds`);
    resets_at = new Date(w.resetsAt * 1000).toISOString();
  }
  return { used_percent: Math.round(used * 1000) / 10, resets_at };
}

// A rate_limit_event as a reading, dated `readAt`. `five_hour` is the session window and
// `seven_day` the week.
export function eventReading(event, readAt) {
  const windows = event?.rate_limit_info?.unifiedWindows;
  if (!windows || typeof windows !== "object") throw new Error("The rate_limit_event has no `unifiedWindows`, so it carries no percent used");
  return {
    read_at: new Date(readAt).toISOString(),
    read_via: "rate_limit_event",
    session: eventWindow(windows, "five_hour", { required: false }),
    week: eventWindow(windows, "seven_day", { required: true }),
  };
}

// The time a line carries, if any.
function lineTime(event) {
  const t = Date.parse(event?.written_at ?? event?.timestamp ?? "");
  return Number.isNaN(t) ? null : t;
}

const parseLine = (line) => {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
};

// The last readable rate_limit_event in a finished stream, as a reading. An event with no time of
// its own takes the next dated line's.
export function streamReading(text) {
  const events = text.split("\n").map(parseLine);
  let last = null;
  let lastError = null;
  for (let i = 0; i < events.length; i++) {
    if (events[i]?.type !== "rate_limit_event") continue;
    try {
      let at = lineTime(events[i]);
      for (let j = i + 1; at === null && j < events.length; j++) at = lineTime(events[j]);
      if (at === null) throw new Error("The rate_limit_event can't be dated: it has no time of its own and no dated line follows it");
      last = eventReading(events[i], at);
    } catch (error) {
      lastError = error;
    }
  }
  if (last) return last;
  throw lastError ?? new Error("The stream has no rate_limit_event");
}

// ── Whichever reading is newer ──────────────────────────────────────────────

// Whether `next` should replace `current`, the reading already in the file. A missing, unreadable
// or future-dated current reading is always replaced, so a bad clock can't pin the file.
export function isNewer(next, current, now = new Date()) {
  const was = Date.parse(current?.read_at ?? "");
  if (Number.isNaN(was) || tooFarAhead(was, now.getTime())) return true;
  return Date.parse(next.read_at) > was;
}

function readCurrent(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

// ── Reading a live pane ─────────────────────────────────────────────────────

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Opens the harness in a tmux server of its own and returns the usage screen's text.
export function capturePane({ harness = "claude", cwd = process.cwd(), timeoutMs = 45_000 } = {}) {
  if (spawnSync("tmux", ["-V"]).status !== 0) throw new Error("tmux isn't installed, and the meter reads the usage screen through it");
  const socket = `captain-phil-fuel-${process.pid}`;
  const tmux = (...args) => spawnSync("tmux", ["-L", socket, ...args], { encoding: "utf8" });
  const pane = () => tmux("capture-pane", "-p", "-J", "-t", "meter").stdout ?? "";
  const until = (done, what) => {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const text = pane();
      const got = done(text);
      if (got) return { text, got };
      sleep(250);
    }
    throw new Error(`Timed out after ${timeoutMs / 1000}s waiting for ${what}. Last screen:\n${pane()}`);
  };
  const started = tmux("new-session", "-d", "-s", "meter", "-x", "120", "-y", "90", "-c", cwd, harness);
  if (started.status !== 0) throw new Error(`tmux couldn't start the harness: ${started.stderr.trim()}`);
  // tmux leaves its socket file behind after kill-server, so the meter removes it itself.
  const socketPath = tmux("display-message", "-p", "#{socket_path}").stdout.trim();
  try {
    // The prompt is a line that starts with the input marker; a dialog's marker is indented.
    const ready = until((text) => {
      if (/\btrust\b/i.test(text) && /folder|files/i.test(text)) return "trust";
      if (/esc to (close|cancel|dismiss)/i.test(text) && !/^❯/m.test(text)) return "notice";
      if (/^❯/m.test(text)) return "prompt";
      return null;
    }, "the harness's prompt");
    if (ready.got === "trust") throw new Error(`The harness asks whether to trust ${cwd}. The meter never answers that: open the harness there once yourself and trust the folder, or pass --cwd a folder already trusted`);
    if (ready.got === "notice") {
      tmux("send-keys", "-t", "meter", "Escape");
      until((text) => /^❯/m.test(text) && !/esc to (close|cancel|dismiss)/i.test(text), "a one-time notice to close");
    }
    tmux("send-keys", "-t", "meter", "-l", "/usage");
    sleep(800);
    tmux("send-keys", "-t", "meter", "Enter");
    // The screen draws in pieces, so it counts as drawn once two captures in a row match.
    let last = null;
    const { text } = until((t) => {
      const drawn = /Current week \(all models\)/.test(t) && /%\s+used/.test(t) && t === last;
      last = t;
      return drawn;
    }, "the usage screen");
    tmux("send-keys", "-t", "meter", "Escape");
    return text;
  } finally {
    tmux("kill-server");
    if (socketPath) rmSync(socketPath, { force: true });
  }
}

// ── Writing the file ────────────────────────────────────────────────────────

export function writeFuel(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n");
  renameSync(tmp, path);
}

const pct = (w) => (w ? `${w.used_percent}% used, resets ${w.resets_at ?? "at a time the reading didn't show"}` : "no five-hour window on this seat");

// Writes `value` where it's newer than the file's reading, and says which reading the file holds.
function weigh(out, value, now) {
  const current = readCurrent(out);
  if (!isNewer(value, current, now)) {
    console.log(`fuel-meter: kept the newer ${current.read_via ?? "unlabelled"} reading from ${current.read_at} in ${out}; this ${value.read_via} reading is from ${value.read_at}`);
    return;
  }
  writeFuel(out, value);
  console.log(`fuel-meter: wrote ${out} from ${value.read_via}, read ${value.read_at}\n  five-hour: ${pct(value.session)}\n  week:      ${pct(value.week)}`);
}

// A stream on stdin, weighed one event at a time as each line arrives.
async function followStdin(out, clock) {
  let read = 0;
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    const event = parseLine(line);
    if (event?.type !== "rate_limit_event") continue;
    try {
      const value = eventReading(event, lineTime(event) ?? clock().getTime());
      read++;
      weigh(out, value, clock());
    } catch (error) {
      console.error(`fuel-meter: skipped a rate_limit_event. ${error.message}`);
    }
  }
  if (read) return 0;
  console.error("fuel-meter: no reading written. The stream on stdin had no rate_limit_event that could be read");
  return 1;
}

const USAGE = "usage: fuel-meter.mjs [--out <file>] [--harness <bin>] [--cwd <dir>] | --from-pane <capture.txt> [--out <file>] | --events <stream.jsonl | -> [--out <file>]";

async function main(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!["--out", "--harness", "--cwd", "--from-pane", "--events"].includes(key) || argv[i + 1] === undefined) {
      console.error(USAGE);
      return 2;
    }
    opts[key.slice(2)] = argv[++i];
  }
  if (opts.events && (opts["from-pane"] || opts.harness || opts.cwd)) {
    console.error(`--events reads a run's stream, so it takes no usage-screen flag.\n${USAGE}`);
    return 2;
  }
  try {
    fuelNow();
  } catch (error) {
    console.error(error.message);
    return 2;
  }
  const clock = fuelNow;
  const out = opts.out ? resolve(opts.out) : fuelPath();
  if (opts.events === "-") return followStdin(out, clock);
  let value;
  try {
    if (opts.events) value = streamReading(readFileSync(opts.events, "utf8"));
    else {
      const text = opts["from-pane"] ? readFileSync(opts["from-pane"], "utf8") : capturePane({ harness: opts.harness, cwd: opts.cwd ? resolve(opts.cwd) : undefined });
      value = reading(text, clock());
    }
  } catch (error) {
    console.error(`fuel-meter: no reading written. ${error.message}`);
    return 1;
  }
  weigh(out, value, clock());
  return 0;
}

const entry = process.argv[1] ? realpathSync(process.argv[1]) : null;
if (entry && entry === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = await main(process.argv.slice(2));
