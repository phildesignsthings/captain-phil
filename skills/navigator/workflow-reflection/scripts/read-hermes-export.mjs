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
// session started. Each file name starts with 8 characters of the session id
// that tell sessions apart, because digest.mjs names a digest by them.
//
// A session carries its token totals, not one per call, so they all go on its
// first reply. Messages a rewind or an edit removed are left out; turns a
// compaction archived are kept, because the person still typed them.
//
// Exits 0 once the files are written, 2 on bad usage, 3 when --self-test fails.

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const USAGE = `usage: read-hermes-export.mjs <export.jsonl> <out dir>
       read-hermes-export.mjs --self-test`;

// The part of a session id that tells sessions apart: what follows its last
// `-` or `_`, where that is long enough.
function shortId(id) {
  const tail = id.slice(Math.max(id.lastIndexOf("-"), id.lastIndexOf("_")) + 1);
  return (tail.length >= 8 ? tail : id.replace(/[^A-Za-z0-9]/g, "")).slice(0, 8);
}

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
    const rel = `${folderFor(s.cwd)}/${shortId(s.id)}__${s.id}`;
    mains.set(s.id, rel);
    files.set(`${rel}.jsonl`, rowsOf(s));
  }
  for (const s of sessions) {
    if (s.source !== "subagent") continue;
    const parent = mains.get(s.parent_session_id);
    if (!parent) skipped.push(s.id);
    else files.set(`${parent}/subagents/${shortId(s.id)}__${s.id}.jsonl`, rowsOf(s));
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

// Converts a small export and digests it, using the hermes entry of the
// harness map for the tool names, so the test and digest.mjs read one source.
function selfTest() {
  const here = dirname(fileURLToPath(import.meta.url));
  const tools = JSON.parse(readFileSync(join(here, "..", "references", "harness", "transcripts.json"), "utf8")).hermes;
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
    const want = ["app__2026-12-10__8b9d8ade.md", "other__2026-12-11__feed0000.md"];
    if (JSON.stringify(files) !== JSON.stringify(want)) failures.push(`digests ${JSON.stringify(files)}, expected ${JSON.stringify(want)}`);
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
