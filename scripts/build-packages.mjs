#!/usr/bin/env node
/*
  Builds Captain Phil's two packages from one source, the skills in skills/.

    dist/hermes/        skills/<hand>/<skill>/, exactly as in the repo, and plugin/: the
                        Hermes plugin from packages/hermes/plugin/ with a copy of the guard.
    dist/claude-code/   .claude-plugin/plugin.json and marketplace.json, skills/<skill>/
                        (flat, as a Claude Code plugin reads them), and hooks/: hooks.json
                        with a copy of the guard.

  The guard, packages/shared/tool-guard.mjs, is written once and copied into both, so the
  pirate rule lives in one file.

  Two skills, captain-phil-mode and crewman, carry Claude Code hooks in their frontmatter,
  which an `npx skills add` install still needs. The Claude Code package moves those
  hooks into hooks/hooks.json, pointed at the plugin's own copy of each script, and drops
  the block from the skill, so an install of both never runs a hook twice. That block is the
  one difference allowed between a package's skill text and the source.

    node scripts/build-packages.mjs              build into dist/
    node scripts/build-packages.mjs --check      build, then check it (npm run build:check)
    node scripts/build-packages.mjs --verify     check what's in dist/ now, without building
    node scripts/build-packages.mjs --selftest   plant drift in a scratch build; every plant
                                                 must fail the check (npm run build:selftest)
    --out <dir>                                  build or check there instead of dist/

  The check fails when a package's skill text differs from the source or from the other
  package, when a file is missing or extra, when a moved hook is missing from hooks.json or
  left in a skill, or when a guard copy, the Hermes plugin or a manifest differs.

  Node standard library only.
*/
import {
  readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, rmSync, copyFileSync, chmodSync,
  existsSync, mkdtempSync, cpSync, realpathSync,
} from "node:fs";
import { join, dirname, relative, sep } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SKIP = new Set([".DS_Store", "__pycache__", "node_modules", ".git"]);
const GUARD = "tool-guard.mjs";

// ── Reading the source ──────────────────────────────────────────────────────

// Every file under a folder, as paths relative to it with `/` separators, sorted.
function filesUnder(dir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      if (SKIP.has(name) || name.endsWith(".pyc")) continue;
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(relative(dir, p).split(sep).join("/"));
    }
  };
  if (existsSync(dir)) walk(dir);
  return out.sort();
}

// Every skill, as name -> its hand. Installs are flat, so two skills of one name can't both ship.
export function sourceSkills(root = ROOT) {
  const skills = new Map();
  const clashes = [];
  const base = join(root, "skills");
  for (const hand of readdirSync(base).sort()) {
    if (SKIP.has(hand) || !statSync(join(base, hand)).isDirectory()) continue;
    for (const name of readdirSync(join(base, hand)).sort()) {
      if (!existsSync(join(base, hand, name, "SKILL.md"))) continue;
      if (skills.has(name)) clashes.push(`skills/${skills.get(name)}/${name} and skills/${hand}/${name} share a name`);
      skills.set(name, hand);
    }
  }
  if (clashes.length) throw new Error(`two skills install to one folder:\n  ${clashes.join("\n  ")}`);
  return skills;
}

// ── Moving frontmatter hooks ────────────────────────────────────────────────

// The frontmatter's `hooks:` block, as [start, end) line numbers, or null.
function hooksBlock(lines) {
  if (lines[0] !== "---") return null;
  const close = lines.indexOf("---", 1);
  const start = lines.findIndex((l, i) => i > 0 && i < close && /^hooks:\s*$/.test(l));
  if (start < 0) return null;
  let end = start + 1;
  while (end < close && !/^\S/.test(lines[end])) end++;
  return [start, end];
}

// A SKILL.md's text with its frontmatter `hooks:` block taken out. Any other text is untouched.
export function withoutHooks(text) {
  const lines = text.split("\n");
  const block = hooksBlock(lines);
  if (!block) return text;
  lines.splice(block[0], block[1] - block[0]);
  return lines.join("\n");
}

