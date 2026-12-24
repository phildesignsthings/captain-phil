// Tests for the fuel meter and the check run-voyage makes before it files a card. Run with
// `node --test packages/shared/`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync, chmodSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseUsage, parseReset, reading, eventReading, streamReading, isNewer, tabRow } from "./fuel-meter.mjs";
import { decide } from "../../skills/first-mate/run-voyage/scripts/fuel-gate.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const METER = join(HERE, "fuel-meter.mjs");
const GATE = join(HERE, "..", "..", "skills", "first-mate", "run-voyage", "scripts", "fuel-gate.mjs");
const FAKE = join(HERE, "fixtures", "fake-claude.mjs");
// A real capture of the usage screen, from a seat whose plan has no five-hour window.
const WEEK_ONLY = join(HERE, "fixtures", "usage-week-only.txt");
// The same screen with a five-hour block added in the week block's shape. No seat that shows one
// has been captured yet.
const WITH_SESSION = join(HERE, "fixtures", "usage-session.txt");
// A real capture of the Usage tab from a harness that wasn't signed in (Claude Code 2.1.351): the
// session's cost and the plugin footprint, and no plan usage. The plugin's name is a stand-in.
const SIGNED_OUT = join(HERE, "fixtures", "usage-signed-out.txt");
// The screen during a usage promotion, which adds a suffix to the window headings.
const PROMO = join(HERE, "fixtures", "usage-promo.txt");
const screen = (file) => readFileSync(file, "utf8");

// 23:23 on Dec 15 in Chicago, when the real capture was made.
const CAPTURED = new Date("2026-12-16T05:23:00Z");
const hasTmux = spawnSync("tmux", ["-V"]).status === 0;

const scratch = () => mkdtempSync(join(tmpdir(), "fuel-meter-"));
const run = (script, args, env = {}) =>
  spawnSync(process.execPath, [script, ...args], { encoding: "utf8", env: { ...process.env, ...env }, timeout: 90_000 });

// ── Reading the usage screen ────────────────────────────────────────────────

test("the real capture reads as the week alone, with no five-hour window", () => {
  const got = parseUsage(screen(WEEK_ONLY), CAPTURED);
  assert.equal(got.session, null);
  assert.deepEqual(got.week, { used_percent: 9, resets_at: "2026-12-22T07:00:00.000Z" });
});

test("the cost block headed Session is not taken for the five-hour window", () => {
  assert.match(screen(WEEK_ONLY), /^\s*Session\s*$/m);
  assert.equal(parseUsage(screen(WEEK_ONLY), CAPTURED).session, null);
});

test("a five-hour block reads as the session window", () => {
  const got = parseUsage(screen(WITH_SESSION), CAPTURED);
  assert.deepEqual(got.session, { used_percent: 86, resets_at: "2026-12-16T09:00:00.000Z" });
  assert.deepEqual(got.week, { used_percent: 40, resets_at: "2026-12-22T07:00:00.000Z" });
});

test("a five-hour heading with no percent under it is an error, never a missing window", () => {
  const broken = screen(WITH_SESSION).replace("86% used", "");
  assert.throws(() => parseUsage(broken, CAPTURED), /Current session/);
});

test("a five-hour reset that can't be read is an error", () => {
  const broken = screen(WITH_SESSION).replace("Resets 3am (America/Chicago)", "Resets soon");
  assert.throws(() => parseUsage(broken, CAPTURED), /Current session/);
});

test("a screen with no week block is an error", () => {
  assert.throws(() => parseUsage("  Settings  Status   Config   Usage   Stats\n\n  Loading…\n", CAPTURED), /Current week \(all models\)/);
});

test("a per-model week block is never read as the whole week", () => {
  const fableOnly = screen(WEEK_ONLY).replace("Current week (all models)", "Current week (Opus)");
  assert.throws(() => parseUsage(fableOnly, CAPTURED), /Current week \(all models\)/);
});

// 09:22 on Dec 22 in Chicago.
const PROMOTED = new Date("2026-12-22T15:22:00Z");

test("headings with a suffix read as their windows", () => {
  assert.deepEqual(parseUsage(screen(PROMO), PROMOTED), {
    session: { used_percent: 11, resets_at: "2026-12-22T18:40:00.000Z" },
    week: { used_percent: 9, resets_at: "2026-12-25T04:00:00.000Z" },
  });
});

test("a five-hour heading that can't be read is an error, never a missing window", () => {
  const broken = screen(PROMO).replace("Current session · 2x", "Current session (2x)");
  assert.throws(() => parseUsage(broken, PROMOTED), /Current session/);
});

test("a per-model week with a suffix is never read as the whole week", () => {
  const perModel = screen(PROMO).replace("Current week (Fable)", "Current week (Fable) · 2x");
  assert.equal(parseUsage(perModel, PROMOTED).week.used_percent, 9);
  const fableOnly = perModel.replace("Current week (all models)", "Current week (Opus)");
  assert.throws(() => parseUsage(fableOnly, PROMOTED), /no "Current week \(all models\)" block/);
});

// ── Reset times ─────────────────────────────────────────────────────────────

