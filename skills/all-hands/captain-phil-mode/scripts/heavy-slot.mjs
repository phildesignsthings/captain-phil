#!/usr/bin/env node
// Two slots per machine for heavy test steps, so a crew working in parallel never runs more than
// two of them at once. A hand takes a slot before the step and releases it after.
//
//   heavy-slot.mjs take <card> [--wait <seconds>]
//   heavy-slot.mjs release <card>
//   heavy-slot.mjs status
//
// The slots are folders under CAPTAIN_PHIL_HEAVY_SLOTS, else ~/.config/captain-phil/heavy-slots,
// each with an owner file naming the card and the time it took the slot. The rules:
//
//   - take waits for a free slot, up to --wait seconds (540 unless given), then names the holders
//     and exits 1. The wait is bounded because a shell call times out: run take again.
//   - A card that already holds a slot gets that one back, with its time renewed.
//   - A slot older than 3 hours is stale, its holder gone, and the next taker takes it over.
//   - No card outranks another.
//   - The slots are changed under one lock. A lock whose process has exited is broken at once, and
//     any lock after 30 seconds. take waits for the lock until its --wait runs out, and always at
//     least 2 seconds, then says the lock is held. release waits until it gets the lock.
//
// Exits 0 when done, 1 when no slot or the lock didn't come free in time, 2 on bad usage.
import { mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { userInfo } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const SLOTS = [1, 2];
const STALE_HOURS = 3;
const DEFAULT_WAIT_SECONDS = 540;
const POLL_MS = 1000;
// The lock is held for a few file operations, so one this old was left by a killed process.
const LOCK_STALE_MS = 30_000;
// Long enough to outlast a live holder, so --wait 0 still gets a free slot behind one.
const LOCK_GRACE_MS = 2000;
const LOCK_HELD = Symbol("lock held");

// The account's own home, not $HOME: a tool shell can be given a HOME of its own, and each hand
// would then count its own slots.
function slotsDir(env) {
  const home = userInfo().homedir;
  const set = env.CAPTAIN_PHIL_HEAVY_SLOTS;
  return set ? resolve(set.replace(/^~(?=\/)/, home)) : join(home, ".config", "captain-phil", "heavy-slots");
}

// Every read-then-write of the slots runs under one lock, so two takers can't both claim a free
// or stale slot, and one card can't get two. Returns LOCK_HELD where the lock is still taken at
// `until`.
async function locked(dir, work, until = Infinity) {
  const lock = join(dir, "lock");
  mkdirSync(dir, { recursive: true });
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      breakStale(lock);
      if (Date.now() >= until) return LOCK_HELD;
      await sleep(20);
    }
  }
  try {
    writeFileSync(join(lock, "pid"), String(process.pid));
    return work();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

// The pid a lock names, or null where its pid file can't be read or holds none.
function lockPid(lock) {
  try {
    const text = readFileSync(join(lock, "pid"), "utf8").trim();
    return /^[1-9]\d*$/.test(text) ? Number(text) : null;
  } catch {
    return null;
  }
}

// Signal 0 sends nothing. Only ESRCH says there is no such process: EPERM means it's alive.
function exited(pid) {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return error.code === "ESRCH";
  }
}

// The holder may release and another taker lock between reading the pid and finding it gone, so
// the time and pid are read again, and must both be unchanged.
function abandoned(lock, mtimeMs) {
  const pid = lockPid(lock);
  if (pid === null || !exited(pid)) return false;
  return statSync(lock).mtimeMs === mtimeMs && lockPid(lock) === pid;
}

// The grave is named from the stale lock's own time, and is never empty, so a second breaker
// working from the same reading can't move the replacement lock. Only a lock with no pid gets a
// file first: writing into one that has a pid would change its time, and so the grave's name.
function breakStale(lock) {
  try {
    const { mtimeMs } = statSync(lock);
    if (Date.now() - mtimeMs <= LOCK_STALE_MS && !abandoned(lock, mtimeMs)) return;
    if (lockPid(lock) === null) writeFileSync(join(lock, "broken"), "");
    renameSync(lock, `${lock}-stale-${mtimeMs}`);
  } catch (error) {
    if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes(error.code)) throw error;
  }
}

