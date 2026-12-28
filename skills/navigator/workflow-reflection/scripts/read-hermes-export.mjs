#!/usr/bin/env node
// Turns a Hermes session export into the transcript files digest.mjs reads.
//
// Reads the backup export (`hermes sessions export <file>`, one session per
// line, every stored message with its own timestamp). The trace export is not
// used: its rows carry the time of the export and the exporter's working
// directory rather than the session's, and no token counts.
//
// Writes one folder per working directory, named the way digest.mjs expects
// (every character other than a letter or a digit turned into `-`), holding
// <id>.jsonl per session and <id>/subagents/<child>.jsonl per sub-agent the
// session started. digest.mjs names a Hermes digest by the whole file name, so
// that is the session id, made safe for a disk (fileStem below), and no two
// ids share it whatever their shape, even on a disk that ignores case.
//
// A session carries its token totals, not one per call, so they all go on its
// first reply. Messages a rewind or an edit removed are left out; turns a
// compaction archived are kept, because the person still typed them.
//
// Exits 0 once the files are written, 2 on bad usage, 3 when --self-test fails.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const USAGE = `usage: read-hermes-export.mjs <export.jsonl> <out dir>
       read-hermes-export.mjs --self-test`;

// A session's file name: its id, with every character other than a letter, a
// digit, `.`, `_` or `-` written as `%` and its hex code, so no two ids share
// one spelling. A disk that ignores case (the macOS default) still reads two
// ids that differ only in case as one name, so an id holding a capital gets
// `~` and a short hash of the exact id added. A name too long for one file is
// cut and gets the same hash. `~` is always written as `%7E` inside the id, so
// a hashed name never matches an unhashed one.
const STEM_BYTES = 128;
const fileStem = (id) => {
  const safe = id.replace(/[^A-Za-z0-9._-]/g, (c) => [...Buffer.from(c)].map((b) => `%${b.toString(16).toUpperCase().padStart(2, "0")}`).join(""));
  if (!/[A-Z]/.test(id) && safe.length <= STEM_BYTES) return safe;
  const hash = createHash("sha256").update(id).digest("hex").slice(0, 12);
  return `${safe.slice(0, STEM_BYTES - hash.length - 1)}~${hash}`;
};

const folderFor = (cwd) => (cwd ? cwd.replace(/[^A-Za-z0-9]/g, "-") : "no-working-directory");
const iso = (seconds) => (typeof seconds === "number" ? new Date(seconds * 1000).toISOString() : undefined);

function parseArgs(text) {
  if (typeof text !== "string") return text ?? {};
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

function textOf(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.filter((c) => c?.type === "text").map((c) => c.text ?? "").join("\n");
}

function rowsOf(s) {
  const base = { sessionId: s.id, gitBranch: s.git_branch ?? undefined };
  const rows = s.title ? [{ type: "ai-title", aiTitle: s.title }] : [];
  let usage = {
    input_tokens: s.input_tokens ?? 0,
    cache_creation_input_tokens: s.cache_write_tokens ?? 0,
    cache_read_input_tokens: s.cache_read_tokens ?? 0,
    output_tokens: s.output_tokens ?? 0,
  };
  for (const m of s.messages ?? []) {
    if (!(m.active ?? 1) && !m.compacted) continue;
    const at = { ...base, timestamp: iso(m.timestamp) ?? iso(s.started_at) };
    if (m.role === "user") {
      rows.push({ ...at, type: "user", message: { role: "user", content: m.content ?? "" } });
    } else if (m.role === "assistant") {
      const content = [];
      const text = textOf(m.content);
      if (text.trim()) content.push({ type: "text", text });
      for (const c of m.tool_calls ?? []) {
        content.push({ type: "tool_use", name: c.function?.name ?? c.name, input: parseArgs(c.function?.arguments ?? c.arguments) });
      }
      const message = { id: `${s.id}:${m.id}`, role: "assistant", model: s.model ?? "?", content };
      if (usage) message.usage = usage;
      usage = null;
      rows.push({ ...at, type: "assistant", message });
    }
  }
  return rows;
}

// Returns the files to write, keyed by their path under the out dir, and the ids
// of sub-agent sessions whose parent the export doesn't hold.
export function convert(sessions) {
  const files = new Map();
  const skipped = [];
  const mains = new Map();
  for (const s of sessions) {
    if (s.source === "subagent") continue;
    const rel = `${folderFor(s.cwd)}/${fileStem(s.id)}`;
    mains.set(s.id, rel);
    files.set(`${rel}.jsonl`, rowsOf(s));
  }
  for (const s of sessions) {
    if (s.source !== "subagent") continue;
    const parent = mains.get(s.parent_session_id);
    if (!parent) skipped.push(s.id);
    else files.set(`${parent}/subagents/${fileStem(s.id)}.jsonl`, rowsOf(s));
  }
  return { files, skipped };
}

function main(argv) {
  if (argv[0] === "--self-test") return selfTest();
  const [file, out] = argv;
  if (!file || !out || argv.length > 2) {
    console.error(USAGE);
    return 2;
  }
  const sessions = readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
  const { files, skipped } = convert(sessions);
  for (const [rel, rows] of files) {
    mkdirSync(dirname(join(out, rel)), { recursive: true });
    writeFileSync(join(out, rel), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  }
  const subs = [...files.keys()].filter((k) => k.includes("/subagents/")).length;
  console.log(`${files.size - subs} sessions and ${subs} sub-agent sessions -> ${out}`);
  if (skipped.length) console.log(`${skipped.length} sub-agent sessions left out, their parent not in the export: ${skipped.join(", ")}`);
  return 0;
}

// The tools a Hermes session loads a skill and starts sub-agents with, and the
// arguments that name them, read from the sentence in
// ../references/harness/hermes.md that names them from the Hermes docs. The
// fixture takes them from there rather than from transcripts.json, the map
// digest.mjs reads, so a wrong name in that map turns the self-test red.
function hermesCalls(here) {
  const doc = readFileSync(join(here, "..", "references", "harness", "hermes.md"), "utf8");
  const m = /`(\w+)` loads a skill named by its `(\w+)`, and `(\w+)` starts one sub-agent per entry in its `(\w+)` list/.exec(doc);
  return m && { skill: { tool: m[1], name: m[2] }, agent: { tool: m[3], batch: m[4] } };
}

// One id of each shape Hermes gives a session, all started on one day in one
// folder: CLI, TUI and desktop ids end in 6 hex, gateway ids in 8, and kanban,
// cron, background, API and imported sessions have their own shapes. Pairs
// that share a long start, or differ only in a `.` and a `-`, must still read
// as two sessions.
const ID_SHAPES = [
  "20261210_091502_a1b2c3",
  "20261210_143010_d4e5f6",
  "20261210_201233_0f9e8d",
  "20261210_091502_a1b2c3d4",
  "local-0123456789abcdef0123",
  "local-0123456789abcdef4567",
  "cron_0a1b2c3d4e5f_20261210_090000",
  "cron_0a1b2c3d4e5f_20261210_100000",
  "cron_job.1_20261210_110000",
  "cron_job-1_20261210_110000",
  "bg_091502_a1b2c3",
  "bg_a1b2c3",
  "api_1797000000_a1b2c3d4",
  "api-0123456789abcdef",
  "run_0123456789abcdef0123456789abcdef",
  "room_0123456789abcdef0123456789abcdef",
  "01234567-89ab-4cde-8f01-23456789abcd",
];

// Ids no Hermes default mints, but that a cron job's own id or an imported
// session can produce. A cron job id may hold capitals, so two ids can differ
// only in case, and a disk that ignores case (the macOS default) would give
// them one file. Ids too long for one file name, and pairs of them that differ
// only past the cut, must still read as two sessions.
const LONG = "0123456789abcdef".repeat(20);
const EDGE_IDS = [
  "cron_Job-1_20261210_110000",
  "cron_JOB-1_20261210_110000",
  "cron_a1B2_20261210_120000",
  "cron_A1b2_20261210_120000",
  `cron_${LONG}_20261210_130000`,
  `cron_${LONG}_20261210_140000`,
  `cron_${LONG.toUpperCase()}_20261210_130000`,
  `imported_${"é".repeat(120)}`,
];
const ALL_IDS = [...ID_SHAPES, ...EDGE_IDS];

// Converts a small export and digests it, then batches and tallies the
// digests, checking that every session reads as one session.
function selfTest() {
  const here = dirname(fileURLToPath(import.meta.url));
  const tools = hermesCalls(here);
  if (!tools) {
    console.error("self-test failed:\n  references/harness/hermes.md no longer names the tool that loads a skill and the one that starts sub-agents");
    return 3;
  }
  const t0 = Date.UTC(2026, 11, 10, 15) / 1000;
  const call = (name, args) => ({ function: { name, arguments: JSON.stringify(args) } });
  const msg = (id, role, content, extra = {}) => ({ id, role, content, timestamp: t0 + id, active: 1, compacted: 0, ...extra });
  const totals = (out) => ({ input_tokens: 10, output_tokens: out, cache_read_tokens: 1000, cache_write_tokens: 100 });
  const sessions = [
    {
      id: "local-8b9d8adeb7829", source: "cli", parent_session_id: null, title: "Build the cart", model: "claude-opus-5-5",
      cwd: "/work/app", git_branch: "cart", started_at: t0, ...totals(500),
      messages: [
        msg(1, "user", "early ask", { active: 0, compacted: 1 }),
        msg(2, "user", "build the cart"),
        msg(3, "assistant", "Loading the skill.", {
          tool_calls: [call(tools.skill.tool, { [tools.skill.name]: "wrap-gate" }), call(tools.agent.tool, { [tools.agent.batch]: [{ goal: "a" }, { goal: "b" }] })],
        }),
        msg(4, "tool", "{}"),
        msg(5, "user", "rewound ask", { active: 0, compacted: 0 }),
        msg(6, "assistant", "Cart built."),
        msg(7, "user", "thanks"),
      ],
    },
    {
      id: "20261210_150500_c0ffee11", source: "subagent", parent_session_id: "local-8b9d8adeb7829", title: "Subagent: a", model: "claude-opus-5-5",
      cwd: "/work/app", started_at: t0 + 300, ...totals(70),
      messages: [msg(1, "user", "a"), msg(2, "assistant", "done a")],
    },
    {
      id: "20261210_150600_d00d0001", source: "subagent", parent_session_id: "gone", title: "Subagent: orphan", model: "m",
      cwd: "/work/app", started_at: t0 + 360, ...totals(1), messages: [msg(1, "user", "x")],
    },
    {
      id: "local-feed0000aa", source: "cli", parent_session_id: "local-8b9d8adeb7829", title: "After a reset", model: "claude-opus-5-5",
      cwd: "/work/other", started_at: t0 + 86400, ...totals(30),
      messages: [msg(86400, "user", "carry on"), msg(86401, "assistant", "Carried on.")],
    },
    ...ALL_IDS.map((id, i) => ({
      id, source: "cli", parent_session_id: null, title: `Shape ${i}`, model: "claude-opus-5-5",
      cwd: "/work/shapes", started_at: t0 + 3600 + i * 60, ...totals(5),
      messages: [msg(3600 + i * 60, "user", `ask ${i}`), msg(3601 + i * 60, "assistant", `reply ${i}`)],
    })),
    ...["20261210_160000_c0ffee", "20261210_160000_c0ffe1"].map((id) => ({
      id, source: "subagent", parent_session_id: ID_SHAPES[0], title: "Subagent: shape", model: "claude-opus-5-5",
      cwd: "/work/shapes", started_at: t0 + 3700, ...totals(1), messages: [msg(3700, "user", "s")],
    })),
  ];

  const tmp = mkdtempSync(join(tmpdir(), "read-hermes-export-"));
  const failures = [];
  try {
    const exportFile = join(tmp, "export.jsonl");
    writeFileSync(exportFile, sessions.map((s) => JSON.stringify(s)).join("\n") + "\n");
    const run = (script, args) => spawnSync(process.execPath, [join(here, script), ...args], { encoding: "utf8" });
    const read = run("read-hermes-export.mjs", [exportFile, join(tmp, "transcripts")]);
    if (read.status !== 0) failures.push(`reader exited ${read.status}: ${read.stderr.trim()}`);
    if (!/left out.*d00d0001/.test(read.stdout)) failures.push("the orphan sub-agent session was not reported as left out");
    const dig = run("digest.mjs", [join(tmp, "digests"), join(tmp, "transcripts", "*"), "--harness", "hermes", "--user", "SAM"]);
    if (dig.status !== 0) failures.push(`digest exited ${dig.status}: ${dig.stderr.trim()}`);
    const files = (() => {
      try {
        return readdirSync(join(tmp, "digests")).filter((f) => f.endsWith(".md")).sort();
      } catch {
        return [];
      }
    })();
    const want = ["app__2026-12-10__local-8b9d8adeb7829.md", "other__2026-12-11__local-feed0000aa.md"];
    const others = files.filter((f) => !f.startsWith("shapes__"));
    if (JSON.stringify(others) !== JSON.stringify(want)) failures.push(`digests ${JSON.stringify(others)}, expected ${JSON.stringify(want)}`);
    const main = files.includes(want[0]) ? readFileSync(join(tmp, "digests", want[0]), "utf8") : "";
    const checks = [
      ["the title", main.includes("— Build the cart")],
      ["the branch", main.includes("branches {'cart': 5}")],
      ["the person's turns", main.includes("**SAM:** build the cart") && main.includes("**SAM:** thanks")],
      ["a compacted turn kept", main.includes("**SAM:** early ask")],
      ["a rewound turn dropped", !main.includes("rewound ask")],
      ["the last reply", main.includes("**CLAUDE:** Cart built.")],
      ["the skill load", main.includes("skills: {'wrap-gate': 1}")],
      ["one count per batch task", main.includes("subagents spawned: {'general/inherit': 2} (1 files)")],
      ["main tokens", /tokens \(main session only\):\n- claude-opus-5-5: calls 2, out 500, cache_read 1,000/.test(main)],
      ["tokens with the sub-agent", /tokens \(incl\. subagents\):\n- claude-opus-5-5: calls 3, out 570,/.test(main)],
    ];
    for (const [what, ok] of checks) if (!ok) failures.push(`main digest is missing ${what}`);

    // Every file name the reader gives, checked as a disk that ignores case
    // and caps a name at 255 bytes would see it, so a disk that keeps case
    // still catches a pair that would share one file on macOS.
    const stems = [...ALL_IDS, "20261210_160000_c0ffee", "20261210_160000_c0ffe1"].map(fileStem);
    const folded = stems.map((s) => s.toLowerCase());
    if (new Set(folded).size !== stems.length) failures.push(`${new Set(folded).size} file names, ignoring case, for ${stems.length} session ids`);
    for (const s of stems) if (Buffer.byteLength(`${s}.jsonl`) > 255) failures.push(`a file name of ${Buffer.byteLength(`${s}.jsonl`)} bytes, over the 255 a disk allows`);

    // Every id shape on one day in one folder: one digest, one index row, one
    // batch line and one tallied session each.
    const n = ALL_IDS.length;
    const shapeDigests = files.filter((f) => f.startsWith("shapes__")).map((f) => readFileSync(join(tmp, "digests", f), "utf8"));
    if (shapeDigests.length !== n) failures.push(`${shapeDigests.length} digests for ${n} sessions of different id shapes`);
    ALL_IDS.forEach((id, i) => {
      const holders = shapeDigests.filter((d) => d.includes(`**SAM:** ask ${i}\n`)).length;
      if (holders !== 1) failures.push(`session ${id} is in ${holders} digests, not 1`);
    });
    if (!shapeDigests.some((d) => d.includes("— Shape 0\n") && d.includes("(2 files)"))) {
      failures.push("two sub-agents started in one second are not both under their parent");
    }
    const index = (() => {
      try {
        return readFileSync(join(tmp, "digests", "index.tsv"), "utf8").trimEnd().split("\n").slice(1).map((l) => l.split("\t"));
      } catch {
        return [];
      }
    })();
    const shapeRows = index.filter((r) => r[0] === "shapes");
    if (shapeRows.length !== n) failures.push(`${shapeRows.length} index rows for ${n} sessions of different id shapes`);
    const keys = index.map((r) => `${r[0]}\t${r[1]}`);
    if (new Set(keys).size !== keys.length) failures.push("index.tsv names one session twice");
    const bat = run("batch.mjs", [join(tmp, "digests"), join(tmp, "batches"), "--name", "t"]);
    if (bat.status !== 0) failures.push(`batch exited ${bat.status}: ${bat.stderr.trim()}`);
    const listed = (() => {
      try {
        return readdirSync(join(tmp, "batches")).flatMap((f) => readFileSync(join(tmp, "batches", f), "utf8").trimEnd().split("\n"));
      } catch {
        return [];
      }
    })();
    if (listed.length !== files.length || new Set(listed).size !== listed.length || listed.some((f) => !files.includes(f))) {
      failures.push(`the batches list ${listed.length} digests, ${new Set(listed).size} of them different, for ${files.length} digests`);
    }
    const tal = run("tally.mjs", [join(tmp, "digests"), "--workspace", "shapes"]);
    if (!tal.stdout.startsWith(`${n} sessions by main model: {"claude-opus-5-5":${n}}`)) {
      failures.push(`tally read the id shapes as: ${tal.stdout.split("\n")[0] || tal.stderr.trim()}`);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  if (failures.length) {
    console.error(`self-test failed:\n  ${failures.join("\n  ")}`);
    return 3;
  }
  console.log("self-test ok");
  return 0;
}

// Compares REAL paths: an installed skill is reached through a symlink, so the
// typed entry path and import.meta.url only match once both are resolved.
function invokedDirectly(moduleUrl) {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(moduleUrl));
  } catch {
    return false;
  }
}

if (invokedDirectly(import.meta.url)) process.exit(main(process.argv.slice(2)));