const unquote = (v) => {
  const s = v.trim();
  if (s.startsWith("'") && s.endsWith("'")) return s.slice(1, -1).replace(/''/g, "'");
  if (s.startsWith('"') && s.endsWith('"')) return JSON.parse(s);
  return s;
};

/*
  The hooks a SKILL.md's frontmatter declares, rewritten for the plugin: each command that
  finds `.agents/skills/<skill>/scripts/<file>` and runs it with node becomes
  `node "${CLAUDE_PLUGIN_ROOT}/skills/<skill>/scripts/<file>" <args>`. The block is read
  line by line in the shape the suite writes. A line in any other shape stops the build,
  so a new kind of hook is taught here rather than moved wrong.
*/
export function movedHooks(text, where) {
  const lines = text.split("\n");
  const block = hooksBlock(lines);
  if (!block) return {};
  const events = {};
  let event = null;
  let group = null;
  for (const line of lines.slice(block[0] + 1, block[1])) {
    let m;
    if (!line.trim()) continue;
    if ((m = /^ {2}(\w+):\s*$/.exec(line))) {
      event = m[1];
      events[event] = [];
      group = null;
    } else if (event && (m = /^ {4}- (hooks:\s*$|matcher:\s*(.+)$)/.exec(line))) {
      group = { hooks: [] };
      if (m[2]) group.matcher = unquote(m[2]);
      events[event].push(group);
    } else if (group && /^ {6}hooks:\s*$/.test(line)) {
      continue;
    } else if (group && /^ {8}- type: command\s*$/.test(line)) {
      continue;
    } else if (group && (m = /^ {10}command:\s*(.+)$/.exec(line))) {
      const command = unquote(m[1]);
      const script = /\.agents\/skills\/([\w-]+)\/scripts\/([\w.-]+)/.exec(command);
      const run = /\bnode "\$f"(.*)$/.exec(command);
      if (!script || !run) throw new Error(`${where}: a hook command the build can't move: ${command}`);
      group.hooks.push({
        type: "command",
        command: `node "\${CLAUDE_PLUGIN_ROOT}/skills/${script[1]}/scripts/${script[2]}"${run[1]}`,
      });
    } else {
      throw new Error(`${where}: a frontmatter hook line the build can't move: ${JSON.stringify(line)}`);
    }
  }
  return events;
}

// hooks.json: the guard's hooks from packages/claude-code/hooks.json, then every moved hook,
// skill by skill in name order.
export function pluginHooks(root, skills) {
  const hooks = JSON.parse(readFileSync(join(root, "packages", "claude-code", "hooks.json"), "utf8"));
  for (const [name, hand] of [...skills].sort(([a], [b]) => a.localeCompare(b))) {
    const rel = `skills/${hand}/${name}/SKILL.md`;
    const moved = movedHooks(readFileSync(join(root, rel), "utf8"), rel);
    for (const [event, groups] of Object.entries(moved)) hooks.hooks[event] = [...(hooks.hooks[event] ?? []), ...groups];
  }
  return hooks;
}

// ── What each package holds ─────────────────────────────────────────────────

const json = (value) => JSON.stringify(value, null, 2) + "\n";

// The two steps that change text on the way into a package. The self-test swaps in broken
// ones, to prove the check doesn't trust them.
const MOVES = { strip: withoutHooks, hooks: pluginHooks };

/*
  Every file of both packages, as a map of path (under the output folder) to where it comes
  from: { from } for a byte copy of a source file, or { text } for one the build writes.
*/
export function expectedFiles(root = ROOT, moves = MOVES) {
  const skills = sourceSkills(root);
  const files = new Map();
  const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
  const guard = join(root, "packages", "shared", GUARD);

  for (const rel of filesUnder(join(root, "skills"))) files.set(`hermes/skills/${rel}`, { from: join(root, "skills", rel) });
  const plugin = join(root, "packages", "hermes", "plugin");
  for (const rel of filesUnder(plugin)) files.set(`hermes/plugin/${rel}`, { from: join(plugin, rel) });
  files.set(`hermes/plugin/${GUARD}`, { from: guard });

  for (const [name, hand] of skills) {
    const dir = join(root, "skills", hand, name);
    for (const rel of filesUnder(dir)) {
      const from = join(dir, rel);
      files.set(`claude-code/skills/${name}/${rel}`, rel === "SKILL.md" ? { text: moves.strip(readFileSync(from, "utf8")) } : { from });
    }
  }
  const manifest = JSON.parse(readFileSync(join(root, "packages", "claude-code", "plugin.json"), "utf8"));
  files.set("claude-code/.claude-plugin/plugin.json", { text: json({ ...manifest, version }) });
  files.set("claude-code/.claude-plugin/marketplace.json", { from: join(root, "packages", "claude-code", "marketplace.json") });
  files.set("claude-code/hooks/hooks.json", { text: json(moves.hooks(root, skills)) });
  files.set(`claude-code/hooks/${GUARD}`, { from: guard });
  return files;
}

