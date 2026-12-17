// Tests for the clock the fuel meter and the fuel check share. Run with `node --test packages/shared/`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { MAX_AHEAD_MINUTES, tooFarAhead, fuelNow } from "../../skills/first-mate/run-voyage/scripts/fuel-clock.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = join(HERE, "..", "..", "skills", "first-mate", "run-voyage", "scripts");
const T = Date.parse("2026-12-16T15:30:00Z");
const ahead = (minutes) => T + minutes * 60_000;

// Whether a script's code (comments aside) reads CAPTAIN_PHIL_FUEL_NOW in any form: env.X, env?.X,
// env["X"], env['X'], env[`X`] or a destructured { X }. Comments may name it; code must not.
const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const readsClockItself = (text) =>
  /env\s*(?:\?\.|\.|(?:\?\.)?\[\s*["'`])\s*CAPTAIN_PHIL_FUEL_NOW/.test(text) || /CAPTAIN_PHIL_FUEL_NOW/.test(code(text));

test("a reading may be dated up to two minutes ahead of the clock", () => {
  assert.equal(MAX_AHEAD_MINUTES, 2);
  assert.equal(tooFarAhead(ahead(-30), T), false);
  assert.equal(tooFarAhead(ahead(0), T), false);
  assert.equal(tooFarAhead(ahead(2), T), false);
  assert.equal(tooFarAhead(ahead(2) + 1, T), true);
  assert.equal(tooFarAhead(ahead(24 * 60), T), true);
});

test("the clock is CAPTAIN_PHIL_FUEL_NOW when it's set, and the real one when it isn't", () => {
  assert.equal(fuelNow({ CAPTAIN_PHIL_FUEL_NOW: "2026-12-16T15:30:00Z" }).toISOString(), "2026-12-16T15:30:00.000Z");
  for (const env of [{}, { CAPTAIN_PHIL_FUEL_NOW: "" }]) {
    const before = Date.now();
    const got = fuelNow(env).getTime();
    assert.ok(got >= before && got <= Date.now());
  }
});

test("a CAPTAIN_PHIL_FUEL_NOW that isn't a time is an error that quotes it", () => {
  assert.throws(() => fuelNow({ CAPTAIN_PHIL_FUEL_NOW: 'noon "ish"' }), { message: 'CAPTAIN_PHIL_FUEL_NOW is "noon \\"ish\\"", not a time' });
});

test("the meter and the check take the limit and the clock from this one module", () => {
  for (const file of [join(SCRIPTS, "fuel-gate.mjs"), join(HERE, "fuel-meter.mjs")]) {
    const text = readFileSync(file, "utf8");
    assert.match(text, /^import \{[^}]*\btooFarAhead\b[^}]*\bfuelNow\b[^}]*\} from "[./\w-]*fuel-clock\.mjs";$/m, file);
    assert.doesNotMatch(text, /MAX_AHEAD\w*\s*=/, `${file} sets a limit of its own`);
    assert.doesNotMatch(text, /env\.CAPTAIN_PHIL_FUEL_NOW/, `${file} reads the clock itself`);
    assert.equal(readsClockItself(text), false, `${file} reads the clock itself`);
  }
});

test("the one-clock scan catches every way of reading the variable", () => {
  for (const read of [
    "const now = process.env.CAPTAIN_PHIL_FUEL_NOW;",
    "const now = process.env?.CAPTAIN_PHIL_FUEL_NOW;",
    'const now = process.env["CAPTAIN_PHIL_FUEL_NOW"];',
    "const now = process.env['CAPTAIN_PHIL_FUEL_NOW'];",
    "const now = process.env[`CAPTAIN_PHIL_FUEL_NOW`];",
    'const now = process.env?.[ "CAPTAIN_PHIL_FUEL_NOW" ];',
    "const { CAPTAIN_PHIL_FUEL_NOW: now } = process.env;",
    "const now = env['CAPTAIN_PHIL_FUEL_NOW'] /* the clock */;",
  ]) {
    assert.equal(readsClockItself(`// CAPTAIN_PHIL_FUEL_NOW stands in for the clock.\n${read}\n`), true, read);
  }
  assert.equal(readsClockItself("// CAPTAIN_PHIL_FUEL_NOW stands in for the clock.\n/* CAPTAIN_PHIL_FUEL_NOW */\nconst now = fuelNow();\n"), false);
});