test("a reset with a date reads in its own time zone", () => {
  assert.equal(parseReset("Dec 22 at 1am (America/Chicago)", CAPTURED), "2026-12-22T07:00:00.000Z");
  assert.equal(parseReset("Jul 1 at 1am (America/Chicago)", new Date("2026-06-20T12:00:00Z")), "2026-07-01T06:00:00.000Z");
});

test("a reset with only a time is its next occurrence", () => {
  assert.equal(parseReset("3am (America/Chicago)", CAPTURED), "2026-12-16T09:00:00.000Z");
  assert.equal(parseReset("10:30pm (America/Chicago)", CAPTURED), "2026-12-17T04:30:00.000Z");
});

test("a reset early in January, read in late December, is next year", () => {
  assert.equal(parseReset("Jan 2 at 9:30pm (America/Chicago)", new Date("2026-12-30T18:00:00Z")), "2027-01-03T03:30:00.000Z");
});

test("a reset on the day the clocks change reads in that day's offset", () => {
  assert.equal(parseReset("Mar 14 at 3am (America/Chicago)", new Date("2027-03-10T12:00:00Z")), "2027-03-14T08:00:00.000Z");
  assert.equal(parseReset("Nov 7 at 9am (America/Chicago)", new Date("2027-11-01T12:00:00Z")), "2027-11-07T15:00:00.000Z");
});