// ── Building ────────────────────────────────────────────────────────────────

export function build(out, root = ROOT, moves = MOVES) {
  const files = expectedFiles(root, moves);
  for (const pkg of ["hermes", "claude-code"]) rmSync(join(out, pkg), { recursive: true, force: true });
  for (const [rel, src] of files) {
    const to = join(out, rel);
    mkdirSync(dirname(to), { recursive: true });
    if (src.text !== undefined) writeFileSync(to, src.text);
    else {
      copyFileSync(src.from, to);
      chmodSync(to, statSync(src.from).mode);
    }
  }
  return files.size;
}

// ── Checking ────────────────────────────────────────────────────────────────

// The first line two texts differ on, for a report a person can act on.
function firstDifference(want, have) {
  const a = want.split("\n");
  const b = have.split("\n");
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    if (a[i] !== b[i]) return `line ${i + 1}: expected ${JSON.stringify(a[i] ?? "<end of file>")}, found ${JSON.stringify(b[i] ?? "<end of file>")}`;
  return "the bytes differ";
}

export function verify(out, root = ROOT, moves = MOVES) {
  const problems = [];
  const files = expectedFiles(root, moves);
  const read = (rel) => readFileSync(join(out, rel));
  for (const pkg of ["hermes", "claude-code"])
    if (!existsSync(join(out, pkg))) problems.push(`${pkg}/ is missing: run the build first`);
  if (problems.length) return problems;

  // 1. Each package against the source, file for file.
  for (const [rel, src] of files) {
    if (!existsSync(join(out, rel))) {
      problems.push(`${rel} is missing`);
      continue;
    }
    const want = src.text !== undefined ? Buffer.from(src.text) : readFileSync(src.from);
    const have = read(rel);
    if (!want.equals(have)) problems.push(`${rel} differs from the source, ${firstDifference(want.toString(), have.toString())}`);
  }
  for (const pkg of ["hermes", "claude-code"])
    for (const rel of filesUnder(join(out, pkg)))
      if (!files.has(`${pkg}/${rel}`)) problems.push(`${pkg}/${rel} is in the package but not in the source`);

  // 2. The two packages against each other: every skill file's text, with only the moved hooks taken out.
  const skills = sourceSkills(root);
  for (const [name, hand] of skills) {
    const herm = filesUnder(join(out, "hermes", "skills", hand, name));
    const cc = filesUnder(join(out, "claude-code", "skills", name));
    for (const rel of new Set([...herm, ...cc])) {
      const a = join(out, "hermes", "skills", hand, name, rel);
      const b = join(out, "claude-code", "skills", name, rel);
      if (!existsSync(a) || !existsSync(b)) {
        problems.push(`${name}/${rel} is in one package and not the other`);
        continue;
      }
      let ta = readFileSync(a, "utf8");
      const tb = readFileSync(b, "utf8");
      if (rel === "SKILL.md") ta = moves.strip(ta);
      if (ta !== tb) problems.push(`${name}/${rel} differs between the packages, ${firstDifference(ta, tb)}`);
    }
  }

  // 3. No Claude Code skill keeps a hook the plugin also runs.
  for (const name of skills.keys()) {
    const rel = `claude-code/skills/${name}/SKILL.md`;
    if (existsSync(join(out, rel)) && hooksBlock(read(rel).toString().split("\n")))
      problems.push(`${rel} still declares frontmatter hooks, so an install of both packages runs them twice`);
  }

  // 4. The guard is one script: both copies match packages/shared/.
  const guard = readFileSync(join(root, "packages", "shared", GUARD));
  for (const rel of [`hermes/plugin/${GUARD}`, `claude-code/hooks/${GUARD}`])
    if (existsSync(join(out, rel)) && !read(rel).equals(guard)) problems.push(`${rel} is not a byte copy of packages/shared/${GUARD}`);

  // 5 and 6 read the source and the package directly, without the build's own moves, so a
  // bug in a move can't pass by changing what the check expects too.
  for (const [name, hand] of skills) {
    const rel = `claude-code/skills/${name}/SKILL.md`;
    if (!existsSync(join(out, rel))) continue;
    const why = onlyHooksRemoved(readFileSync(join(root, "skills", hand, name, "SKILL.md"), "utf8"), read(rel).toString());
    if (why) problems.push(`${rel} differs from the source by more than its frontmatter hooks: ${why}`);
  }
  problems.push(...hooksMoved(out, root, skills));

  return [...new Set(problems)];
}

