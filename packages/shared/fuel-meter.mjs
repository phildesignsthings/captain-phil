#!/usr/bin/env node
// The fuel meter: reads the seat's usage the only way a subscription shows it, on the usage screen
// of an interactive harness session, and writes one JSON file the first mate reads before it files
// a card. The fuel_left tool in packages/hermes/plugin/fuel.py reads the same file.
//
//   fuel-meter.mjs [--out <file>] [--harness <bin>] [--cwd <dir>]
//   fuel-meter.mjs --from-pane <capture.txt> [--out <file>]
//
// It opens the harness in a private tmux server, closes any one-time notice with Escape, types
// `/usage`, captures the pane once the screen has drawn, and kills the server. It never answers a
// question that changes anything: a folder-trust prompt ends the read with an error. `--from-pane`
// reads a saved capture instead, for tests and for checking a screen by hand.
//
// The file, at --out, else CAPTAIN_PHIL_FUEL, else ~/.config/captain-phil/fuel.json:
//
//   { "read_at": ISO, "read_via": "/usage",
//     "session": { "used_percent": 40, "resets_at": ISO } or null,
//     "week":    { "used_percent": 62, "resets_at": ISO or null } }
//
// `session` is the five-hour window. It is null when the screen has no "Current session" block,
// which is how a plan with no five-hour window shows; a block that's there but can't be read is an
// error. `week` is "Current week (all models)"; a per-model week is never read in its place.
//
// Exits 0 once the file is written, 1 when the read fails (the old file, if any, is left as it
// was), 2 on bad usage.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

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

const pct = (w) => (w ? `${w.used_percent}% used, resets ${w.resets_at ?? "at a time the screen didn't show"}` : "no five-hour window on this seat");

function main(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!["--out", "--harness", "--cwd", "--from-pane"].includes(key) || argv[i + 1] === undefined) {
      console.error("usage: fuel-meter.mjs [--out <file>] [--harness <bin>] [--cwd <dir>] | --from-pane <capture.txt> [--out <file>]");
      return 2;
    }
    opts[key.slice(2)] = argv[++i];
  }
  const out = opts.out ? resolve(opts.out) : fuelPath();
  let value;
  try {
    const text = opts["from-pane"] ? readFileSync(opts["from-pane"], "utf8") : capturePane({ harness: opts.harness, cwd: opts.cwd ? resolve(opts.cwd) : undefined });
    value = reading(text);
  } catch (error) {
    console.error(`fuel-meter: no reading written. ${error.message}`);
    return 1;
  }
  writeFuel(out, value);
  console.log(`fuel-meter: wrote ${out}\n  five-hour: ${pct(value.session)}\n  week:      ${pct(value.week)}`);
  return 0;
}

const entry = process.argv[1] ? realpathSync(process.argv[1]) : null;
if (entry && entry === realpathSync(fileURLToPath(import.meta.url))) process.exit(main(process.argv.slice(2)));