test("a reset with no time zone, or one that isn't a zone, is an error", () => {
  assert.throws(() => parseReset("Dec 22 at 1am", CAPTURED), /names no time zone/);
  assert.throws(() => parseReset("3am (Nowhere/Atlantis)", CAPTURED), /^Error: "Nowhere\/Atlantis" isn't a time zone$/);
  assert.throws(() => parseReset("Dec 22 at 1am (Nowhere/Atlantis)", CAPTURED), /^Error: "Nowhere\/Atlantis" isn't a time zone$/);
});

// ── The file it writes ──────────────────────────────────────────────────────

test("a reading has the shape the fuel_left tool reads", () => {
  const got = reading(screen(WITH_SESSION), CAPTURED);
  assert.deepEqual(Object.keys(got).sort(), ["read_at", "read_via", "session", "week"]);
  assert.equal(got.read_at, "2026-12-16T05:23:00.000Z");
  assert.equal(got.session.used_percent, 86);
});

test("--from-pane writes the file, and an unreadable screen writes nothing", () => {
  const dir = scratch();
  try {
    const out = join(dir, "nested", "fuel.json");
    const ok = run(METER, ["--from-pane", WITH_SESSION, "--out", out]);
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(JSON.parse(readFileSync(out, "utf8")).week.used_percent, 40);
    assert.match(ok.stdout, /86%/);

    const bad = join(dir, "bad.txt");
    writeFileSync(bad, "nothing here\n");
    const before = readFileSync(out, "utf8");
    const no = run(METER, ["--from-pane", bad, "--out", out]);
    assert.equal(no.status, 1);
    assert.match(no.stderr, /Current week/);
    assert.equal(readFileSync(out, "utf8"), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the file goes where CAPTAIN_PHIL_FUEL says when --out isn't given", () => {
  const dir = scratch();
  try {
    const out = join(dir, "fuel.json");
    const ok = run(METER, ["--from-pane", WEEK_ONLY], { CAPTAIN_PHIL_FUEL: out });
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(JSON.parse(readFileSync(out, "utf8")).session, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ── Reading a run's rate_limit_event ────────────────────────────────────────

// A real `claude -p --output-format stream-json --verbose` run on a seat with no five-hour window,
// trimmed to four lines. The event carries its own `written_at`.
const STREAM_WEEK_ONLY = join(HERE, "fixtures", "stream-week-only.jsonl");
// A real stream from a seat with both windows, trimmed to three lines. It comes from an older
// Claude Code whose event carried no time, so it's dated by the next line that has one.
const STREAM_TWO_WINDOWS = join(HERE, "fixtures", "stream-two-windows.jsonl");
const lines = (file) => screen(file).trim().split("\n").map((l) => JSON.parse(l));
const rateEvent = (file) => lines(file).find((e) => e.type === "rate_limit_event");
const withWindows = (unifiedWindows, extra = {}) => ({ type: "rate_limit_event", rate_limit_info: { status: "allowed", unifiedWindows }, ...extra });

test("an event with both windows reads as the session and the week, in percent, with ISO resets", () => {
  const got = streamReading(screen(STREAM_TWO_WINDOWS));
  assert.deepEqual(got, {
    read_at: "2026-09-25T17:03:58.712Z",
    read_via: "rate_limit_event",
    session: { used_percent: 59, resets_at: "2026-09-25T17:10:00.000Z" },
    week: { used_percent: 14, resets_at: "2026-09-29T07:00:00.000Z" },
  });
});

test("an event from a seat with no five-hour window reads as session null, dated by its written_at", () => {
  const got = streamReading(screen(STREAM_WEEK_ONLY));
  assert.deepEqual(got, {
    read_at: "2026-12-16T15:33:34.978Z",
    read_via: "rate_limit_event",
    session: null,
    week: { used_percent: 11, resets_at: "2026-12-22T07:00:00.000Z" },
  });
});

test("an event's reading has the same keys as a usage screen's", () => {
  const fromEvent = eventReading(rateEvent(STREAM_TWO_WINDOWS), "2026-09-25T17:03:58.712Z");
  assert.deepEqual(Object.keys(fromEvent).sort(), Object.keys(reading(screen(WITH_SESSION), CAPTURED)).sort());
  assert.deepEqual(Object.keys(fromEvent.session).sort(), ["resets_at", "used_percent"]);
});

test("a fraction that doesn't land on a whole percent keeps one decimal", () => {
  const got = eventReading(withWindows({ seven_day: { utilization: 0.1149, resetsAt: 1797922800 } }), "2026-12-16T15:33:34.978Z");
  assert.equal(got.week.used_percent, 11.5);
});

test("an event with no week window, or a window that can't be read, is an error", () => {
  const at = "2026-12-16T15:33:34.978Z";
  assert.throws(() => eventReading(withWindows({ five_hour: { utilization: 0.2, resetsAt: 1797922800 } }), at), /seven_day/);
  assert.throws(() => eventReading(withWindows({ seven_day: { utilization: 1.4, resetsAt: 1797922800 } }), at), /seven_day.*0 to 1/);
  assert.throws(() => eventReading(withWindows({ seven_day: { utilization: "lots", resetsAt: 1797922800 } }), at), /seven_day.*0 to 1/);
  assert.throws(() => eventReading(withWindows({ seven_day: { utilization: 0.2 }, five_hour: { resetsAt: 1797922800 } }), at), /five_hour/);
  assert.throws(() => eventReading(withWindows({ seven_day: { utilization: 0.2, resetsAt: "Friday" } }), at), /seven_day.*resetsAt/);
  assert.throws(() => eventReading({ type: "rate_limit_event", rate_limit_info: { status: "allowed", resetsAt: 1797922800 } }, at), /unifiedWindows/);
});

test("a window with no reset reads with resets_at null", () => {
  const got = eventReading(withWindows({ seven_day: { utilization: 0.2 } }), "2026-12-16T15:33:34.978Z");
  assert.deepEqual(got.week, { used_percent: 20, resets_at: null });
});

test("in a finished stream the last readable event wins", () => {
  const first = withWindows({ seven_day: { utilization: 0.1, resetsAt: 1797922800 } }, { written_at: "2026-12-16T15:00:00.000Z" });
  const second = withWindows({ seven_day: { utilization: 0.12, resetsAt: 1797922800 } }, { written_at: "2026-12-16T15:20:00.000Z" });
  const broken = withWindows({}, { written_at: "2026-12-16T15:30:00.000Z" });
  const got = streamReading([first, second, broken].map((e) => JSON.stringify(e)).join("\n"));
  assert.equal(got.week.used_percent, 12);
  assert.equal(got.read_at, "2026-12-16T15:20:00.000Z");
});

test("a stream with no readable event, or one whose event can't be dated, is an error", () => {
  assert.throws(() => streamReading('{"type":"system","subtype":"init"}\nnot json\n'), /no rate_limit_event/);
  const undated = JSON.stringify(withWindows({ seven_day: { utilization: 0.1, resetsAt: 1797922800 } }));
  assert.throws(() => streamReading(undated), /can't be dated/);
});

// ── Whichever reading is newer wins ─────────────────────────────────────────

const usageRead = (read_at) => ({ read_at, read_via: "/usage", session: null, week: { used_percent: 9, resets_at: "2026-12-22T07:00:00.000Z" } });
const eventRead = (read_at) => ({ read_at, read_via: "rate_limit_event", session: null, week: { used_percent: 11, resets_at: "2026-12-22T07:00:00.000Z" } });
const T0 = new Date("2026-12-16T15:33:34.978Z");
const plus = (minutes) => new Date(T0.getTime() + minutes * 60_000).toISOString();

test("an older event never replaces a newer /usage read", () => {
  assert.equal(isNewer(eventRead(plus(-5)), usageRead(plus(0)), T0), false);
});

test("a newer event replaces an older /usage read", () => {
  assert.equal(isNewer(eventRead(plus(0)), usageRead(plus(-5)), T0), true);
});

test("an older /usage read never replaces a newer event, and a newer one does", () => {
  assert.equal(isNewer(usageRead(plus(-5)), eventRead(plus(0)), T0), false);
  assert.equal(isNewer(usageRead(plus(0)), eventRead(plus(-5)), T0), true);
});

test("a reading dated the same as the file's is not newer", () => {
  assert.equal(isNewer(eventRead(plus(0)), usageRead(plus(0)), T0), false);
});

test("any reading replaces no file, a broken file, or one dated more than two minutes ahead of the clock", () => {
  assert.equal(isNewer(eventRead(plus(0)), null, T0), true);
  assert.equal(isNewer(eventRead(plus(0)), { read_at: "soon" }, T0), true);
  assert.equal(isNewer(eventRead(plus(0)), usageRead(plus(3)), T0), true);
  assert.equal(isNewer(eventRead(plus(0)), usageRead(plus(1)), T0), false);
});

// ── Feeding the meter a stream ──────────────────────────────────────────────

const seed = (dir, value) => {
  const out = join(dir, "fuel.json");
  writeFileSync(out, JSON.stringify(value, null, 2) + "\n");
  return out;
};
const NOW_CLOCK = (t) => ({ CAPTAIN_PHIL_FUEL_NOW: t });

test("--events <file> keeps a newer /usage read, and replaces an older one", () => {
  const dir = scratch();
  try {
    const newer = seed(dir, usageRead(plus(5)));
    const before = readFileSync(newer, "utf8");
    const kept = run(METER, ["--events", STREAM_WEEK_ONLY, "--out", newer], NOW_CLOCK(plus(6)));
    assert.equal(kept.status, 0, kept.stderr);
    assert.match(kept.stdout, /kept the newer \/usage reading/);
    assert.equal(readFileSync(newer, "utf8"), before);

    const older = seed(dir, usageRead(plus(-5)));
    const wrote = run(METER, ["--events", STREAM_WEEK_ONLY, "--out", older], NOW_CLOCK(plus(1)));
    assert.equal(wrote.status, 0, wrote.stderr);
    assert.deepEqual(JSON.parse(readFileSync(older, "utf8")), streamReading(screen(STREAM_WEEK_ONLY)));
    assert.match(wrote.stdout, /wrote .* from rate_limit_event/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a /usage read keeps a newer event reading, and replaces an older one", () => {
  const dir = scratch();
  try {
    const out = seed(dir, eventRead(plus(0)));
    const before = readFileSync(out, "utf8");
    // The /usage clock runs a minute behind the event's: inside the two minutes a reading may be
    // ahead, so the event stands. Past that it would count as future-dated and be replaced.
    const kept = run(METER, ["--from-pane", WEEK_ONLY, "--out", out], NOW_CLOCK(plus(-1)));
    assert.equal(kept.status, 0, kept.stderr);
    assert.match(kept.stdout, /kept the newer rate_limit_event reading/);
    assert.equal(readFileSync(out, "utf8"), before);

    const wrote = run(METER, ["--from-pane", WEEK_ONLY, "--out", out], NOW_CLOCK(plus(5)));
    assert.equal(wrote.status, 0, wrote.stderr);
    const got = JSON.parse(readFileSync(out, "utf8"));
    assert.equal(got.read_via, "/usage");
    assert.equal(got.read_at, plus(5));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("--events <file> with no readable event writes nothing and exits 1", () => {
  const dir = scratch();
  try {
    const bad = join(dir, "run.jsonl");
    writeFileSync(bad, '{"type":"system","subtype":"init"}\n');
    const out = join(dir, "fuel.json");
    const no = run(METER, ["--events", bad, "--out", out]);
    assert.equal(no.status, 1);
    assert.match(no.stderr, /no rate_limit_event/);
    assert.equal(existsSync(out), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("--events with a usage-screen flag is bad usage", () => {
  const no = run(METER, ["--events", STREAM_WEEK_ONLY, "--from-pane", WEEK_ONLY]);
  assert.equal(no.status, 2);
});

test("--events - reads stdin to the end: each event is weighed as it comes, a bad one is skipped", () => {
  const dir = scratch();
  try {
    const out = join(dir, "fuel.json");
    const at = plus(1);
    // The undated event is dated by the clock it arrives on, since stdin is a live stream.
    const undated = withWindows({ five_hour: { utilization: 0.3, resetsAt: 1797440000 }, seven_day: { utilization: 0.12, resetsAt: 1797922800 } });
    const input = [screen(STREAM_WEEK_ONLY).trim(), JSON.stringify(withWindows({})), "not json", JSON.stringify(undated)].join("\n") + "\n";
    const got = spawnSync(process.execPath, [METER, "--events", "-", "--out", out], { input, encoding: "utf8", env: { ...process.env, ...NOW_CLOCK(at) } });
    assert.equal(got.status, 0, got.stderr);
    assert.match(got.stderr, /seven_day/);
    const file = JSON.parse(readFileSync(out, "utf8"));
    assert.equal(file.read_at, at);
    assert.deepEqual(file.session, { used_percent: 30, resets_at: new Date(1797440000 * 1000).toISOString() });
    assert.equal(file.week.used_percent, 12);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("--events - with no readable event exits 1 and writes nothing", () => {
  const dir = scratch();
  try {
    const out = join(dir, "fuel.json");
    const got = spawnSync(process.execPath, [METER, "--events", "-", "--out", out], { input: '{"type":"result"}\n', encoding: "utf8" });
    assert.equal(got.status, 1);
    assert.equal(existsSync(out), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const waitFor = async (check, ms = 10_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const got = check();
    if (got) return got;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("timed out");
};
const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

test("a running stream keeps the file fresh: each new event is written before the stream ends", async () => {
  const dir = scratch();
  const out = join(dir, "fuel.json");
  const child = spawn(process.execPath, [METER, "--events", "-", "--out", out], { stdio: ["pipe", "pipe", "pipe"] });
  const exited = new Promise((r) => child.on("exit", r));
  try {
    const event = (used, written_at) => JSON.stringify(withWindows({ seven_day: { utilization: used, resetsAt: 1797922800 } }, { written_at })) + "\n";
    child.stdin.write(event(0.2, new Date(Date.now() - 1000).toISOString()));
    assert.equal((await waitFor(() => readJson(out))).week.used_percent, 20);
    child.stdin.write(event(0.25, new Date().toISOString()));
    assert.equal((await waitFor(() => readJson(out)?.week.used_percent === 25 && readJson(out))).week.used_percent, 25);
    child.stdin.end();
    assert.equal(await exited, 0);
  } finally {
    child.kill();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the check reads a file written from an event", () => {
  const dir = scratch();
  try {
    const out = join(dir, "fuel.json");
    assert.equal(run(METER, ["--events", STREAM_WEEK_ONLY, "--out", out]).status, 0);
    const got = run(GATE, ["--fuel", out], NOW_CLOCK(plus(3)));
    assert.equal(got.status, 0, got.stdout);
    assert.match(got.stdout, /^FILE · .*no five-hour window.*week at 11%/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ── Reading a live pane ─────────────────────────────────────────────────────

function fakeHarness(dir, mode, env = {}) {
  const bin = join(dir, "harness");
  const vars = Object.entries({ FAKE_SCREEN: WITH_SESSION, FAKE_MODE: mode, ...env }).map(([k, v]) => `${k}='${v}'`).join(" ");
  writeFileSync(bin, `#!/bin/sh\n${vars} exec '${process.execPath}' '${FAKE}' "$@"\n`);
  chmodSync(bin, 0o755);
  return bin;
}

// The tmux socket a meter run made is named after its pid. A run leaves nothing when that socket
// file is gone and no server answers on it.
const leftBehind = (pid) => {
  const name = `captain-phil-fuel-${pid}`;
  const file = join(process.env.TMUX_TMPDIR ?? "/tmp", `tmux-${process.getuid()}`, name);
  return existsSync(file) || spawnSync("tmux", ["-L", name, "ls"]).status === 0;
};

test("a live pane: closes a notice, asks for the usage screen, writes the reading", { skip: !hasTmux && "tmux isn't installed" }, () => {
  const dir = scratch();
  try {
    const out = join(dir, "fuel.json");
    const ok = run(METER, ["--harness", fakeHarness(dir, "notice"), "--cwd", dir, "--out", out]);
    assert.equal(ok.status, 0, ok.stderr);
    const got = JSON.parse(readFileSync(out, "utf8"));
    assert.equal(got.session.used_percent, 86);
    assert.equal(got.week.used_percent, 40);
    assert.equal(leftBehind(ok.pid), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a live pane asking to trust the folder is never answered, and nothing is written", { skip: !hasTmux && "tmux isn't installed" }, () => {
  const dir = scratch();
  try {
    const out = join(dir, "fuel.json");
    const no = run(METER, ["--harness", fakeHarness(dir, "trust"), "--cwd", dir, "--out", out]);
    assert.equal(no.status, 1);
    assert.match(no.stderr, /The meter never answers that/);
    assert.equal(existsSync(out), false);
    assert.equal(leftBehind(no.pid), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The settings panel's tab row as Claude Code 2.1.351 drew it on the Usage tab, escapes kept.
const REAL_ROW = "  \x1b[1mSettings  \x1b[0mStatus   Config  \x1b[1m\x1b[38;5;16m\x1b[48;5;153m Usage \x1b[0m  Stats";

test("the tab row names the tab showing by its background or reverse video", () => {
  assert.deepEqual(tabRow(REAL_ROW), { tabs: ["Settings", "Status", "Config", "Usage", "Stats"], selected: "Usage" });
  assert.equal(tabRow("  Settings \x1b[48;5;153m Status \x1b[0m  Config   Usage   Stats").selected, "Status");
  assert.equal(tabRow("  Settings  Status  \x1b[7m Config \x1b[27m  Usage   Stats").selected, "Config");
  assert.equal(tabRow("  Settings  Status   Config   Usage   Stats").selected, null);
  assert.equal(tabRow("  Current week (all models)"), null);
  assert.equal(tabRow("  Usage:                  0 input, 0 output"), null);
});

const livePane = (env) => {
  const dir = scratch();
  const out = join(dir, "fuel.json");
  const started = Date.now();
  const got = run(METER, ["--harness", fakeHarness(dir, "notice", env), "--cwd", dir, "--out", out]);
  const result = { got, took: Date.now() - started, written: existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : null };
  rmSync(dir, { recursive: true, force: true });
  return result;
};

test("a panel that opens on the Status tab is stepped right to Usage, and the reading written", { skip: !hasTmux && "tmux isn't installed" }, () => {
  const { got, written } = livePane({ FAKE_TAB: "Status" });
  assert.equal(got.status, 0, got.stderr);
  assert.equal(written.week.used_percent, 40);
  assert.equal(leftBehind(got.pid), false);
});

test("a tab row with no highlight is stepped through until the plan usage shows", { skip: !hasTmux && "tmux isn't installed" }, () => {
  const { got, written } = livePane({ FAKE_TAB: "Status", FAKE_LIT: "0" });
  assert.equal(got.status, 0, got.stderr);
  assert.equal(written.session.used_percent, 86);
});

test("a harness that says it isn't signed in stops the meter before it opens, and nothing is written", { skip: !hasTmux && "tmux isn't installed" }, () => {
  const { got, written, took } = livePane({ FAKE_AUTH: "out" });
  assert.equal(got.status, 1);
  assert.match(got.stderr, /isn't signed in to a plan in this shell/);
  assert.equal(written, null);
  assert.ok(took < 10_000, `took ${took}ms`);
});

test("a Usage tab with no plan usage on it, as a signed-out harness draws it, fails well before the timeout", { skip: !hasTmux && "tmux isn't installed" }, () => {
  const { got, written, took } = livePane({ FAKE_TAB: "Usage", FAKE_SCREEN: SIGNED_OUT });
  assert.equal(got.status, 1);
  assert.match(got.stderr, /isn't signed in to a plan in this shell/);
  assert.match(got.stderr, /Estimated cost/);
  assert.equal(written, null);
  assert.ok(took < 30_000, `took ${took}ms`);
  assert.equal(leftBehind(got.pid), false);
});

// ── The check before a card ─────────────────────────────────────────────────

// Every time below is set from the test's own clock, and the check run as a script is handed that
// clock through CAPTAIN_PHIL_FUEL_NOW, so no test depends on the day it runs.
const NOW = new Date();
const at = (minutes) => new Date(NOW.getTime() + minutes * 60_000).toISOString();
const CLOCK = { CAPTAIN_PHIL_FUEL_NOW: NOW.toISOString() };
const SESSION_RESET = at(3.5 * 60);
const WEEK_RESET = at(6 * 24 * 60);
// A held card resumes two minutes after the reset, so it never reads the old window.
const resumes = (reset) => new Date(Date.parse(reset) + 2 * 60_000).toISOString();
const fuel = (session, week, extra = {}) => ({
  read_at: at(-5),
  session: session === null ? null : { used_percent: session, resets_at: SESSION_RESET },
  week: { used_percent: week, resets_at: WEEK_RESET },
  ...extra,
});

test("below 85% of the five-hour window, with the week clear, the card is filed", () => {
  assert.equal(decide(fuel(40, 62), NOW).verdict, "file");
  assert.equal(decide(fuel(84.9, 84.9), NOW).verdict, "file");
});

test("at 85% of the five-hour window the card is held until two minutes after the window resets", () => {
  for (const used of [85, 86, 100]) {
    const got = decide(fuel(used, 10), NOW);
    assert.equal(got.verdict, "hold");
    assert.equal(got.resumes_at, resumes(SESSION_RESET));
    assert.match(got.reason, /five-hour/);
  }
});

test("the last 15% of the week is kept, and the card waits for two minutes after the week resets", () => {
  const got = decide(fuel(10, 85), NOW);
  assert.equal(got.verdict, "hold");
  assert.equal(got.resumes_at, resumes(WEEK_RESET));
  assert.match(got.reason, /week/);
});

test("when both hold, the card resumes after the later reset", () => {
  assert.equal(decide(fuel(90, 90), NOW).resumes_at, resumes(WEEK_RESET));
});

test("a window whose reset passed over two minutes ago has turned over and reads 0%", () => {
  const turned = fuel(95, 10);
  turned.session.resets_at = at(-30);
  assert.equal(decide(turned, NOW).verdict, "file");
  turned.session.resets_at = at(-2);
  assert.equal(decide(turned, NOW).verdict, "file");
});

test("inside two minutes of a reset the window still holds, until the resume time", () => {
  const just = fuel(95, 10);
  just.session.resets_at = at(-1);
  const got = decide(just, NOW);
  assert.equal(got.verdict, "hold");
  assert.equal(got.resumes_at, at(1));
  assert.equal(decide(just, new Date(Date.parse(got.resumes_at))).verdict, "file");
});

test("a reading dated more than two minutes ahead of the clock holds the card until the meter runs again", () => {
  const ahead = decide(fuel(10, 10, { read_at: at(3) }), NOW);
  assert.equal(ahead.verdict, "hold");
  assert.equal(ahead.resumes_at, null);
  assert.match(ahead.reason, /3 minutes ahead of the clock/);
  assert.match(decide(fuel(10, 10, { read_at: at(24 * 60) }), NOW).reason, /1440 minutes ahead of the clock/);
  assert.equal(decide(fuel(10, 10, { read_at: at(2) }), NOW).verdict, "file");
});

test("the age limits compare the reading's real age, not the age rounded to a minute", () => {
  const ahead = decide(fuel(10, 10, { read_at: at(2.4) }), NOW);
  assert.equal(ahead.verdict, "hold");
  assert.match(ahead.reason, /2\.4 minutes ahead of the clock/);
  const old = decide(fuel(10, 10, { read_at: at(-30.4) }), NOW);
  assert.equal(old.stale, true);
  assert.match(old.reason, /stale reading 30\.4 minutes old/);
  assert.equal(decide(fuel(10, 10, { read_at: at(-30) }), NOW).stale, false);
  assert.equal(decide(fuel(10, 10, { read_at: at(-360.4) }), NOW).road.total, 1);
  assert.equal(decide(fuel(10, 10, { read_at: at(-360) }), NOW).road.total, undefined);
});

test("a reading slightly ahead of the clock says how far ahead it is", () => {
  const got = decide(fuel(10, 10, { read_at: at(1) }), NOW);
  assert.equal(got.verdict, "file");
  assert.match(got.reason, /reading dated 1 minute ahead of the clock$/);
  assert.doesNotMatch(got.reason, /0 minutes old/);
  assert.match(decide(fuel(10, 10, { read_at: at(1.5) }), NOW).reason, /reading dated 1\.5 minutes ahead of the clock$/);
  assert.match(decide(fuel(10, 10), NOW).reason, /reading 5 minutes old$/);
});

test("a seat with no five-hour window is judged on the week alone", () => {
  assert.equal(decide(fuel(null, 40), NOW).verdict, "file");
  assert.equal(decide(fuel(null, 90), NOW).verdict, "hold");
  assert.match(decide(fuel(null, 40), NOW).reason, /no five-hour window/);
});

// ── How wide the road is ───────────────────────────────────────────────────

// SESSION_RESET is 3.5 hours off, so 30% of the five-hour window is gone.
test("a window spent no faster than it passes keeps the road open: 2 heavy lanes, 4 light", () => {
  for (const used of [0, 30, 45]) assert.deepEqual(decide(fuel(used, 10), NOW).road, { heavy: 2, light: 4, why: "on pace, 30% of the window gone" });
});

test("a window spent faster than it passes narrows the road to 1 heavy lane, 2 light", () => {
  assert.deepEqual(decide(fuel(46, 10), NOW).road, { heavy: 1, light: 2, why: "ahead of pace, 30% of the window gone" });
  // An hour in, a third of the window already spent: the wall a crew hit in its first hour.
  const hourIn = fuel(36, 10, { session: { used_percent: 36, resets_at: at(4 * 60) } });
  assert.match(decide(hourIn, NOW).road.why, /^ahead of pace, 20% of the window gone/);
});

test("at 60% of the five-hour window the road narrows whatever the pace", () => {
  const late = fuel(60, 10, { session: { used_percent: 60, resets_at: at(10) } });
  assert.deepEqual(decide(late, NOW).road, { heavy: 1, light: 2, why: "at or past 60%, 97% of the window gone" });
});

test("a seat with no five-hour window, or no reset time, keeps the road open", () => {
  assert.equal(decide(fuel(null, 40), NOW).road.heavy, 2);
  assert.match(decide(fuel(10, 10, { session: { used_percent: 10, resets_at: null } }), NOW).road.why, /no reset time/);
});

test("a reading 30 minutes to 6 hours old is the fallback: it files on the narrow road and says it's stale", () => {
  // The night the meter stuck: the last reading was 90 minutes old, at 9% and 30%.
  const got = decide(fuel(9, 30, { read_at: at(-90) }), NOW);
  assert.equal(got.verdict, "file");
  assert.equal(got.stale, true);
  assert.match(got.reason, /^five-hour window at 9%, week at 30%, stale reading 90 minutes old, past the 30-minute limit, used as the fallback for up to 6 hours; run the meter again$/);
  assert.deepEqual(got.road, { heavy: 1, light: 2, why: "stale reading" });
});

test("a stale reading past a line still holds, and says it's stale", () => {
  const got = decide(fuel(86, 30, { read_at: at(-90) }), NOW);
  assert.equal(got.verdict, "hold");
  assert.equal(got.resumes_at, resumes(SESSION_RESET));
  assert.match(got.reason, /five-hour window is at 86%.*; stale reading 90 minutes old/);
});

test("a stale reading whose window has turned over reads that window as 0%", () => {
  const turned = fuel(86, 30, { read_at: at(-5 * 60), session: { used_percent: 86, resets_at: at(-10) } });
  assert.equal(decide(turned, NOW).verdict, "file");
});

test("a reading older than 6 hours still files, on one lane in all, rather than stopping the voyage", () => {
  // The evening the meter stopped: the last reading was over 4 hours old and still aging.
  const got = decide(fuel(10, 10, { read_at: at(-7 * 60) }), NOW);
  assert.equal(got.verdict, "file");
  assert.equal(got.stale, true);
  assert.match(got.reason, /stale reading 420 minutes old, past the 6-hour fallback, so one lane in all; run the meter again$/);
  assert.deepEqual(got.road, { heavy: 1, light: 1, total: 1, why: "no reading in 6 hours" });
});

test("a reading older than 6 hours past a line still holds", () => {
  const got = decide(fuel(10, 90, { read_at: at(-7 * 60) }), NOW);
  assert.equal(got.verdict, "hold");
  assert.match(got.reason, /the week is at 90%.*; stale reading 420 minutes old, past the 6-hour fallback; run the meter again$/);
  assert.doesNotMatch(got.reason, /lane/, "a held card's line never names a road");
});

test("the check prints one lane in all for a reading past 6 hours", () => {
  const dir = scratch();
  try {
    const file = join(dir, "fuel.json");
    writeFileSync(file, JSON.stringify(fuel(10, 10, { read_at: at(-7 * 60) })));
    const got = run(GATE, ["--fuel", file], CLOCK);
    assert.equal(got.status, 0, got.stderr);
    assert.match(got.stdout, /^FILE · .* · road: 1 lane in all, heavy or light \(no reading in 6 hours\)$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a malformed reading holds the card", () => {
  for (const bad of [{}, fuel(10, 10, { week: null }), fuel(10, "lots"), fuel(120, 10), fuel(10, 10, { read_at: "soon" })]) {
    const got = decide(bad, NOW);
    assert.equal(got.verdict, "hold", JSON.stringify(bad));
    assert.equal(got.resumes_at, null);
  }
});

// ── The dry run on a meter file ─────────────────────────────────────────────

test("a meter at 86% makes the check hold the card and name when it resumes", () => {
  const dir = scratch();
  try {
    const file = join(dir, "fuel.json");
    writeFileSync(file, JSON.stringify(fuel(86, 40)));
    const got = run(GATE, ["--fuel", file], CLOCK);
    assert.equal(got.status, 1, got.stderr);
    assert.match(got.stdout, /^HOLD · /);
    assert.match(got.stdout, /86%/);
    assert.match(got.stdout, new RegExp(`resumes ${resumes(SESSION_RESET)}`));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the check runs on the clock CAPTAIN_PHIL_FUEL_NOW names, and refuses one that isn't a time", () => {
  const dir = scratch();
  try {
    const file = join(dir, "fuel.json");
    writeFileSync(file, JSON.stringify(fuel(86, 40)));
    const later = run(GATE, ["--fuel", file], { CAPTAIN_PHIL_FUEL_NOW: at(3.5 * 60 + 2) });
    assert.equal(later.status, 0, later.stderr);
    assert.match(later.stdout, /^FILE · five-hour window at 0%, week at 40%, stale reading 217 minutes old/);
    assert.match(later.stdout, /road: 1 heavy lane, 2 light \(stale reading\)$/m);
    const bad = run(GATE, ["--fuel", file], { CAPTAIN_PHIL_FUEL_NOW: "tonight" });
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /CAPTAIN_PHIL_FUEL_NOW/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a meter below the line lets the check file the card", () => {
  const dir = scratch();
  try {
    const file = join(dir, "fuel.json");
    writeFileSync(file, JSON.stringify({ ...fuel(40, 40), session: { used_percent: 40, resets_at: null }, week: { used_percent: 40, resets_at: null } }));
    const got = run(GATE, [], { ...CLOCK, CAPTAIN_PHIL_FUEL: file });
    assert.equal(got.status, 0, got.stderr);
    assert.match(got.stdout, /^FILE · .* · road: 2 heavy lanes, 4 light \(no reset time to pace against\)$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("no meter file holds the card and says the meter hasn't run", () => {
  const dir = scratch();
  try {
    const got = run(GATE, ["--fuel", join(dir, "missing.json")]);
    assert.equal(got.status, 1);
    assert.match(got.stdout, /^HOLD · .*hasn't run/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the meter's own file passes the check that reads it", () => {
  const dir = scratch();
  try {
    const out = join(dir, "fuel.json");
    assert.equal(run(METER, ["--from-pane", WITH_SESSION, "--out", out]).status, 0);
    const got = run(GATE, ["--fuel", out]);
    assert.equal(got.status, 1);
    assert.match(got.stdout, /^HOLD · .*86%/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ── One limit for the meter and the check ───────────────────────────────────

// The check holds a reading dated too far ahead of the clock until the meter reads again, and the
// meter replaces a file dated too far ahead. If the two disagree on how far is too far, a reading
// between their limits is held by the check and kept by the meter, every round, until the clock
// catches up with it.
const EVENT_AT = Date.parse("2026-12-16T15:33:34.978Z");
const AFTER_EVENT = { CAPTAIN_PHIL_FUEL_NOW: new Date(EVENT_AT + 60_000).toISOString() };
const ahead = (minutes) => new Date(EVENT_AT + 60_000 + minutes * 60_000).toISOString();

test("a file dated ahead of the clock is never held by the check and kept by the meter", () => {
  const now = new Date(EVENT_AT + 60_000);
  for (const lead of [0.5, 1, 1.5, 1.99, 2, 2.01, 2.5, 3, 30, 24 * 60]) {
    const file = usageRead(ahead(lead));
    const held = /ahead of the clock/.test(decide(file, now).reason) && decide(file, now).verdict === "hold";
    const replaced = isNewer(eventRead(new Date(EVENT_AT).toISOString()), file, now);
    assert.equal(replaced, held, `a file ${lead} minutes ahead: the check ${held ? "holds" : "files"} it, and the meter ${replaced ? "replaces" : "keeps"} it`);
  }
});

test("a file dated ahead of the clock files within two rounds of check then meter", () => {
  for (const lead of [0.5, 1.5, 1.99, 2.01, 2.5, 30, 24 * 60]) {
    const dir = scratch();
    try {
      const out = seed(dir, usageRead(ahead(lead)));
      const rounds = [];
      for (let round = 1; round <= 3; round++) {
        const gate = run(GATE, ["--fuel", out], AFTER_EVENT);
        rounds.push(gate.stdout.trim());
        if (gate.status === 0) break;
        const meter = run(METER, ["--events", STREAM_WEEK_ONLY, "--out", out], AFTER_EVENT);
        assert.equal(meter.status, 0, meter.stderr);
      }
      assert.ok(rounds.length <= 2 && rounds.at(-1).startsWith("FILE · "), `a file ${lead} minutes ahead, round by round:\n  ${rounds.join("\n  ")}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("the meter and the check refuse a clock that isn't a time with the same line", () => {
  const dir = scratch();
  try {
    const file = seed(dir, usageRead(ahead(0)));
    const bad = { CAPTAIN_PHIL_FUEL_NOW: 'noon "ish"' };
    const gate = run(GATE, ["--fuel", file], bad);
    const meter = run(METER, ["--events", STREAM_WEEK_ONLY, "--out", file], bad);
    assert.equal(gate.status, 2);
    assert.equal(meter.status, 2);
    assert.match(gate.stderr, /CAPTAIN_PHIL_FUEL_NOW/);
    assert.equal(meter.stderr, gate.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