// Whether a package's SKILL.md is the source with, at most, one run of lines taken out of the
// frontmatter: a `hooks:` line and the indented lines under it. Null when it is, or why not.
export function onlyHooksRemoved(source, pkg) {
  if (source === pkg) return null;
  const a = source.split("\n");
  const b = pkg.split("\n");
  let i = 0;
  while (i < b.length && a[i] === b[i]) i++;
  const gone = a.length - b.length;
  const close = a.indexOf("---", 1);
  if (a[0] !== "---" || a[i] !== "hooks:" || i >= close || gone < 1) return firstDifference(source, pkg);
  if (!a.slice(i + 1, i + gone).every((l) => /^\s/.test(l) || l === "")) return `line ${i + 1}: more than the hooks block is gone`;
  if (a.slice(i + gone).join("\n") !== b.slice(i).join("\n")) return firstDifference(a.slice(i + gone).join("\n"), b.slice(i).join("\n"));
  return null;
}

/*
  Every hook a skill's frontmatter declares is in hooks.json as often as the skills declare it,
  under the same event, running the same script with the same arguments from the plugin's copy
  of the skill, and that copy exists. The guard's own hook runs the plugin's copy of the guard
  on every tool.
*/
function hooksMoved(out, root, skills) {
  const problems = [];
  const file = join(out, "claude-code", "hooks", "hooks.json");
  let hooks;
  try {
    hooks = JSON.parse(readFileSync(file, "utf8")).hooks ?? {};
  } catch (error) {
    return [`claude-code/hooks/hooks.json can't be read: ${error.message}`];
  }
  const have = [];
  for (const [event, groups] of Object.entries(hooks))
    for (const group of groups ?? [])
      for (const h of group.hooks ?? []) have.push({ event, matcher: group.matcher, command: String(h.command ?? "") });
  const runs = (h) => /\$\{CLAUDE_PLUGIN_ROOT\}\/skills\/([\w-]+)\/scripts\/([\w.-]+)"(.*)$/.exec(h.command);
  const want = [];
  for (const [name, hand] of skills) {
    const lines = readFileSync(join(root, "skills", hand, name, "SKILL.md"), "utf8").split("\n");
    const at = lines.indexOf("hooks:");
    if (at < 0 || at > lines.indexOf("---", 1)) continue;
    let event = null;
    for (const line of lines.slice(at + 1)) {
      if (/^\S/.test(line)) break;
      const e = /^ {2}(\w+):/.exec(line);
      if (e) event = e[1];
      const c = /\.agents\/skills\/([\w-]+)\/scripts\/([\w.-]+)".*\bnode "\$f"(.*?)'?\s*$/.exec(line);
      if (c) want.push(`${event} ${c[1]}/scripts/${c[2]}${c[3]}`);
    }
  }
  const got = have.filter(runs).map((h) => {
    const m = runs(h);
    return `${h.event} ${m[1]}/scripts/${m[2]}${m[3]}`;
  });
  // Counted, not looked up: a hook written twice runs twice.
  const count = (list) => list.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map());
  const wanted = count(want);
  const found = count(got);
  for (const [w, n] of wanted)
    if ((found.get(w) ?? 0) < n) problems.push(`claude-code/hooks/hooks.json lacks the moved hook "${w}"`);
  for (const [g, n] of found) {
    if (!wanted.has(g)) problems.push(`claude-code/hooks/hooks.json runs "${g}", which no skill's frontmatter declares`);
    else if (n > wanted.get(g)) problems.push(`claude-code/hooks/hooks.json runs "${g}" ${n} times, and the skills declare it ${wanted.get(g)}`);
  }
  for (const h of have.filter(runs)) {
    const m = runs(h);
    if (!existsSync(join(out, "claude-code", "skills", m[1], "scripts", m[2])))
      problems.push(`claude-code/hooks/hooks.json runs skills/${m[1]}/scripts/${m[2]}, which the package doesn't have`);
  }
  const guarded = have.some(
    (h) => h.event === "PreToolUse" && (h.matcher ?? "*") === "*" && h.command.includes(`\${CLAUDE_PLUGIN_ROOT}/hooks/${GUARD}`),
  );
  if (!guarded) problems.push(`claude-code/hooks/hooks.json doesn't run hooks/${GUARD} before every tool`);
  return problems;
}

