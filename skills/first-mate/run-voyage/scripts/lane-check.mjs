#!/usr/bin/env node
// The lane check run-voyage makes before it files or wakes a leg: counts the legs running across
// the whole board by weight, every gate and every first mate's, and says FILE or HOLD against the
// road's width from the fuel check.
//
//   lane-check.mjs --weight heavy|light [--paper] [--board <file>|-] [--fuel <file>] [--first-mate <name>]
//
// The board is a JSON list of cards with id, title, assignee and status, and body where it has
// one, as `hermes kanban list --json` prints it (references/harness/hermes.md has the read a
// dispatched card makes). `{ "tasks": [...] }` from a list tool reads too. With no --board, or
// `--board -`, it reads stdin. The rules:
//
//   - A card holds a lane while it's running or in review: a leg's review stays in its lane.
//   - A card's weight is the tag that starts its title, [heavy] or [light], else the brief's
//     **Weight:** line. An untagged card counts as heavy and is named so, because a card nobody
//     weighed must never free a lane.
//   - With --paper, for a leg that draws in Paper, the leg is held while any live card holds Paper,
//     because the app is one shared desktop process. A [paper] tag among the title's tags or
//     **Paper:** yes in the brief holds it. Otherwise **Paper:** no doesn't. Otherwise the card holds
//     when the brief's **Hand:** line says designer or the assignee is designer. Failing both, it
//     doesn't when the line names the navigator, builder, reviewer or scribe. A card with neither a
//     Hand line nor a Paper tag or mark holds too, unless it's running and assigned to the
//     navigator, builder or scribe: review moves a card off its designer.
//   - The first mate's own cards route and hold no lane (assignee `first-mate`, or --first-mate).
//   - The road comes from fuel-gate.mjs: 2 heavy lanes and 4 light, 1 and 2 at 60% of the
//     five-hour window or ahead of pace. A fuel HOLD prints as it is.
//   - Where the road is one lane in all, every live leg counts against it, whatever its weight.
//   - A board that can't be read holds the leg, and so does one with an entry that isn't a card.
//
// Prints one line. Exits 0 on FILE, 1 on HOLD, 2 on bad usage.
import { readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { check, fuelPath, lanesLine } from "./fuel-gate.mjs";
import { fuelNow } from "./fuel-clock.mjs";

export const WEIGHTS = ["heavy", "light"];
export const HELD_REASON = "waiting for a lane";
const LIVE = new Set(["running", "review"]);
const TITLE_TAG = /^\s*\[(heavy|light)\]/i;
const BODY_LINE = /\*\*Weight:\*\*\s*(heavy|light)/i;
const PAPER_TAG = /^\s*(?:\[[^\]]*\]\s*)*\[paper\]/i;
const PAPER_YES = /\*\*Paper:\*\*\s*yes\b/i;
const PAPER_NO = /\*\*Paper:\*\*\s*no\b/i;
const HAND_LINE = /\*\*Hand:\*\*\s*(designer|navigator|builder|reviewer|scribe)\b/i;
const NOT_DESIGNER = new Set(["navigator", "builder", "scribe"]);

// A card's weight, and whether anyone tagged it.
export function weightOf(card) {
  const found = TITLE_TAG.exec(card.title ?? "") ?? BODY_LINE.exec(card.body ?? "");
  return found ? { weight: found[1].toLowerCase(), tagged: true } : { weight: "heavy", tagged: false };
}

// A card that may be a designer's leg holds Paper, because it must never free the app.
function holdsPaper(card) {
  const body = card.body ?? "";
  if (PAPER_TAG.test(card.title ?? "") || PAPER_YES.test(body)) return true;
  if (PAPER_NO.test(body)) return false;
  const hand = HAND_LINE.exec(body)?.[1].toLowerCase();
  if (hand === "designer" || card.assignee === "designer") return true;
  if (hand) return false;
  return !(card.status === "running" && NOT_DESIGNER.has(card.assignee));
}

const live = (cards, firstMate) => cards.filter((c) => LIVE.has(c.status) && c.assignee !== firstMate);