const slotPath = (dir, n) => join(dir, String(n));

// { card, at } for a held slot, or null for a free one. A slot with no readable owner file is held
// by nobody known, since the folder's own time.
function holder(dir, n) {
  let made;
  try {
    made = statSync(slotPath(dir, n)).mtime;
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  try {
    const { card, at } = JSON.parse(readFileSync(join(slotPath(dir, n), "owner.json"), "utf8"));
    if (typeof card === "string" && !Number.isNaN(Date.parse(at))) return { card, at };
  } catch {}
  return { card: "an unknown card", at: made.toISOString() };
}

function claim(dir, n, card) {
  mkdirSync(slotPath(dir, n), { recursive: true });
  writeFileSync(join(slotPath(dir, n), "owner.json"), JSON.stringify({ card, at: new Date().toISOString() }));
}

// The lines to print once `card` has a slot, or null where both are held by others.
function tryTake(dir, card) {
  const held = SLOTS.map((n) => ({ n, owner: holder(dir, n) }));
  const own = held.find((s) => s.owner?.card === card);
  if (own) {
    claim(dir, own.n, card);
    return [`TAKEN · slot ${own.n} · ${card} already held it`];
  }
  const free = held.find((s) => !s.owner);
  if (free) {
    claim(dir, free.n, card);
    return [`TAKEN · slot ${free.n} · ${card}`];
  }
  const stale = held.find((s) => Date.now() - Date.parse(s.owner.at) > STALE_HOURS * 3_600_000);
  if (!stale) return null;
  claim(dir, stale.n, card);
  return [
    `TOOK OVER · slot ${stale.n} from ${stale.owner.card}, held since ${stale.owner.at}, past ${STALE_HOURS} hours`,
    `TAKEN · slot ${stale.n} · ${card}`,
  ];
}

const describe = (dir, sep = " ") =>
  SLOTS.map((n) => {
    const owner = holder(dir, n);
    return `slot ${n}${sep}${owner ? `${owner.card} since ${owner.at}` : "free"}`;
  });

async function take(dir, card, waitSeconds) {
  const deadline = Date.now() + waitSeconds * 1000;
  for (;;) {
    const got = await locked(dir, () => tryTake(dir, card), Math.max(deadline, Date.now() + LOCK_GRACE_MS));
    if (got === LOCK_HELD) {
      console.log("BUSY · the slot lock is held by another process · run take again");
      return 1;
    }
    if (got) {
      console.log(got.join("\n"));
      return 0;
    }
    const left = deadline - Date.now();
    if (left <= 0) break;
    await sleep(Math.min(POLL_MS, left));
  }
  console.log(`BUSY · both heavy slots are held: ${describe(dir).join(", ")} · run take again`);
  return 1;
}

async function release(dir, card) {
  const freed = await locked(dir, () => {
    const mine = SLOTS.filter((n) => holder(dir, n)?.card === card);
    for (const n of mine) rmSync(slotPath(dir, n), { recursive: true, force: true });
    return mine;
  });
  console.log(freed.length ? freed.map((n) => `RELEASED · slot ${n} · ${card}`).join("\n") : `${card} holds no slot`);
  return 0;
}

async function main(argv, env = process.env) {
  const [command, card, flag, value] = argv;
  const dir = slotsDir(env);
  const named = Boolean(card) && !card.startsWith("--");
  if (command === "status" && argv.length === 1) {
    console.log(describe(dir, " · ").join("\n"));
    return 0;
  }
  if (command === "release" && named && argv.length === 2) return release(dir, card);
  if (command === "take" && named) {
    if (argv.length === 2) return take(dir, card, DEFAULT_WAIT_SECONDS);
    if (argv.length === 4 && flag === "--wait" && /^\d+(\.\d+)?$/.test(value)) return take(dir, card, Number(value));
  }
  console.error("usage: heavy-slot.mjs take <card> [--wait <seconds>] | release <card> | status");
  return 2;
}

const entry = process.argv[1] ? realpathSync(process.argv[1]) : null;
if (entry && entry === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = await main(process.argv.slice(2));