// ── Self-test ───────────────────────────────────────────────────────────────

// Swaps the first whole-word `from` in a file for `to`: a one-word drift.
function swapWord(file, from, to) {
  const text = readFileSync(file, "utf8");
  const re = new RegExp(`\\b${from}\\b`);
  if (!re.test(text)) throw new Error(`selftest: no "${from}" in ${file}`);
  writeFileSync(file, text.replace(re, to));
}

const PLANTS = [
  ["one word in a Hermes skill", (o) => swapWord(join(o, "hermes/skills/designer/design-process/SKILL.md"), "the", "a")],
  ["one word in a Claude Code skill", (o) => swapWord(join(o, "claude-code/skills/design-process/SKILL.md"), "the", "a")],
  ["one word in a skill's reference file", (o) => swapWord(join(o, "claude-code/skills/crewman/references/lexicon.md"), "the", "a")],
  ["one word in a skill's script", (o) => swapWord(join(o, "hermes/skills/all-hands/captain-phil-mode/scripts/roll-call.mjs"), "const", "let")],
  [
    "the same word in both packages",
    (o) => {
      swapWord(join(o, "hermes/skills/builder/builder-mode/SKILL.md"), "the", "a");
      swapWord(join(o, "claude-code/skills/builder-mode/SKILL.md"), "the", "a");
    },
  ],
  ["a moved hook left in its skill", (o) => writeFileSync(join(o, "claude-code/skills/crewman/SKILL.md"), readFileSync(join(ROOT, "skills/all-hands/crewman/SKILL.md")))],
  [
    "a moved hook missing from hooks.json",
    (o) => {
      const f = join(o, "claude-code/hooks/hooks.json");
      const h = JSON.parse(readFileSync(f, "utf8"));
      delete h.hooks.Stop;
      writeFileSync(f, json(h));
    },
  ],
  ["one word in the Claude Code guard", (o) => swapWord(join(o, `claude-code/hooks/${GUARD}`), "block", "allow")],
  [
    "a moved hook written twice in hooks.json",
    (o) => {
      const f = join(o, "claude-code/hooks/hooks.json");
      const h = JSON.parse(readFileSync(f, "utf8"));
      h.hooks.Stop = [...h.hooks.Stop, ...h.hooks.Stop];
      writeFileSync(f, json(h));
    },
  ],
  ["one word in the Hermes guard", (o) => swapWord(join(o, `hermes/plugin/${GUARD}`), "block", "allow")],
  ["one word in the Hermes plugin", (o) => swapWord(join(o, "hermes/plugin/hook.py"), "block", "allow")],
  ["a skill missing from one package", (o) => rmSync(join(o, "claude-code/skills/motion"), { recursive: true })],
  ["a file the source doesn't have", (o) => writeFileSync(join(o, "hermes/skills/all-hands/articles/notes.md"), "stray\n")],
  [
    "a plugin version that isn't the suite's",
    (o) => {
      const f = join(o, "claude-code/.claude-plugin/plugin.json");
      writeFileSync(f, json({ ...JSON.parse(readFileSync(f, "utf8")), version: "0.0.1" }));
    },
  ],
];