// The cards holding a lane, by weight: { heavy: [cards], light: [cards] }.
export function inUse(cards, firstMate = "first-mate") {
  const lanes = { heavy: [], light: [] };
  for (const card of live(cards, firstMate)) {
    const { weight, tagged } = weightOf(card);
    lanes[weight].push({ ...card, tagged });
  }
  return lanes;
}

const named = (cards) =>
  cards.map((c) => `${c.id} ${c.assignee ?? "nobody"}${c.tagged ? "" : ", untagged"}`).join(", ");

// The verdict for one leg of `weight`: { verdict: "file" | "hold", line }.
export function decideLane(weight, cards, fuel, firstMate = "first-mate", paper = false) {
  if (fuel.verdict !== "file") return { verdict: "hold", line: `HOLD · ${fuel.reason} · ${fuel.resumes_at ? `resumes ${fuel.resumes_at}` : "resumes after the meter reads again"}` };
  const drawing = paper ? live(cards, firstMate).filter(holdsPaper) : [];
  if (drawing.length) {
    const holders = drawing.map((c) => `${c.id} ${c.assignee ?? "nobody"}`).join(", ");
    return { verdict: "hold", line: `HOLD · ${HELD_REASON}: Paper is in use across the board (${holders}) · ${lanesLine(fuel.road)}` };
  }
  const lanes = inUse(cards, firstMate);
  const { total } = fuel.road;
  const busy = total ? WEIGHTS.flatMap((w) => lanes[w]) : lanes[weight];
  const width = total ?? fuel.road[weight];
  const kind = total ? "" : `${weight} `;
  const shared = total ? ", heavy or light" : "";
  const who = busy.length ? ` (${named(busy)})` : "";
  const count = `${busy.length} of ${width} ${kind}${width === 1 ? "lane" : "lanes"} in use across the board${shared}${who}`;
  if (busy.length >= width) return { verdict: "hold", line: `HOLD · ${HELD_REASON}: ${count} · ${lanesLine(fuel.road)}` };
  return { verdict: "file", line: `FILE · ${weight} lane free: ${count} · ${lanesLine(fuel.road)}` };
}

// Nothing on stdin is a failed list, not an empty board: an empty board reads as `[]`.
export function readBoard(text) {
  if (!text.trim()) throw new Error("nothing came in");
  const parsed = JSON.parse(text);
  const cards = Array.isArray(parsed) ? parsed : parsed?.tasks;
  if (!Array.isArray(cards)) throw new Error("it isn't a list of cards");
  if (!cards.every((c) => c && typeof c === "object" && !Array.isArray(c))) throw new Error("an entry isn't a card");
  return cards;
}

function main(argv, env = process.env) {
  const opts = { board: "-", fuel: null, firstMate: "first-mate", weight: null, paper: false };
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (flag === "--paper") {
      opts.paper = true;
      i -= 1;
      continue;
    }
    const key = { "--weight": "weight", "--board": "board", "--fuel": "fuel", "--first-mate": "firstMate" }[flag];
    if (!key || value === undefined) return usage();
    opts[key] = value;
  }
  if (!WEIGHTS.includes(opts.weight)) return usage();
  let now;
  try {
    now = fuelNow(env);
  } catch (error) {
    console.error(error.message);
    return 2;
  }
  let cards;
  try {
    cards = readBoard(readFileSync(opts.board === "-" ? 0 : resolve(opts.board), "utf8"));
  } catch (error) {
    console.log(`HOLD · the board can't be read (${error.message}); list it again · resumes after the board reads`);
    return 1;
  }
  const fuel = check(opts.fuel ? resolve(opts.fuel) : fuelPath(env), now);
  const got = decideLane(opts.weight, cards, fuel, opts.firstMate, opts.paper);
  console.log(got.line);
  return got.verdict === "file" ? 0 : 1;
}

function usage() {
  console.error("usage: lane-check.mjs --weight heavy|light [--paper] [--board <file>|-] [--fuel <file>] [--first-mate <name>]");
  return 2;
}

const entry = process.argv[1] ? realpathSync(process.argv[1]) : null;
if (entry && entry === realpathSync(fileURLToPath(import.meta.url))) process.exit(main(process.argv.slice(2)));
