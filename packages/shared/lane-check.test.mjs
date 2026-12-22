// Tests for the lane check run-voyage makes before it files or wakes a leg. Run with
// `node --test packages/shared/`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { decide } from "../../skills/first-mate/run-voyage/scripts/fuel-gate.mjs";
import { weightOf, inUse, decideLane, readBoard } from "../../skills/first-mate/run-voyage/scripts/lane-check.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const LANES = join(HERE, "..", "..", "skills", "first-mate", "run-voyage", "scripts", "lane-check.mjs");
const NOW = new Date("2026-12-18T05:15:00Z");
// An hour into the window, so 20% of it is gone.
const reading = (used) => ({
  read_at: "2026-12-18T05:10:00Z",
  read_via: "/usage",
  session: { used_percent: used, resets_at: "2026-12-18T09:15:00Z" },
  week: { used_percent: 40, resets_at: "2026-12-22T07:00:00Z" },
});
const card = (id, assignee, title, status = "running", body = "") => ({ id, assignee, title, status, body });

// Three gates filed by three first mates, each counting only its own chain.
const crowded = [
  card("t_1", "designer", "[heavy] Leg 2 of 4: draw the empty states"),
  card("t_2", "designer", "[heavy] Leg 1 of 2: redraw the schedule board"),
  card("t_3", "builder", "Leg 3 of 5: check the build in the simulator", "running", "**Weight:** heavy"),
  card("t_4", "builder", "[heavy] Leg 2 of 3: capture the screens"),
  card("t_5", "builder", "[heavy] Leg 1 of 1: fix the loop", "review", "**Hand:** builder"),
  card("t_6", "navigator", "[light] Leg 1 of 3: map the gates"),
  card("t_7", "first-mate", "Run the schedules gate"),
  card("t_8", "designer", "[heavy] Leg 3 of 4: the error states", "done"),
];

test("a card's weight comes from its title tag, then its brief, else it counts as heavy", () => {
  assert.deepEqual(weightOf(card("a", "x", "[Light] a quick check")), { weight: "light", tagged: true });
  assert.deepEqual(weightOf(card("a", "x", "a check", "running", "**Weight:** light (a quick check)")), { weight: "light", tagged: true });
  assert.deepEqual(weightOf(card("a", "x", "a check")), { weight: "heavy", tagged: false });
});

test("every first mate's running and review cards count, its own routing cards don't", () => {
  const lanes = inUse(crowded);
  assert.deepEqual(lanes.heavy.map((c) => c.id), ["t_1", "t_2", "t_3", "t_4", "t_5"]);
  assert.deepEqual(lanes.light.map((c) => c.id), ["t_6"]);
});