// Broken moves: the build and the check both use them, so only the checks that read the
// source and the package directly can catch them.
const BROKEN_MOVES = [
  ["the build changes a word as it moves the hooks", { ...MOVES, strip: (t) => withoutHooks(t).replace(/\bthe\b/, "a") }],
  [
    "the build moves a hook to the wrong script",
    { ...MOVES, hooks: (r, s) => JSON.parse(JSON.stringify(pluginHooks(r, s)).replace("phil-hooks.mjs\\\" stop", "roll-call.mjs\\\" stop")) },
  ],
  [
    "the build drops a moved hook",
    {
      ...MOVES,
      hooks: (r, s) => {
        const h = pluginHooks(r, s);
        delete h.hooks.Stop;
        return h;
      },
    },
  ],
  [
    "the build drops the guard's hook",
    {
      ...MOVES,
      hooks: (r, s) => {
        const h = pluginHooks(r, s);
        delete h.hooks.PreToolUse;
        return h;
      },
    },
  ],
  [
    "the build writes a moved hook twice",
    {
      ...MOVES,
      hooks: (r, s) => {
        const h = pluginHooks(r, s);
        h.hooks.UserPromptSubmit = [...h.hooks.UserPromptSubmit, ...h.hooks.UserPromptSubmit];
        return h;
      },
    },
  ],
];

function selftest() {
  const scratch = mkdtempSync(join(tmpdir(), "build-packages-"));
  let wrong = 0;
  const report = (what, problems) => {
    if (problems.length) console.log(`ok    ${what}: ${problems[0]}`);
    else {
      console.log(`FAIL  ${what}: the check let it through`);
      wrong++;
    }
  };
  try {
    const clean = join(scratch, "clean");
    build(clean);
    const baseline = verify(clean);
    console.log(baseline.length ? `FAIL  a clean build fails its own check:\n      ${baseline.join("\n      ")}` : "ok    a clean build passes");
    if (baseline.length) wrong++;
    PLANTS.forEach(([what, plant], i) => {
      const dir = join(scratch, `plant-${i}`);
      cpSync(clean, dir, { recursive: true });
      plant(dir);
      report(what, verify(dir));
    });
    BROKEN_MOVES.forEach(([what, moves], i) => {
      const dir = join(scratch, `move-${i}`);
      build(dir, ROOT, moves);
      report(what, verify(dir, ROOT, moves));
    });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  const total = PLANTS.length + BROKEN_MOVES.length;
  console.log(wrong ? `\nbuild:selftest: ${wrong} plant(s) got through.` : `\nbuild:selftest: ok, the check caught all ${total} plants.`);
  return wrong ? 1 : 0;
}

// ── Run ─────────────────────────────────────────────────────────────────────

function main(argv) {
  const at = argv.indexOf("--out");
  const out = at >= 0 ? argv[at + 1] : join(ROOT, "dist");
  if (!out) throw new Error("--out needs a folder");
  if (argv.includes("--selftest")) return selftest();
  if (!argv.includes("--verify")) {
    const count = build(out);
    console.log(`build-packages: wrote ${count} files to ${relative(process.cwd(), out) || "."}/ (hermes/ and claude-code/)`);
    if (!argv.includes("--check")) return 0;
  }
  const problems = verify(out);
  for (const p of problems) console.log(`  ${p}`);
  console.log(
    problems.length
      ? `build:check: ${problems.length} problem(s). The packages must carry the source's skill text, word for word.`
      : "build:check: ok, both packages carry the source's skill text, and the guard is one script.",
  );
  return problems.length ? 1 : 0;
}

// Real paths on both sides, so a symlinked checkout still runs (AGENTS.md, the main-module rule).
const self = realpathSync(fileURLToPath(import.meta.url));
const entry = process.argv[1] ? (() => { try { return realpathSync(process.argv[1]); } catch { return null; } })() : null;
if (entry === self) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (error) {
    console.error(`build-packages: ${error.message}`);
    process.exit(2);
  }
}
