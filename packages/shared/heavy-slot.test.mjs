// Tests for the two slots a hand takes before a heavy test step. Run with
// `node --test packages/shared/`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, symlinkSync, rmSync, readdirSync, utimesSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, "..", "..", "skills", "all-hands", "captain-phil-mode", "scripts", "heavy-slot.mjs");

function slots(t) {
  const dir = mkdtempSync(join(tmpdir(), "heavy-slot-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { ...process.env, CAPTAIN_PHIL_HEAVY_SLOTS: join(dir, "slots") };
  const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", env, timeout: 30_000 });
  const start = (...args) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], { env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    return new Promise((done) => child.on("close", (status) => done({ status, stdout: out })));
  };
  // A slot whose holder took it `hours` ago.
  const age = (n, card, hours) => {
    mkdirSync(join(dir, "slots", String(n)), { recursive: true });
    const at = new Date(Date.now() - hours * 3_600_000).toISOString();
    writeFileSync(join(dir, "slots", String(n), "owner.json"), JSON.stringify({ card, at }));
  };
  const owner = (n) => JSON.parse(readFileSync(join(dir, "slots", String(n), "owner.json"), "utf8")).card;
  return { dir, env, run, start, age, owner };
}

test("two takers get the slots, and a third waits, names the holders and exits 1", (t) => {
  const { run } = slots(t);
  assert.match(run("take", "t_1").stdout, /^TAKEN · slot 1 · t_1/);
  assert.match(run("take", "t_2").stdout, /^TAKEN · slot 2 · t_2/);
  const began = Date.now();
  const third = run("take", "t_3", "--wait", "1");
  assert.equal(third.status, 1, third.stderr);
  assert.ok(Date.now() - began >= 1000, "it waited");
  assert.match(third.stdout, /^BUSY · .*slot 1 t_1 since .*slot 2 t_2 since .*run take again/);
  const status = run("status");
  assert.equal(status.status, 0);
  assert.match(status.stdout, /slot 1 · t_1 since .*\nslot 2 · t_2 since /);
});

test("a waiting third gets the slot when one is released", async (t) => {
  const { run, start, owner } = slots(t);
  run("take", "t_1");
  run("take", "t_2");
  const third = start("take", "t_3", "--wait", "20");
  await new Promise((done) => setTimeout(done, 500));
  assert.equal(run("release", "t_1").status, 0);
  const got = await third;
  assert.equal(got.status, 0);
  assert.match(got.stdout, /^TAKEN · slot 1 · t_3/);
  assert.equal(owner(1), "t_3");
});

test("a card that already holds a slot gets it back, never a second one", (t) => {
  const { run, age } = slots(t);
  age(2, "t_1", 1);
  const again = run("take", "t_1", "--wait", "0");
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /^TAKEN · slot 2 · t_1 already held it/);
  assert.match(run("status").stdout, /slot 1 · free\nslot 2 · t_1 since /);
});

test("a slot older than 3 hours is taken over, saying whose it was", (t) => {
  const { run, age, owner } = slots(t);
  age(1, "t_old", 3.1);
  age(2, "t_new", 2.9);
  const got = run("take", "t_1", "--wait", "0");
  assert.equal(got.status, 0, got.stderr);
  assert.match(got.stdout, /^TOOK OVER · slot 1 from t_old, .*\nTAKEN · slot 1 · t_1/);
  assert.equal(owner(1), "t_1");
  assert.equal(run("take", "t_2", "--wait", "0").status, 1);
});

test("of many takers at once, only one takes over a stale slot", async (t) => {
  const { start, age } = slots(t);
  age(1, "t_old", 4);
  age(2, "t_new", 1);
  const got = await Promise.all(["a", "b", "c", "d", "e", "f"].map((card) => start("take", card, "--wait", "0")));
  assert.deepEqual(got.map((g) => g.status).sort(), [0, 1, 1, 1, 1, 1]);
});

test("release frees only that card's slot, and releasing with none is no error", (t) => {
  const { run } = slots(t);
  run("take", "t_1");
  const other = run("release", "t_2");
  assert.equal(other.status, 0, other.stderr);
  assert.match(other.stdout, /^t_2 holds no slot/);
  assert.match(run("status").stdout, /slot 1 · t_1 since /);
  assert.match(run("release", "t_1").stdout, /^RELEASED · slot 1 · t_1/);
  assert.match(run("status").stdout, /slot 1 · free/);
});

test("bad usage exits 2", (t) => {
  const { run } = slots(t);
  for (const args of [[], ["take"], ["release"], ["grab", "t_1"], ["take", "t_1", "--wait"], ["take", "t_1", "--wait", "-1"], ["take", "t_1", "--wait", "soon"], ["release", "t_1", "--wait", "1"], ["status", "t_1"]]) {
    const got = run(...args);
    assert.equal(got.status, 2, args.join(" "));
    assert.match(got.stderr, /^usage: heavy-slot\.mjs/);
  }
});

test("a lock left by a process that has exited is broken at once", (t) => {
  const { dir, run, owner } = slots(t);
  const gone = spawnSync(process.execPath, ["-e", ""]).pid;
  mkdirSync(join(dir, "slots", "lock"), { recursive: true });
  writeFileSync(join(dir, "slots", "lock", "pid"), String(gone));
  const began = Date.now();
  const got = run("take", "t_1", "--wait", "0");
  assert.ok(Date.now() - began < 10_000, `it took ${Date.now() - began} ms`);
  assert.equal(got.status, 0, got.stderr);
  assert.match(got.stdout, /^TAKEN · slot 1 · t_1/);
  assert.equal(owner(1), "t_1");
});

test("a held lock doesn't keep take waiting long past its --wait", (t) => {
  const { dir, run } = slots(t);
  mkdirSync(join(dir, "slots", "lock"), { recursive: true });
  const began = Date.now();
  const got = run("take", "t_1", "--wait", "0");
  assert.ok(Date.now() - began < 10_000, `it took ${Date.now() - began} ms`);
  assert.equal(got.status, 1, got.stderr);
  assert.match(got.stdout, /^BUSY · the slot lock is held.* · run take again\n$/);
});

test("a broken lock that named no process leaves a grave no later break can replace", (t) => {
  const { dir, run } = slots(t);
  const lock = join(dir, "slots", "lock");
  mkdirSync(lock, { recursive: true });
  const old = new Date(Date.now() - 60_000);
  utimesSync(lock, old, old);
  assert.equal(run("take", "t_1", "--wait", "0").status, 0);
  const graves = readdirSync(join(dir, "slots")).filter((name) => name.startsWith("lock-stale-"));
  assert.equal(graves.length, 1);
  assert.notDeepEqual(readdirSync(join(dir, "slots", graves[0])), []);
});

test("it runs through a symlinked skill folder", (t) => {
  const { dir, env } = slots(t);
  const link = join(dir, "linked");
  symlinkSync(dirname(SCRIPT), link);
  const got = spawnSync(process.execPath, [join(link, "heavy-slot.mjs"), "status"], { encoding: "utf8", env });
  assert.match(got.stdout, /slot 1 · free/);
});