test("a heavy leg is held across the whole board, with the reason and who holds the lanes", () => {
  const got = decideLane("heavy", crowded, decide(reading(30), NOW));
  assert.equal(got.verdict, "hold");
  assert.match(got.line, /^HOLD · waiting for a lane: 5 of 2 heavy lanes in use across the board \(t_1 designer, /);
  assert.match(got.line, /road: 2 heavy lanes, 4 light/);
  assert.equal(decideLane("light", crowded, decide(reading(30), NOW)).verdict, "file");
});

test("past 60% one heavy leg anywhere on the board fills the road", () => {
  const one = [card("t_1", "designer", "[heavy] draw"), card("t_9", "builder", "an untagged fix")];
  assert.equal(decideLane("heavy", one.slice(0, 1), decide(reading(30), NOW)).verdict, "file");
  const got = decideLane("heavy", one.slice(0, 1), decide(reading(62), NOW));
  assert.equal(got.verdict, "hold");
  assert.match(got.line, /1 of 1 heavy lane in use/);
  assert.match(decideLane("heavy", one, decide(reading(30), NOW)).line, /t_9 builder, untagged/);
});

test("a fuel hold prints as it is", () => {
  assert.match(decideLane("light", [], decide(reading(90), NOW)).line, /^HOLD · the five-hour window is at 90%/);
});

test("past six hours one leg of either weight fills the road", () => {
  const old = decide({ ...reading(30), read_at: "2026-12-17T22:00:00Z" }, NOW);
  const light = [card("t_1", "scribe", "[light] a line of docs")];
  const heavy = [card("t_2", "designer", "[heavy] draw")];
  for (const [weight, cards] of [["heavy", light], ["light", heavy]]) {
    const got = decideLane(weight, cards, old);
    assert.equal(got.verdict, "hold", `${weight} beside ${cards[0].title}`);
    assert.match(got.line, /^HOLD · waiting for a lane: 1 of 1 lane in use across the board, heavy or light \(t_/);
    assert.match(got.line, /road: 1 lane in all, heavy or light \(no reading in 6 hours\)$/);
  }
  const free = decideLane("heavy", [], old);
  assert.equal(free.verdict, "file");
  assert.match(free.line, /^FILE · heavy lane free: 0 of 1 lane in use across the board, heavy or light · road: 1 lane in all/);
});

test("a board with an entry that isn't a card can't be read", () => {
  const dir = mkdtempSync(join(tmpdir(), "lane-check-"));
  try {
    const fuel = join(dir, "fuel.json");
    writeFileSync(fuel, JSON.stringify(reading(30)));
    const env = { ...process.env, CAPTAIN_PHIL_FUEL_NOW: NOW.toISOString() };
    const run = spawnSync(process.execPath, [LANES, "--weight", "heavy", "--fuel", fuel], { input: "[null]", encoding: "utf8", env });
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stdout, /^HOLD · the board can't be read \(/, run.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  for (const board of ["[null]", "[1]", "[[]]", '["t_1"]', '{"tasks":[null]}', '[{"id":"t_1"},null]']) {
    assert.throws(() => readBoard(board), /isn't a card/, board);
  }
});

const PAPER_HELD = /^HOLD · waiting for a lane: Paper is in use across the board \(t_p /;

test("a leg that draws in Paper is held while any live card holds Paper", () => {
  const fuel = decide(reading(30), NOW);
  const holders = [
    card("t_p", "builder", "[light] [paper] Leg 1 of 2: draw a flow"),
    card("t_p", "builder", "[light] Leg 1 of 2: draw a flow", "review", "**Paper:** yes"),
    card("t_p", "designer", "[light] Leg 1 of 2: a board nobody marked"),
    card("t_p", "designer", "[light] [paper] Leg 1 of 2: draw", "running", "**Paper:** no"),
  ];
  for (const holder of holders) {
    const got = decideLane("heavy", [holder], fuel, undefined, true);
    assert.equal(got.verdict, "hold", `${holder.assignee} ${holder.title} ${holder.body}`);
    assert.match(got.line, PAPER_HELD);
    assert.equal(decideLane("heavy", [holder], fuel).verdict, "file", "a leg without --paper is unaffected");
  }
  const others = [
    card("t_1", "designer", "[light] a line of copy", "running", "**Paper:** no"),
    card("t_2", "builder", "[light] a fix"),
    card("t_3", "designer", "[light] [paper] draw", "done"),
    card("t_4", "first-mate", "[paper] Run the gate", "running", "**Paper:** yes"),
  ];
  assert.equal(decideLane("light", others, fuel, undefined, true).verdict, "file");
  // The weight and fuel rules still apply to a Paper leg, and the second tag leaves the weight first.
  assert.deepEqual(weightOf(card("a", "x", "[light] [paper] draw")), { weight: "light", tagged: true });
  assert.match(decideLane("heavy", crowded.slice(2, 5), decide(reading(30), NOW), undefined, true).line, /3 of 2 heavy lanes in use/);
  assert.match(decideLane("light", [], decide(reading(90), NOW), undefined, true).line, /^HOLD · the five-hour window is at 90%/);
});

test("a designer's leg holds Paper through review, when the card has moved to the reviewer", () => {
  const fuel = decide(reading(30), NOW);
  const verdict = (status, body) =>
    decideLane("heavy", [card("t_p", "reviewer", "[light] Leg 1 of 2: a board nobody marked", status, body)], fuel, undefined, true).verdict;
  assert.equal(verdict("review", "**Hand:** designer"), "hold", "designer brief in review");
  assert.equal(verdict("running", "**Hand:** designer"), "hold", "designer brief while the reviewer runs it");
  assert.equal(verdict("review", ""), "hold", "no Hand line in review");
});

test("a card with no Hand line or Paper mark is let go only while a navigator, builder or scribe runs it", () => {
  const fuel = decide(reading(30), NOW);
  const verdict = (assignee, status, body = "") =>
    decideLane("heavy", [card("t_p", assignee, "[light] a leg", status, body)], fuel, undefined, true).verdict;
  for (const assignee of ["navigator", "builder", "scribe"]) {
    assert.equal(verdict(assignee, "running"), "file", `${assignee} running`);
    assert.equal(verdict(assignee, "review"), "hold", `${assignee} in review`);
  }
  for (const assignee of ["reviewer", "another", undefined]) {
    assert.equal(verdict(assignee, "running"), "hold", `${assignee} running`);
  }
  for (const hand of ["navigator", "builder", "reviewer", "scribe"]) {
    assert.equal(verdict("reviewer", "review", `**Hand:** ${hand}`), "file", `${hand} brief`);
  }
  assert.equal(verdict("designer", "running", "**Hand:** builder"), "hold", "assigned to the designer");
});

test("the script takes --paper anywhere among its flags", () => {
  const dir = mkdtempSync(join(tmpdir(), "lane-check-"));
  try {
    const fuel = join(dir, "fuel.json");
    writeFileSync(fuel, JSON.stringify(reading(30)));
    const env = { ...process.env, CAPTAIN_PHIL_FUEL_NOW: NOW.toISOString() };
    const board = JSON.stringify([card("t_p", "builder", "[heavy] [paper] draw")]);
    const run = (args) => spawnSync(process.execPath, [LANES, ...args], { input: board, encoding: "utf8", env });
    for (const args of [["--paper", "--weight", "heavy", "--fuel", fuel], ["--weight", "heavy", "--paper", "--fuel", fuel]]) {
      const held = run(args);
      assert.equal(held.status, 1, held.stderr);
      assert.match(held.stdout, PAPER_HELD);
    }
    assert.equal(run(["--weight", "heavy", "--fuel", fuel]).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the board reads as a list or as a list tool's tasks", () => {
  assert.equal(readBoard('{"tasks":[{"id":"t_1"}]}').length, 1);
  assert.equal(readBoard("[]").length, 0);
  assert.throws(() => readBoard(""), /nothing came in/);
  assert.throws(() => readBoard('{"count":1}'));
});

test("the script reads the board from stdin and exits 0 on FILE, 1 on HOLD, 2 on bad usage", () => {
  const dir = mkdtempSync(join(tmpdir(), "lane-check-"));
  try {
    const fuel = join(dir, "fuel.json");
    writeFileSync(fuel, JSON.stringify(reading(30)));
    const run = (args, input) =>
      spawnSync(process.execPath, [LANES, ...args], { input, encoding: "utf8", env: { ...process.env, CAPTAIN_PHIL_FUEL_NOW: NOW.toISOString() } });
    const held = run(["--weight", "heavy", "--fuel", fuel], JSON.stringify(crowded));
    assert.equal(held.status, 1);
    assert.match(held.stdout, /^HOLD · waiting for a lane/);
    const free = run(["--weight", "heavy", "--fuel", fuel, "--board", "-"], JSON.stringify(crowded.slice(5)));
    assert.equal(free.status, 0);
    assert.match(free.stdout, /^FILE · heavy lane free: 0 of 2 heavy lanes in use/);
    assert.equal(run(["--weight", "heavy", "--fuel", fuel], "not json").status, 1);
    assert.equal(run(["--weight", "medium"], "[]").status, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
