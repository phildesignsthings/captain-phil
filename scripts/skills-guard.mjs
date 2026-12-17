#!/usr/bin/env node
// Guards the suite's own invariants. Run it with `npm run guard`; CI runs the
// same command on every push, and a branch cannot merge to main without it.
//
// Each check reads one of four things:
//
//   the skill folders:   checkLayout, checkFrontmatter, checkSkillIndex,
//                        checkHandIndex, checkSkillReferences, checkHostSlots,
//                        checkNoHostPaths, checkCaptainSlots, checkLookupCopies,
//                        checkOverridesCopies, checkScratchCopies,
//                        checkDriverShape, checkBorrows, checkHarness,
//                        checkHookPaths, checkSubagentBriefs
//   the host schema:     checkHostSlots, checkTemplates
//   the captain schema:  checkCaptainSlots, checkCaptainTemplates
//   every markdown file: checkHouseStyle, which imports the only copy of the
//                        rules from skills/scribe/write-doc/scripts/house-style.mjs
//
// The smoke reminder reads the branch's diff and never fails the run.
// `npm run guard:selftest` runs the borrow, harness, driver-shape, subagent-briefs
// and smoke checks on the fixtures in scripts/guard-fixtures/ that must trip them.
//
// Nothing here reads a consuming repo. A rule about how an installed skill
// behaves belongs in that skill's own body, because this script never runs there.
import { readFileSync, writeFileSync, readdirSync, existsSync, statSync, mkdtempSync, mkdirSync, copyFileSync, cpSync, symlinkSync, rmSync } from "node:fs";
import { join, relative, basename, dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { checkHouseStyle } from "../skills/scribe/write-doc/scripts/house-style.mjs";

// `--root <dir>` points the checks at another tree, which is how the self-test
// runs them on its fixtures. `--only <check,…>` runs the named checks alone,
// `--diff <file>` hands the smoke reminder a diff instead of asking git, and
// `--selftest` runs every check on the fixture that must fail it.
const argv = process.argv.slice(2);
const flag = (name) => {
  const at = argv.indexOf(name);
  return at === -1 ? null : (argv[at + 1] ?? "");
};
const SCRIPT = fileURLToPath(import.meta.url);
const root = flag("--root") ? resolve(flag("--root")) : resolve(dirname(SCRIPT), "..");
const SKILLS = join(root, "skills");
const SCHEMA_PATH = join(root, "host", "host.schema.json");
const TEMPLATES = join(root, "host", "templates");
const CAPTAIN_SCHEMA_PATH = join(root, "captain", "captain.schema.json");
const CAPTAIN_TEMPLATES = join(root, "captain", "templates");
// The lookup every skill that reads a slot runs. An installed skill reads nothing outside its own
// folder, so each one ships a copy under this name, and the copy has to match the canonical file.
const LOOKUP = join(root, "captain", "lookup.md");
const LOOKUP_COPY = join("references", "captain-lookup.md");
// The overrides format the taste pieces lay on their rules. Each skill that reads the `taste` slot
// ships a copy under this name, and the copy has to match the canonical file.
const OVERRIDES = join(root, "captain", "overrides-format.md");
const OVERRIDES_COPY = join("references", "overrides-format.md");
// Where a skill makes a worktree of the product repo, and how it removes it. Each skill that makes
// one ships a copy under this name, and the copy has to match the canonical file.
const SCRATCH = join(root, "captain", "scratch-worktrees.md");
const SCRATCH_COPY = join("references", "scratch-worktrees.md");
const SCRATCH_READERS = ["qa-run", "review-build"];
// The suite's manual, and the index of its skills. It lives inside a skill so it installs into
// every consuming repo, where the README never reaches.
const INDEX = join(SKILLS, "all-hands", "articles", "references", "articles.md");
const INDEX_REL = "skills/all-hands/articles/references/articles.md";
// A house-style finding cites this file as the written rule. A path gives the reader a file to
// open, where the name of a standard leaves them searching for it.
const STANDARD = "skills/scribe/write-doc/references/house-style.md";

/*
  Skill folders allowed to have no SKILL.md, each keyed `<hand>/<skill>` and
  mapped to its reason.

  The suite converts one cluster at a time, so a shared script can land before
  the skill that documents it. A folder missing its SKILL.md and absent from
  this map fails. An entry naming a folder that has a SKILL.md fails too, so
  each entry goes in the commit that lands its skill, and the map cannot
  quietly permit a skill with no instructions.
*/
const PENDING_SKILLS = new Map();

/*
  The driver, borrow and harness checks land before the content they police
  moves, so each starts with what breaks it today in a map of its own: the
  skill or hand, and the gate that clears it. An entry the check no longer
  needs fails, as a PENDING_SKILLS entry does, so each one is deleted in the
  commit that clears it. With `--root`, the maps come from the tree's
  `guard-pending.json` instead, and are empty without one.
*/
const HARNESS_PENDING = new Map();
const DRIVERS_PENDING = new Map();
// Keyed `<skill> calls <skill>`.
const BORROWS_PENDING = new Map();

const pendingFile = flag("--root") ? join(root, "guard-pending.json") : null;
const pendingFromFile = pendingFile && existsSync(pendingFile) ? JSON.parse(readFileSync(pendingFile, "utf8")) : {};
const pending = (key, builtIn) => (pendingFile ? new Map(Object.entries(pendingFromFile[key] ?? {})) : builtIn);

// A skill body outside references/ that matches one of these names one repo's
// layout, where a portable skill cites a host slot. references/ is exempt
// because a bundled reference can quote the corpus it came from.
const HOST_PATH_PATTERNS = [
  [/ideation-sandbox\//, "names one repo's app folder; read `surfaces.root` instead"],
  [/sandbox-guard/, "names one repo's guard script; read `checks.guard` instead"],
  [/scripts\/probes/, "hardcodes a probe folder; read `verify.probes` instead"],
  [/docs\/[a-z-]+\.md/, "cites a doc by path; read the matching `docs.*` slot instead"],
  [/(?<![\w.])memory\//, "names a project-notes folder; read `memory.root` instead"],
  [/\.agents\/context\//, "names a record folder; read the matching `records.*` slot instead"],
  [/(?<![\w-])meta\.ts/, "names one repo's per-surface config file; read `surfaces.doc` instead"],
  // This also matches the gerund, as in "staging a file". Catching a bare
  // branch name needs that, so reword the sentence rather than loosening the
  // pattern.
  [/(?<![\w-])staging(?![\w-])/, "names a branch; read `git.trunk` instead"],
  [/-vibes(?![\w-])/, "names one repo's branch convention; read `git.doc` instead"],
];

const findings = [];
const fail = (s) => findings.push(s);

// ── Reading the skills ───────────────────────────────────────────────────────

function markdownUnder(dir) {
  const out = [];
  const walk = (d) => {
    if (!existsSync(d)) return;
    for (const name of readdirSync(d)) {
      if (name === "node_modules" || name === ".git") continue;
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith(".md")) out.push(p);
    }
  };
  walk(dir);
  return out;
}

/*
  Every skill sits at skills/<hand>/<skill>/. The installer drops the hand
  folder, so <skill> is the name a consuming repo installs and <hand> reaches
  it only as `metadata.hand`. A directory under skills/ is a hand, and a
  directory under a hand is a skill folder.
*/
function handFolders() {
  if (!existsSync(SKILLS)) return [];
  return readdirSync(SKILLS)
    .filter((n) => statSync(join(SKILLS, n)).isDirectory())
    .sort();
}

function skillFolders() {
  return handFolders().flatMap((hand) =>
    readdirSync(join(SKILLS, hand))
      .filter((n) => statSync(join(SKILLS, hand, n)).isDirectory())
      .sort()
      .map((name) => ({
        hand,
        name,
        dir: join(SKILLS, hand, name),
        rel: `skills/${hand}/${name}`,
      })),
  );
}

/*
  A YAML parser for a skill's frontmatter and nothing more.

  It handles the four shapes this corpus uses: scalars, `>-` folded blocks,
  flow arrays, and a `metadata:` map one level deep. A YAML package would be
  the repo's first dependency, and four shapes are not worth one.
*/
function frontmatter(text) {
  if (!text.startsWith("---\n")) return null;
  const end = text.indexOf("\n---\n", 3);
  if (end === -1) return null;
  const lines = text.slice(4, end + 1).split("\n");
  const out = {};
  let key = null;
  let folded = false;
  let parent = null;
  for (const line of lines) {
    if (!line.trim()) continue;
    const nested = /^ {2}([\w-]+):\s*(.*)$/.exec(line);
    if (parent && nested) {
      out[parent][nested[1]] = parseScalar(nested[2]);
      continue;
    }
    if (folded && /^\s+\S/.test(line)) {
      out[key] = (out[key] ? out[key] + " " : "") + line.trim();
      continue;
    }
    const top = /^([\w-]+):\s*(.*)$/.exec(line);
    if (!top) continue;
    parent = null;
    folded = false;
    key = top[1];
    const value = top[2].trim();
    if (value === ">-" || value === ">" || value === "|" || value === "|-") {
      out[key] = "";
      out[`${key}__style`] = value;
      folded = true;
    } else if (value === "") {
      out[key] = {};
      parent = key;
    } else {
      out[key] = parseScalar(value);
    }
  }
  return out;
}

function parseScalar(value) {
  const v = value.trim();
  if (v.startsWith("[") && v.endsWith("]"))
    return v
      .slice(1, -1)
      .split(",")
      .map((s) => s.trim().replace(/^["']|["']$/g, ""))
      .filter(Boolean);
  if (v === "true") return true;
  if (v === "false") return false;
  return v.replace(/^["']|["']$/g, "");
}

// Drops frontmatter and fenced blocks, because a path inside a fence is an
// example rather than a citation.
function bodyProse(text) {
  let out = text;
  if (out.startsWith("---\n")) {
    const end = out.indexOf("\n---\n", 3);
    if (end !== -1) out = out.slice(end + 5);
  }
  return out.replace(/```[\s\S]*?```/g, "");
}

// ── 1. The layout ───────────────────────────────────────────────────────────

/*
  The CLI installs any `<dir>/SKILL.md` it finds as a skill of that
  directory's name. So the only place a SKILL.md may sit is
  skills/<hand>/<skill>/SKILL.md. One at the repo root publishes the repo, one
  in a hand folder publishes the hand, and one inside a skill's own files
  publishes a second skill nobody meant to write. Installs are flat, so two
  skills of one name under different hands would install over each other.
*/
function checkLayout() {
  if (existsSync(join(root, "SKILL.md")))
    fail(
      `SKILL.md at the repo root. The CLI installs every \`<dir>/SKILL.md\` it finds as a skill of ` +
        `that directory's name, so a root one publishes the repo itself. Move it to ` +
        `skills/<hand>/<skill>/.`,
    );
  for (const file of markdownUnder(SKILLS)) {
    if (basename(file) !== "SKILL.md") continue;
    const rel = relative(root, file);
    const depth = rel.split(sep).length;
    if (depth === 4) continue;
    if (depth === 2)
      fail(
        `${rel} sits directly in skills/. The CLI would install it as a skill named "skills". ` +
          `Move it to skills/<hand>/<skill>/SKILL.md.`,
      );
    else if (depth === 3)
      fail(
        `${rel} sits in the hand folder ${dirname(rel)}/ itself. The CLI would install the hand ` +
          `as a skill named "${basename(dirname(rel))}". A hand folder holds skill folders and no ` +
          `SKILL.md of its own: move it to ${dirname(rel)}/<skill>/SKILL.md.`,
      );
    else
      fail(
        `${rel} is a second SKILL.md inside ${rel.split(sep).slice(0, 3).join("/")}/. The CLI ` +
          `would install it as its own skill named after its parent folder. Rename it — a bundled ` +
          `document goes in references/ under a name that says what it holds.`,
      );
  }
  const hands = new Map();
  for (const { hand, name } of skillFolders())
    hands.set(name, [...(hands.get(name) ?? []), hand]);
  for (const [name, under] of hands)
    if (under.length > 1)
      fail(
        `Two skill folders are named ${name}: ${under.map((h) => `skills/${h}/${name}/`).join(", ")}. ` +
          `An install drops the hand folder, so both land in \`.agents/skills/${name}/\` and one ` +
          `overwrites the other. Rename one.`,
      );
}

// ── 2. Frontmatter ──────────────────────────────────────────────────────────

/*
  The harness picks a skill by matching its `description` and `when_to_use`, so
  a skill missing either one, or folding it badly, never triggers. The guard
  requires `>-` on both and on `compatibility`, because a bare multi-line
  scalar breaks the parse and a single-line one runs past every editor's
  margin.
*/
function checkFrontmatter() {
  for (const { hand, name, dir, rel: folderRel } of skillFolders()) {
    const path = join(dir, "SKILL.md");
    const rel = relative(root, path);
    if (!existsSync(path)) continue;
    const text = readFileSync(path, "utf8");
    const fm = frontmatter(text);
    if (!fm) {
      fail(`${rel} has no \`---\` frontmatter block. Every skill declares one.`);
      continue;
    }
    if (fm.name !== name)
      fail(
        `${rel} declares \`name: ${fm.name ?? "(none)"}\` inside ${folderRel}/. The folder name ` +
          `is what a user types after the slash and the frontmatter name is what the harness ` +
          `registers; a split between them reads as a skill that exists and cannot be invoked.`,
      );
    for (const field of ["description", "when_to_use"]) {
      if (!fm[field]) {
        fail(`${rel} declares no \`${field}:\`. The harness matches on both.`);
        continue;
      }
      if (fm[`${field}__style`] !== ">-")
        fail(
          `${rel} writes \`${field}:\` without \`>-\`. Fold it: a bare multi-line scalar breaks the ` +
            `parse, and a one-line one runs past every editor's margin unread.`,
        );
    }
    const slots = fm.metadata?.host ?? [];
    if (slots.length && !fm.compatibility)
      fail(
        `${rel} declares \`metadata.host: [${slots.join(", ")}]\` and no \`compatibility:\` line. ` +
          `A slot can be absent in a consuming repo, so every skill that reads one owes the reader ` +
          `a sentence naming the fallback. host/README.md § How a skill declares what it reads ` +
          `states the shape.`,
      );
    if (fm.compatibility && fm.compatibility__style !== ">-")
      fail(`${rel} writes \`compatibility:\` without \`>-\`. Fold it.`);
    if (fm.metadata?.suite !== "captain-phil")
      fail(
        `${rel} declares \`metadata.suite: ${fm.metadata?.suite ?? "(none)"}\`. Every skill in this ` +
          `repo carries \`captain-phil\`, which is how a consuming repo tells a suite skill from ` +
          `one of its own.`,
      );
    if (fm.metadata?.hand !== hand)
      fail(
        `${rel} declares \`metadata.hand: ${fm.metadata?.hand ?? "(none)"}\` inside skills/${hand}/. ` +
          `Every skill carries the hand whose folder holds it. An install drops the folder, so the ` +
          `tag is the only place a consuming repo can read the hand from.`,
      );
    if (/\$1\b/.test(bodyProse(text)) && !fm["argument-hint"])
      fail(
        `${rel} reads \`$1\` in its body and declares no \`argument-hint:\`. Without the hint the ` +
          `user cannot tell the skill takes an argument, and the skill's own fallback branch runs ` +
          `every time.`,
      );
  }
}

// ── 3. The skills index ─────────────────────────────────────────────────────

/*
  The skill folders on disk are the truth and the articles' `## Skills` table is
  the claim, and the check fails a mismatch in either direction. A skill absent
  from the table is invisible to anybody asking `/articles` what the suite does.
*/
function checkSkillIndex() {
  if (!existsSync(INDEX)) {
    fail(`No ${INDEX_REL}, so nothing indexes the skills.`);
    return;
  }
  const onDisk = new Set();
  for (const { name, dir, rel: folderRel } of skillFolders()) {
    const key = relative(SKILLS, dir).split(sep).join("/");
    const hasSkill = existsSync(join(dir, "SKILL.md"));
    const pending = PENDING_SKILLS.get(key);
    if (hasSkill && pending)
      fail(
        `${folderRel}/ has a SKILL.md and is still listed in PENDING_SKILLS in ` +
          `scripts/skills-guard.mjs — "${pending}". Delete that entry in the same commit. An ` +
          `exemption for a skill that exists is a skill the index never has to list.`,
      );
    else if (!hasSkill && !pending)
      fail(
        `${folderRel}/ has no SKILL.md, so the CLI installs nothing from it. Write the ` +
          `SKILL.md, or add "${key}" to PENDING_SKILLS in scripts/skills-guard.mjs with the ` +
          `reason and the gate that clears it.`,
      );
    if (hasSkill) onDisk.add(name);
  }

  const md = readFileSync(INDEX, "utf8");
  const section = /\n## Skills\n([\s\S]*?)(?=\n## |$)/.exec(md);
  if (!section) {
    fail(
      `${INDEX_REL} has no \`## Skills\` section, so nothing lists the ${onDisk.size} skill(s) under ` +
        `skills/. Restore the heading, or point checkSkillIndex at the heading that replaced it in ` +
        `the same commit.`,
    );
    return;
  }
  const listed = new Map();
  for (const line of section[1].split("\n")) {
    const row = /^\|\s*`([^`]+)`\s*\|\s*(.*?)\s*\|\s*$/.exec(line);
    if (row) listed.set(row[1], row[2]);
  }
  const unlisted = [...onDisk].filter((n) => !listed.has(n));
  const phantom = [...listed.keys()].filter((n) => !onDisk.has(n));
  const triggerless = [...listed].filter(([, t]) => !t).map(([n]) => n);
  if (unlisted.length)
    fail(
      `Skills missing from ${INDEX_REL}'s \`## Skills\` table: ${unlisted.join(", ")}. Adding a skill ` +
        `is TWO steps — the SKILL.md, and one table row of the form "| \`name\` | what it does |" ` +
        `carrying the frontmatter name verbatim, under the heading for the moment it runs.`,
    );
  if (phantom.length)
    fail(
      `${INDEX_REL}'s \`## Skills\` table lists skills that do not exist: ${phantom.join(", ")}. A row ` +
        `pointing at nothing sends a reader to install a skill the CLI will not find.`,
    );
  if (triggerless.length)
    fail(
      `${INDEX_REL} rows carrying no description: ${triggerless.join(", ")}. The second column says ` +
        `what the skill does, and a blank one is a skill nobody knows the use of.`,
    );
}

/*
  The articles' `## Hands` section is the claim for `metadata.hand`, as the
  Skills table is for the skill folders. One bullet per hand,
  `- **<hand>**: <skill>, <skill>`, and the check fails a mismatch in either
  direction: a skill missing from its hand's bullet, a skill listed under a
  hand its tag does not name, a listed skill that does not exist, and a hand
  folder or a bullet with no partner.
*/
function checkHandIndex() {
  if (!existsSync(INDEX)) return;
  const tagged = new Map();
  for (const { name, dir } of skillFolders()) {
    const path = join(dir, "SKILL.md");
    if (!existsSync(path)) continue;
    tagged.set(name, frontmatter(readFileSync(path, "utf8"))?.metadata?.hand);
  }
  const section = /\n## Hands\n([\s\S]*?)(?=\n## |$)/.exec(readFileSync(INDEX, "utf8"));
  if (!section) {
    fail(
      `${INDEX_REL} has no \`## Hands\` section, so nothing lists which hand runs each of the ` +
        `${tagged.size} skill(s). Restore the heading, or point checkHandIndex at the heading that ` +
        `replaced it in the same commit.`,
    );
    return;
  }
  const listed = new Map();
  const bullets = new Set();
  for (const line of section[1].split("\n")) {
    if (!line.startsWith("- ")) continue;
    const bullet = /^- \*\*([\w-]+)\*\*: (.+)$/.exec(line);
    if (!bullet) {
      fail(
        `${INDEX_REL}'s \`## Hands\` section has a bullet the guard cannot read: "${line}". Write ` +
          `each hand as "- **<hand>**: <skill>, <skill>".`,
      );
      continue;
    }
    const [, hand, list] = bullet;
    bullets.add(hand);
    for (const name of list.split(",").map((s) => s.trim()).filter(Boolean)) {
      if (listed.has(name))
        fail(
          `${INDEX_REL}'s \`## Hands\` section lists ${name} under both ${listed.get(name)} and ` +
            `${hand}. A skill belongs to one hand.`,
        );
      else listed.set(name, hand);
    }
  }
  for (const [name, hand] of tagged) {
    if (!listed.has(name))
      fail(
        `${name} is missing from ${INDEX_REL}'s \`## Hands\` section. Add it to the ` +
          `**${hand ?? "(none)"}** bullet, the hand its \`metadata.hand\` names.`,
      );
    else if (listed.get(name) !== hand)
      fail(
        `${INDEX_REL}'s \`## Hands\` section lists ${name} under ${listed.get(name)}, and its ` +
          `\`metadata.hand\` says ${hand ?? "(none)"}. Move the skill or fix the list, so the ` +
          `manual and the tag name one hand.`,
      );
  }
  const phantom = [...listed.keys()].filter((n) => !tagged.has(n));
  if (phantom.length)
    fail(
      `${INDEX_REL}'s \`## Hands\` section lists skills that do not exist: ${phantom.join(", ")}.`,
    );
  for (const hand of handFolders())
    if (!bullets.has(hand))
      fail(
        `skills/${hand}/ is a hand folder with no bullet in ${INDEX_REL}'s \`## Hands\` section. ` +
          `Add "- **${hand}**: …" listing its skills.`,
      );
  for (const hand of bullets)
    if (!handFolders().includes(hand))
      fail(
        `${INDEX_REL}'s \`## Hands\` section has a **${hand}** bullet and there is no skills/${hand}/ ` +
          `folder. Delete the bullet, or create the folder with its skills.`,
      );
}

// ── 4. References resolve inside the skill ──────────────────────────────────

/*
  A skill installs as one folder, so a citation that walks outside it resolves
  to nothing in every consuming repo. Nothing reports the failure, because the
  reader meets a dead path rather than an error.
*/
function checkSkillReferences() {
  for (const { dir, rel: folderRel } of skillFolders()) {
    for (const file of markdownUnder(dir)) {
      const rel = relative(root, file);
      const text = bodyProse(readFileSync(file, "utf8"));
      const dead = new Set();
      for (const [, ref] of text.matchAll(
        /`((?:references|scripts|assets)\/[\w./-]*\.(?:md|mjs|json))`/g,
      )) {
        if (!existsSync(join(dir, ref))) dead.add(ref);
      }
      for (const [ref] of text.matchAll(/`\.\.\/[\w./-]+`/g)) dead.add(ref);
      if (dead.size)
        fail(
          `${rel} cites paths that do not resolve inside ${folderRel}/: ` +
            `${[...dead].join(", ")}. A skill installs as one folder, so a citation that walks ` +
            `outside it resolves to nothing in every consuming repo. Bundle the file under ` +
            `references/, or cite the host file by slot instead.`,
        );
    }
  }
}

// ── 5. Host slots ───────────────────────────────────────────────────────────

function schemaGroups() {
  const schema = JSON.parse(readFileSync(SCHEMA_PATH, "utf8"));
  const groups = new Map();
  for (const [group, def] of Object.entries(schema.properties)) {
    if (def.type === "string") continue; // `$schema` and `template` are strings, not slot groups
    groups.set(group, new Set(Object.keys(def.properties ?? {})));
  }
  return { schema, groups };
}

/*
  A slot a body reads must exist in the schema and appear in that skill's
  `metadata.host`. A slot the frontmatter declares must exist in the schema
  too. Without this check, a skill can read a slot whose fallback nobody wrote.
  It works in the repo it was written in and silently does nothing everywhere
  else.
*/
function checkHostSlots() {
  const { groups } = schemaGroups();
  const names = [...groups.keys()].join("|");
  const slotPattern = new RegExp(`\`((?:${names})\\.[A-Za-z]+)(?:\\[\\])?\``, "g");

  for (const { dir } of skillFolders()) {
    const path = join(dir, "SKILL.md");
    if (!existsSync(path)) continue;
    const rel = relative(root, path);
    const text = readFileSync(path, "utf8");
    const fm = frontmatter(text) ?? {};
    const declared = new Set(fm.metadata?.host ?? []);

    for (const slot of declared) {
      const [group, leaf] = slot.split(".");
      if (!groups.has(group) || !groups.get(group).has(leaf))
        fail(
          `${rel} declares \`metadata.host: ${slot}\`, which host/host.schema.json does not define. ` +
            `Add the leaf to the schema and a row to host/README.md § The groups, or fix the name.`,
        );
    }

    const used = new Set();
    for (const [, slot] of bodyProse(text).matchAll(slotPattern)) used.add(slot);
    for (const slot of used) {
      const [group, leaf] = slot.split(".");
      if (!groups.has(group) || !groups.get(group).has(leaf)) {
        fail(
          `${rel} reads \`${slot}\`, which host/host.schema.json does not define. A slot the schema ` +
            `does not know is absent in every consuming repo, so the skill runs its fallback ` +
            `forever. Add the leaf to the schema, or fix the name.`,
        );
        continue;
      }
      if (!declared.has(slot))
        fail(
          `${rel} reads \`${slot}\` in its body and omits it from \`metadata.host\`. The frontmatter ` +
            `list is what a consuming repo reads to find out which questions this skill asks, so an ` +
            `undeclared slot is one nobody fills.`,
        );
    }
  }
}

// ── 6. No host paths ────────────────────────────────────────────────────────

function checkNoHostPaths() {
  for (const { dir, rel: folderRel } of skillFolders()) {
    for (const file of markdownUnder(dir)) {
      const rel = relative(root, file);
      if (rel.split(sep).includes("references")) continue;
      const text = bodyProse(readFileSync(file, "utf8"));
      for (const [pattern, why] of HOST_PATH_PATTERNS) {
        const hit = pattern.exec(text);
        if (!hit) continue;
        const line = text.slice(0, hit.index).split("\n").length;
        fail(
          `${rel}: "${hit[0]}" ${why}.\n\n` +
            `A portable skill names no host repo's paths — host/README.md § The ` +
            `generic-versus-host test states the call. Cite the host file by slot and state what ` +
            `happens when the slot is null or absent, or move the sentence into ` +
            `${folderRel}/references/, which is exempt. (Around body line ${line}.)`,
        );
      }
    }
  }
}

// ── 7. The templates validate ───────────────────────────────────────────────

/*
  A hand-written validator for the subset of JSON Schema the host file uses.
  The suite ships no dependencies, because a consuming repo installs the skills
  as files and a guard that needs an install step stops running.
*/
function validate(value, schema, path, schemaRoot, out) {
  if (schema.$ref) {
    const key = schema.$ref.replace("#/definitions/", "");
    return validate(value, schemaRoot.definitions[key], path, schemaRoot, out);
  }
  if (schema.allOf) {
    for (const sub of schema.allOf) validate(value, sub, path, schemaRoot, out);
    return;
  }
  const types = [].concat(schema.type ?? []);
  if (types.length) {
    const actual =
      value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
    const ok = types.some((t) =>
      t === "integer" ? Number.isInteger(value) : t === actual,
    );
    if (!ok) {
      out.push(`${path} is ${actual}, and the schema allows ${types.join(" or ")}`);
      return;
    }
  }
  if (value === null) return;
  if (schema.enum && !schema.enum.includes(value))
    out.push(`${path} is ${JSON.stringify(value)}, outside ${JSON.stringify(schema.enum)}`);
  if (typeof value === "number" && schema.minimum !== undefined && value < schema.minimum)
    out.push(`${path} is ${value}, under the minimum of ${schema.minimum}`);
  if (Array.isArray(value) && schema.items)
    value.forEach((item, i) =>
      validate(item, schema.items, `${path}[${i}]`, schemaRoot, out),
    );
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const key of schema.required ?? [])
      if (!(key in value)) out.push(`${path} is missing the required key \`${key}\``);
    for (const [key, sub] of Object.entries(value)) {
      const child = schema.properties?.[key];
      if (!child) {
        if (schema.additionalProperties === false)
          out.push(`${path}.${key} is not a slot the schema defines`);
        else if (schema.additionalProperties && typeof schema.additionalProperties === "object")
          validate(sub, schema.additionalProperties, `${path}.${key}`, schemaRoot, out);
        continue;
      }
      validate(sub, child, `${path}.${key}`, schemaRoot, out);
    }
  }
}

function checkTemplates() {
  const { schema, groups } = schemaGroups();
  const names = new Set(
    readdirSync(TEMPLATES)
      .filter((n) => n.endsWith(".json"))
      .map((n) => n.replace(/\.json$/, "")),
  );
  const allowed = new Set(schema.properties.template.enum);
  for (const name of allowed)
    if (!names.has(name))
      fail(
        `host/host.schema.json's \`template\` enum names "${name}" and ` +
          `host/templates/${name}.json does not exist. A template a repo cannot copy is a template ` +
          `nobody fills.`,
      );
  for (const name of names) {
    const path = join(TEMPLATES, `${name}.json`);
    const rel = relative(root, path);
    if (!allowed.has(name))
      fail(
        `${rel} is not in host/host.schema.json's \`template\` enum. Add it there, or delete the ` +
          `template.`,
      );
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(path, "utf8"));
    } catch (error) {
      fail(`${rel} is not valid JSON: ${error.message}`);
      continue;
    }
    if (parsed.template !== name)
      fail(
        `${rel} declares \`template: ${JSON.stringify(parsed.template)}\`, and the file is named ` +
          `${name}.json. A repo that copies it records the wrong starting point.`,
      );
    const errors = [];
    validate(parsed, schema, name, schema, errors);
    if (errors.length)
      fail(`${rel} does not validate against host/host.schema.json:\n  ${errors.join("\n  ")}`);
    const missing = [...groups.keys()].filter((g) => !(g in parsed));
    if (missing.length)
      fail(
        `${rel} answers no slot in ${missing.join(", ")}. A template is a filled questionnaire, so ` +
          `every group appears — with \`null\` leaves where that kind of repo has none. An absent ` +
          `group means "nobody answered", which sends every skill into its fallback.`,
      );
  }
}

// ── 8. captain.json ─────────────────────────────────────────────────────────

// The slots a skill can list in `metadata.captain`: the schema's top-level keys, minus `$schema`.
function captainSlots() {
  const schema = JSON.parse(readFileSync(CAPTAIN_SCHEMA_PATH, "utf8"));
  return {
    schema,
    slots: new Set(Object.keys(schema.properties).filter((k) => k !== "$schema")),
  };
}

/*
  A template is the filled index a designer fetches into their brain, so it
  validates against the schema and answers every slot, with `null` where the
  example brain has none. A template that leaves a slot out teaches the
  designer that slot does not exist.
*/
function checkCaptainTemplates() {
  const { schema, slots } = captainSlots();
  const names = existsSync(CAPTAIN_TEMPLATES)
    ? readdirSync(CAPTAIN_TEMPLATES).filter((n) => n.endsWith(".json"))
    : [];
  if (!names.length)
    fail(
      `captain/templates/ holds no template, so a designer has no filled \`captain.json\` to ` +
        `start from. Step 2 of INSTALL.md fetches it by name.`,
    );
  for (const name of names) {
    const path = join(CAPTAIN_TEMPLATES, name);
    const rel = relative(root, path);
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(path, "utf8"));
    } catch (error) {
      fail(`${rel} is not valid JSON: ${error.message}`);
      continue;
    }
    const errors = [];
    validate(parsed, schema, name.replace(/\.json$/, ""), schema, errors);
    if (errors.length)
      fail(`${rel} does not validate against captain/captain.schema.json:\n  ${errors.join("\n  ")}`);
    const missing = [...slots].filter((s) => !(s in parsed));
    if (missing.length)
      fail(
        `${rel} answers no ${missing.join(", ")}. A template is a filled index, so every slot ` +
          `appears, with \`null\` where the example brain has none. An absent slot means "nobody ` +
          `answered", which sends every skill into its fallback.`,
      );
  }
}

/*
  `metadata.captain` lists the `captain.json` slots a skill reads, as
  `metadata.host` lists the host slots. A slot the schema does not know is
  absent in every brain. The lookup is the only way an installed skill reaches
  a slot, so declaring a slot and shipping the lookup go together, and a skill
  that ships the lookup reads the host file through `products`.
*/
function checkCaptainSlots() {
  const { slots } = captainSlots();
  for (const { dir } of skillFolders()) {
    const path = join(dir, "SKILL.md");
    if (!existsSync(path)) continue;
    const rel = relative(root, path);
    const raw = frontmatter(readFileSync(path, "utf8"))?.metadata?.captain;
    const shipsLookup = existsSync(join(dir, LOOKUP_COPY));
    if (raw !== undefined && !Array.isArray(raw)) {
      fail(
        `${rel} writes \`metadata.captain: ${raw}\`. Write it as a list, such as ` +
          `\`captain: [products]\`.`,
      );
      continue;
    }
    const declared = raw ?? [];
    for (const slot of declared)
      if (!slots.has(slot))
        fail(
          `${rel} declares \`metadata.captain: ${slot}\`, which captain/captain.schema.json does ` +
            `not define. The slots are ${[...slots].join(", ")}. Fix the name, or add the slot to ` +
            `the schema.`,
        );
    if (declared.length && !shipsLookup)
      fail(
        `${rel} declares \`metadata.captain: [${declared.join(", ")}]\` and ships no ` +
          `${LOOKUP_COPY}. An installed skill reads nothing outside its folder, so without the ` +
          `copy it has no way to find the brain. Copy captain/lookup.md there.`,
      );
    if (shipsLookup && !declared.includes("products"))
      fail(
        `${rel} ships ${LOOKUP_COPY} and its \`metadata.captain\` does not list \`products\`. ` +
          `The lookup reads the host file through the \`products\` entry, so declare it.`,
      );
  }
}

/*
  captain/lookup.md is the one canonical lookup, and each skill carries a copy
  because an installed skill reads nothing outside its folder. A copy that
  drifts is a skill that finds the brain differently from every other skill,
  so the copies match the canonical file byte for byte.
*/
function checkLookupCopies() {
  if (!existsSync(LOOKUP)) {
    fail(`No captain/lookup.md, so no skill has a canonical lookup to copy.`);
    return;
  }
  const canonical = readFileSync(LOOKUP, "utf8");
  for (const { dir, rel: folderRel } of skillFolders()) {
    const copy = join(dir, LOOKUP_COPY);
    if (!existsSync(copy)) continue;
    if (readFileSync(copy, "utf8") !== canonical)
      fail(
        `${folderRel}/${LOOKUP_COPY} differs from captain/lookup.md. Edit the canonical file, ` +
          `then copy it over every skill's copy, so every skill finds the brain the same way.`,
      );
  }
}

/*
  captain/overrides-format.md is the one canonical overrides format. The
  default taste is an index and its pieces, and each one lays the designer's
  overrides on its own rules when it loads, so each carries a copy. A copy that
  drifts is a piece merging the overrides differently from the others, so the
  copies match the canonical file byte for byte. A skill that reads the
  `taste` slot carries a copy, because the slot names a file in this format.
*/
function checkOverridesCopies() {
  if (!existsSync(OVERRIDES)) {
    fail(`No captain/overrides-format.md, so no taste piece has a canonical overrides format to copy.`);
    return;
  }
  const canonical = readFileSync(OVERRIDES, "utf8");
  for (const { dir, rel: folderRel } of skillFolders()) {
    const path = join(dir, "SKILL.md");
    if (!existsSync(path)) continue;
    const copy = join(dir, OVERRIDES_COPY);
    const captain = frontmatter(readFileSync(path, "utf8"))?.metadata?.captain;
    const readsTaste = Array.isArray(captain) && captain.includes("taste");
    if (!existsSync(copy)) {
      if (readsTaste)
        fail(
          `${folderRel}/SKILL.md declares \`metadata.captain: taste\` and ships no ${OVERRIDES_COPY}. ` +
            `The slot names a file in that format, so copy captain/overrides-format.md there.`,
        );
      continue;
    }
    if (readFileSync(copy, "utf8") !== canonical)
      fail(
        `${folderRel}/${OVERRIDES_COPY} differs from captain/overrides-format.md. Edit the canonical ` +
          `file, then copy it over every skill's copy, so every piece lays the overrides the same way.`,
      );
  }
}

/*
  captain/scratch-worktrees.md is the one canonical rule for where a skill
  makes a worktree of the product repo, and how it removes it. qa-run and
  review-build each carry a copy, so both leave the same nothing behind, and
  the copies match the canonical file byte for byte.
*/
function checkScratchCopies() {
  if (!existsSync(SCRATCH)) {
    fail(`No captain/scratch-worktrees.md, so no skill has a canonical worktree rule to copy.`);
    return;
  }
  const canonical = readFileSync(SCRATCH, "utf8");
  for (const { dir, rel: folderRel } of skillFolders()) {
    const copy = join(dir, SCRATCH_COPY);
    const required = SCRATCH_READERS.includes(basename(dir));
    if (!existsSync(copy)) {
      if (required)
        fail(
          `${folderRel} makes worktrees and ships no ${SCRATCH_COPY}. Copy ` +
            `captain/scratch-worktrees.md there.`,
        );
      continue;
    }
    if (readFileSync(copy, "utf8") !== canonical)
      fail(
        `${folderRel}/${SCRATCH_COPY} differs from captain/scratch-worktrees.md. Edit the canonical ` +
          `file, then copy it over every skill's copy, so every run makes and removes worktrees the same way.`,
      );
  }
}

/*
  INSTALL.md is the install command's home. README.md carries one copy, step
  1's default global command, for people who type it themselves. A copy that keeps
  old flags is how `--all` survived its own removal, so the two must match.
*/
function checkInstallCopy() {
  const install = join(root, "INSTALL.md");
  const readme = join(root, "README.md");
  if (!existsSync(install) || !existsSync(readme)) return;
  const commands = (text) =>
    text
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.startsWith("npx skills add "));
  const home = commands(readFileSync(install, "utf8"));
  for (const line of commands(readFileSync(readme, "utf8")))
    if (!home.includes(line))
      fail(
        `README.md runs \`${line}\`, which INSTALL.md does not. INSTALL.md is the install ` +
          `command's home: change it there, then copy step 1's command into README.md.`,
      );
}

// ── 9. Drivers, borrows and harnesses ───────────────────────────────────────

// A driver's parts, in the order every driver holds them.
const DRIVER_PARTS = ["Mine", "Gets", "Hands on", "Borrows", "Not mine", "Stops", "Model"];
const MODEL_TIERS = ["strong", "fast"];
const ALL_HANDS = "all-hands";
// Copies of a canonical file, which name skills as the canonical file does.
const CANONICAL_COPIES = [LOOKUP_COPY, OVERRIDES_COPY, SCRATCH_COPY];

// A hand's driver: skills/<hand>/<hand>-mode/SKILL.md, or null.
function driverOf(hand) {
  const path = join(SKILLS, hand, `${hand}-mode`, "SKILL.md");
  if (!existsSync(path)) return null;
  const text = readFileSync(path, "utf8");
  return { path, rel: relative(root, path), text, fm: frontmatter(text) ?? {} };
}

// The `## ` headings of a markdown file, outside fences, in order.
function headings(text) {
  return [...bodyProse(text).matchAll(/^## (.+?)\s*$/gm)].map((m) => m[1]);
}

/*
  Every hand has a driver, skills/<hand>/<hand>-mode/, a role card that holds
  seven parts in a fixed order. A newcomer finds the same thing in the same
  place in every driver, and setup-bot reads the borrows and the model tier
  from its frontmatter. A `<name>-mode` folder in another hand's folder is a
  driver filed under the wrong hand. A hand with no driver yet sits in
  DRIVERS_PENDING with the gate that writes it.
*/
function checkDriverShape() {
  const waiting = pending("drivers", DRIVERS_PENDING);
  for (const { hand, name, rel: folderRel } of skillFolders()) {
    if (hand === ALL_HANDS || !name.endsWith("-mode") || name === `${hand}-mode`) continue;
    fail(
      `${folderRel}/ is named like a driver and sits in skills/${hand}/. A hand's driver is ` +
        `skills/<hand>/<hand>-mode/, so this one belongs in skills/${name.replace(/-mode$/, "")}/, or ` +
        `the skill needs a name that doesn't end in -mode.`,
    );
  }
  for (const hand of handFolders()) {
    if (hand === ALL_HANDS) continue;
    const driver = driverOf(hand);
    if (!driver) {
      if (!waiting.has(hand))
        fail(
          `skills/${hand}/ has no driver. Write skills/${hand}/${hand}-mode/SKILL.md with its seven parts ` +
            `(${DRIVER_PARTS.join(", ")}), or add "${hand}" to DRIVERS_PENDING in scripts/skills-guard.mjs ` +
            `with the gate that writes it.`,
        );
      continue;
    }
    if (waiting.has(hand))
      fail(
        `${driver.rel} exists and skills/${hand}/ is still in DRIVERS_PENDING — "${waiting.get(hand)}". ` +
          `Delete the entry in the same commit as the driver.`,
      );
    const parts = headings(driver.text);
    const missing = DRIVER_PARTS.filter((p) => !parts.includes(p));
    const extra = parts.filter((p) => !DRIVER_PARTS.includes(p));
    const order = parts.filter((p) => DRIVER_PARTS.includes(p));
    if (missing.length)
      fail(
        `${driver.rel} is missing ${missing.map((p) => `\`## ${p}\``).join(", ")}. A driver holds seven ` +
          `parts, in this order: ${DRIVER_PARTS.join(", ")}.`,
      );
    if (extra.length)
      fail(
        `${driver.rel} has ${extra.map((p) => `\`## ${p}\``).join(", ")}, which is not one of a driver's ` +
          `seven parts. Fold it into the part it belongs to, or move it into references/.`,
      );
    if (!missing.length && order.join("|") !== DRIVER_PARTS.join("|"))
      fail(
        `${driver.rel} holds its parts as ${order.join(", ")}. Every driver holds them in one order, ` +
          `${DRIVER_PARTS.join(", ")}, so a reader finds each part in the same place.`,
      );
    if (!Array.isArray(driver.fm.metadata?.borrows))
      fail(
        `${driver.rel} has no \`metadata.borrows\` list. setup-bot reads the hand's borrows from it; ` +
          `write \`borrows: []\` for a hand that borrows nothing.`,
      );
    if (!MODEL_TIERS.includes(driver.fm.metadata?.model))
      fail(
        `${driver.rel} declares \`metadata.model: ${driver.fm.metadata?.model ?? "(none)"}\`. A driver names ` +
          `a tier, ${MODEL_TIERS.join(" or ")}, never a model; each package maps the tier to a model.`,
      );
  }
  for (const hand of waiting.keys())
    if (!handFolders().includes(hand))
      fail(`DRIVERS_PENDING in scripts/skills-guard.mjs names "${hand}", and there is no skills/${hand}/. Delete the entry.`);
}

/*
  A hand bot loads its own skills, the all-hands skills and the skills its
  driver borrows, and nothing else. So a skill that names another hand's skill,
  in backticks or as a slash command, calls something its bot can't load
  unless the driver's `metadata.borrows` lists it. The check runs for every
  hand with a driver; the canonical copies are skipped, because they name
  skills as the canonical file does. A call that waits on a move sits in
  BORROWS_PENDING with the gate that clears it.
*/
function checkBorrows() {
  const waiting = pending("borrows", BORROWS_PENDING);
  const owner = new Map(skillFolders().map(({ hand, name }) => [name, hand]));
  const seen = new Set();
  for (const hand of handFolders()) {
    if (hand === ALL_HANDS) continue;
    const driver = driverOf(hand);
    if (!driver) continue;
    const borrows = Array.isArray(driver.fm.metadata?.borrows) ? driver.fm.metadata.borrows : [];
    for (const name of borrows) {
      if (!owner.has(name))
        fail(`${driver.rel} borrows \`${name}\`, and no skill of that name exists. Fix the name, or drop the line.`);
      else if (owner.get(name) === hand || owner.get(name) === ALL_HANDS)
        fail(
          `${driver.rel} borrows \`${name}\`, which its bot loads already (it sits in skills/${owner.get(name)}/). ` +
            `A borrow line names another hand's skill.`,
        );
    }
    for (const { name: skill, dir, rel: folderRel } of skillFolders().filter((s) => s.hand === hand)) {
      for (const file of markdownUnder(dir)) {
        const inSkill = relative(dir, file);
        if (CANONICAL_COPIES.includes(inSkill)) continue;
        const lines = readFileSync(file, "utf8").split("\n");
        const calls = new Map();
        lines.forEach((line, i) => {
          // A slash command can end a sentence, so a `.` after it counts as a path only when a
          // name follows it (`/open-pr.md`).
          for (const m of line.matchAll(/`\/?([a-z][a-z0-9-]+)`|(?<![\w/.-])\/([a-z][a-z0-9-]+)(?![\w/-]|\.[\w/-])/g)) {
            const called = m[1] ?? m[2];
            const from = owner.get(called);
            if (!from || from === hand || from === ALL_HANDS || borrows.includes(called)) continue;
            const key = `${skill} calls ${called}`;
            seen.add(key);
            if (waiting.has(key)) continue;
            calls.set(called, [...(calls.get(called) ?? []), i + 1]);
          }
        });
        for (const [called, at] of calls)
          fail(
            `${relative(root, file)} calls \`${called}\` (line ${at.join(", ")}), a ${owner.get(called)} skill, and ` +
              `${driver.rel} doesn't borrow it. The ${hand} bot can't load it. Add \`${called}\` to the driver's ` +
              `\`metadata.borrows\` and its Borrows part, or hand the moment to the ${owner.get(called)}.`,
          );
      }
    }
  }
  for (const [key, why] of waiting)
    if (!seen.has(key))
      fail(
        `BORROWS_PENDING in scripts/skills-guard.mjs lists "${key}" — "${why}" — and no skill makes that call ` +
          `any more. Delete the entry.`,
      );
}

/*
  A skill says what to do in plain words, and how one harness does it lives in
  the skill's references/harness/<harness>.md. So every file in a skill, its
  scripts and assets as well as its markdown, fails when it names one
  harness's folders, variables or tools, outside references/harness/.
  Frontmatter and fences count: a fenced `claude -p` is a command the skill
  runs. A script that builds the path, `join(home, ".claude")` or
  `home + "/.claude"`, names the folder as surely as `~/.claude` does. A skill
  that still does is listed in HARNESS_PENDING with the gate that moves it.
*/
const HARNESS_PATTERNS = [
  [/(?:~|\$HOME|\$\{HOME\})\/\.claude\b/, "Claude Code's home folder"],
  [/(?<![\w~}])\.claude\//, "a Claude Code project folder"],
  [/(?<=["']\/?)\.claude(?![\w-])/, "a Claude Code folder, named in a string"],
  [/\bCLAUDE_PROJECT_DIR\b/, "a Claude Code variable"],
  [/\bclaude -p\b/, "a headless Claude Code run"],
  [/\b(?:Agent|Task) tool\b|\bsubagent_type\b|\bgeneral-purpose agent\b/i, "Claude Code's agent tool"],
  [/^tools:\s*.*\b(?:Bash|Read|Write|Edit|Grep|Glob)\b/m, "a Claude Code agent file's tool list"],
  [/\b(?:delegate_task|execute_code|skill_manage|skill_view)\b/, "a Hermes tool"],
  [/(?:~|\$HOME|\$\{HOME\})\/\.hermes\b|\bHERMES_HOME\b/, "Hermes's home folder"],
  [/(?<=["']\/?)\.hermes(?![\w-])/, "Hermes's home folder, named in a string"],
];

// Every file under a skill folder. A markdown file is read whatever it holds. Any other file
// holding a NUL byte is binary, and has no text to name a harness in.
function textFilesUnder(dir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      if (name === "node_modules" || name === ".git") continue;
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith(".md") || !readFileSync(p).includes(0)) out.push(p);
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

function harnessHits(dir) {
  const hits = [];
  for (const file of textFilesUnder(dir)) {
    if (relative(dir, file).split(sep).slice(0, 2).join("/") === "references/harness") continue;
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, i) => {
        for (const [pattern, what] of HARNESS_PATTERNS) {
          const m = pattern.exec(line);
          if (m) hits.push({ file: relative(root, file), line: i + 1, text: m[0], what });
        }
      });
  }
  return hits;
}

function checkHarness() {
  const waiting = pending("harness", HARNESS_PENDING);
  const names = new Set();
  for (const { name, dir, rel: folderRel } of skillFolders()) {
    names.add(name);
    const hits = harnessHits(dir);
    if (hits.length && !waiting.has(name)) {
      const shown = hits.slice(0, 5).map((h) => `${h.file}:${h.line} "${h.text}" (${h.what})`);
      fail(
        `${folderRel}/ names one harness's tools or folders:\n  ${shown.join("\n  ")}` +
          `${hits.length > 5 ? `\n  …and ${hits.length - 5} more` : ""}\n` +
          `Say what to do in plain words in the skill, and how each harness does it in ` +
          `${folderRel}/references/harness/claude-code.md and references/harness/hermes.md.`,
      );
    }
    if (!hits.length && waiting.has(name))
      fail(
        `${folderRel}/ names no harness any more and is still in HARNESS_PENDING — "${waiting.get(name)}". ` +
          `Delete the entry in the same commit.`,
      );
  }
  for (const name of waiting.keys())
    if (!names.has(name))
      fail(`HARNESS_PENDING in scripts/skills-guard.mjs names "${name}", and no skill folder has that name. Delete the entry.`);
}

// ── 10. Hook commands find their script ─────────────────────────────────────

/*
  A hook command in a skill's frontmatter runs from the session's folder and
  has to find the skill's script wherever the installer put it. Each layout
  below is one the installer makes: the skill copied into `.agents/skills/`
  and linked from `.claude/skills/`, in the project or in the home folder.
  The session starts in the project's folder, which in a monorepo is an app's
  subfolder rather than the top of the git repo, and a hook can run from a
  folder below where it started. A hook that can't find its script fails the
  session's every prompt, so each command runs in each layout and has to
  exit 0.
*/
const HOOK_LAYOUTS = [
  { name: "a project install at the top of a git repo", git: true, install: "", start: "", cwd: "" },
  { name: "a project install at the top of a git repo, hook run from a subfolder", git: true, install: "", start: "", cwd: "src" },
  { name: "a project install in a subfolder of a git repo (a monorepo app)", git: true, install: "apps/web", start: "apps/web", cwd: "apps/web" },
  { name: "a project install outside any git repo", git: false, install: "", start: "", cwd: "" },
  { name: "a global install, session in a git repo", git: true, install: null, start: "", cwd: "" },
];

function hookCommands(text) {
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!fm || !/^hooks:/m.test(fm[1])) return [];
  return [...fm[1].matchAll(/^\s+command:\s*'(.*)'\s*$/gm)].map((m) => m[1].replace(/''/g, "'"));
}

function installSkill(base, name, from) {
  cpSync(from, join(base, ".agents", "skills", name), { recursive: true });
  mkdirSync(join(base, ".claude", "skills"), { recursive: true });
  symlinkSync(join("..", "..", ".agents", "skills", name), join(base, ".claude", "skills", name));
}

function checkHookPaths() {
  for (const { name, dir, rel: folderRel } of skillFolders()) {
    const skill = join(dir, "SKILL.md");
    if (!existsSync(skill)) continue;
    const commands = hookCommands(readFileSync(skill, "utf8"));
    for (const layout of commands.length ? HOOK_LAYOUTS : []) {
      const tmp = mkdtempSync(join(tmpdir(), "guard-hooks-"));
      try {
        const home = join(tmp, "home");
        const project = join(tmp, "project");
        const cwd = join(project, layout.cwd);
        mkdirSync(home, { recursive: true });
        mkdirSync(cwd, { recursive: true });
        if (layout.git) spawnSync("git", ["init", "-q"], { cwd: project });
        installSkill(layout.install === null ? home : join(project, layout.install), name, dir);
        // A skill still in HARNESS_PENDING may find its script through Claude Code's project variable.
        const env = { ...process.env, HOME: home, CLAUDE_PROJECT_DIR: join(project, layout.start), PATH: `${dirname(process.execPath)}:${process.env.PATH}` };
        for (const command of commands) {
          const run = spawnSync("sh", ["-c", command], { cwd, env, input: "{}", encoding: "utf8" });
          const said = (run.stderr || run.error?.message || "").trim().split("\n");
          if (run.status !== 0)
            fail(
              `${folderRel}/SKILL.md has a hook command that can't find its script in ${layout.name}:\n` +
                `  ${command}\n  exit ${run.status ?? run.signal}: ${said.find((l) => /Error|Cannot/.test(l)) ?? said[0]}\n` +
                `Look for the script in the session's folder first, then the top of its git repo, then the home folder.`,
            );
        }
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    }
  }
}

// ── 11. Sub-agent briefs hold no template marker ────────────────────────────

/*
  A brief a skill hands to a fresh sub-agent is sent word for word, and
  Hermes refuses a sub-agent goal holding a placeholder of two or more words
  in angle or curly brackets, such as `<test plan path>`, `<file-list>` or
  `{file scopes}`. A bot that hits the refusal rewrites the brief to get past
  it, so the sub-agent never gets the brief as written. Each brief writes such
  a placeholder in square brackets instead, as `[test plan path]`. The pattern
  is Hermes's own, from tools/delegate_tool_tasks.py, so a one-word marker
  such as `<sha>` passes here as it passes there.

  SUBAGENT_BRIEFS lists every file whose text a skill sends to a sub-agent,
  keyed by skill. A skill whose Hermes reference starts a sub-agent and that
  has no entry fails, so a new brief can't skip the check. A skill whose
  sub-agent gets no bundled text maps to `{ none: "<why>" }` instead of a list.
*/
const TEMPLATE_MARKER = /<[A-Za-z][A-Za-z0-9]*(?:[ _-][A-Za-z0-9]+)+>|\{[A-Za-z][A-Za-z0-9]*(?:[ _-][A-Za-z0-9]+)+\}/g;
const SUBAGENT_BRIEFS = new Map([
  ["audit-design", ["scorer.md"]],
  ["drift-check", ["references/build-agent.md", "references/compare-agent.md"]],
  ["review-build", ["assets/reviewer.md"]],
  ["tidy-comments", ["agent.md"]],
  ["verify-ui", ["assets/ui-prober.md"]],
  [
    "workflow-reflection",
    {
      none:
        "the goal only names the batch's prompt file, which the sub-agent reads with its file tools, " +
        "so no bundled text reaches the goal",
    },
  ],
]);

function checkSubagentBriefs() {
  const names = new Set();
  for (const { name, dir, rel: folderRel } of skillFolders()) {
    names.add(name);
    const hermes = join(dir, "references", "harness", "hermes.md");
    const starts = existsSync(hermes) && /\bdelegate_task\b/.test(readFileSync(hermes, "utf8"));
    if (starts && !SUBAGENT_BRIEFS.has(name)) {
      fail(
        `${folderRel}/references/harness/hermes.md starts a sub-agent, and SUBAGENT_BRIEFS in scripts/skills-guard.mjs ` +
          `has no entry for "${name}". List every file whose text the skill sends to the sub-agent.`,
      );
      continue;
    }
    const entry = SUBAGENT_BRIEFS.get(name);
    if (!Array.isArray(entry)) continue;
    for (const file of entry) {
      const path = join(dir, file);
      if (!existsSync(path)) {
        fail(`SUBAGENT_BRIEFS in scripts/skills-guard.mjs names ${folderRel}/${file}, and there is no such file.`);
        continue;
      }
      readFileSync(path, "utf8")
        .split("\n")
        .forEach((line, i) => {
          for (const m of line.matchAll(TEMPLATE_MARKER))
            fail(
              `${folderRel}/${file}:${i + 1} holds the template marker "${m[0]}", and Hermes refuses a sub-agent goal ` +
                `that holds one. Write it in square brackets, as "[${m[0].slice(1, -1)}]".`,
            );
        });
    }
  }
  // A tree the self-test builds holds a few skills only, so an entry for a skill it lacks is not stale there.
  if (!flag("--root"))
    for (const name of SUBAGENT_BRIEFS.keys())
      if (!names.has(name))
        fail(`SUBAGENT_BRIEFS in scripts/skills-guard.mjs names "${name}", and no skill folder has that name. Delete the entry.`);
}

/*
  A new skill, or a change to a skill's steps, its tools or its harness
  reference, owes a smoke test on each supported harness, Claude Code and
  Hermes. Wording, examples and typo fixes don't. The guard can't tell those
  apart for certain, so this check only reminds, and never fails the run. It
  reads the diff against GUARD_BASE, else the pull request's base, else
  origin/staging; it reads working-tree changes too.
*/
function smokeDiff() {
  const file = flag("--diff");
  if (file) return { text: readFileSync(resolve(file), "utf8") };
  const base = process.env.GUARD_BASE || (process.env.GITHUB_BASE_REF ? `origin/${process.env.GITHUB_BASE_REF}` : "origin/staging");
  // A diff over spawnSync's default 1 MB buffer would fail with no stderr, so the buffer is raised,
  // and a failure reports the error spawnSync gives.
  const git = (...args) => spawnSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  const failed = (run) => run.error?.message || run.stderr?.trim() || `exit ${run.status ?? run.signal}`;
  const fork = git("merge-base", base, "HEAD");
  if (fork.status !== 0) return { skipped: `no ${base} to compare with (${failed(fork)}); set GUARD_BASE to a branch or commit` };
  const diff = git("diff", "--unified=0", "--no-color", "--no-ext-diff", fork.stdout.trim(), "--", "skills");
  if (diff.status !== 0) return { skipped: `git diff failed: ${failed(diff)}` };
  return { text: diff.stdout, base };
}

function smokeReasons(diffText) {
  const reasons = new Map();
  const note = (skill, why) => reasons.set(skill, new Set([...(reasons.get(skill) ?? []), why]));
  let file = null;
  let added = false;
  for (const line of diffText.split("\n")) {
    const header = /^diff --git a\/(\S+) b\/(\S+)/.exec(line);
    if (header) {
      file = header[2];
      added = false;
      continue;
    }
    if (line.startsWith("new file mode")) added = true;
    const at = /^skills\/([^/]+)\/([^/]+)\/(.+)$/.exec(file ?? "");
    if (!at) continue;
    const [, , skill, inSkill] = at;
    if (line.startsWith("+++ ") && added && inSkill === "SKILL.md") note(skill, "a new skill");
    if (/^[+-](?![+-]{2} )/.test(line)) {
      const body = line.slice(1);
      if (inSkill.startsWith("references/harness/")) note(skill, `its harness reference (${inSkill})`);
      else if (inSkill.startsWith("scripts/") || inSkill.endsWith(".agent.md")) note(skill, `its tools (${inSkill})`);
      else if (/^(?:allowed-tools|tools):/.test(body)) note(skill, "its tool list");
      else if (/^\s*\d+\.\s/.test(body)) note(skill, `its steps (${inSkill})`);
    }
  }
  return reasons;
}

function smokeReminder() {
  const diff = smokeDiff();
  if (diff.skipped) {
    console.log(`smoke reminder: skipped, ${diff.skipped}.`);
    return;
  }
  const reasons = smokeReasons(diff.text);
  if (!reasons.size) return;
  console.log(
    `smoke reminder (never fails the run): these skills changed in a way that owes a smoke test in ` +
      `Claude Code and in Hermes before merge:`,
  );
  for (const [skill, why] of reasons) console.log(`  ${skill}: ${[...why].join("; ")}`);
}

/*
  The self-test runs each check on the fixture in scripts/guard-fixtures/ that
  must fail it, and the smoke reminder on the diff that must trigger it. A check
  whose fixture passes is a check that has stopped checking. A fixture's skill
  files are named SKILL.fixture.md, because the installer would publish a
  SKILL.md anywhere in the repo, and the copy in a temporary folder renames them.
*/
const SELFTEST = [
  { check: "borrow", fixture: "borrow", fails: true, expect: "doesn't borrow it" },
  { check: "borrow", fixture: "borrow-sentence", fails: true, expect: "calls `new-screen` (line 13)" },
  { check: "harness", fixture: "harness", fails: true, expect: "names one harness's tools or folders" },
  { check: "harness", fixture: "harness-script", fails: true, expect: "scripts/find-brain.mjs:7" },
  { check: "harness", fixture: "harness-string-path", fails: true, expect: "scripts/find-brain.mjs:7" },
  { check: "harness", fixture: "harness-hermes-string", fails: true, expect: "scripts/find-brain.py:6" },
  { check: "harness", fixture: "harness-nul", fails: true, expect: "references/notes.md:1", build: nulReference, as: "with a NUL byte in a reference" },
  { check: "driver-shape", fixture: "driver-shape", fails: true, expect: "holds its parts as" },
  { check: "subagent-briefs", fixture: "subagent-briefs", fails: true, expect: 'assets/reviewer.md:8 holds the template marker "<test plan path>"' },
  { check: "subagent-briefs", fixture: "subagent-briefs", fails: true, expect: 'assets/reviewer.md:10 holds the template marker "<file-list>"', as: "for a hyphenated marker" },
  { check: "subagent-briefs", fixture: "subagent-briefs", fails: true, expect: 'assets/reviewer.md:11 holds the template marker "{file scopes}"', as: "for a curly-bracket marker" },
  { check: "subagent-briefs", fixture: "subagent-briefs-unlisted", fails: true, expect: 'has no entry for "run-spike"' },
  { check: "smoke", fixture: "smoke", fails: false, expect: "owes a smoke test" },
  { check: "smoke", fixture: "smoke", fails: false, expect: "owes a smoke test", build: largeDiff, as: "as a git repo with a diff over 1 MB" },
];

/*
  Builds the smoke fixture into a git repo with a commit over 1 MB on top, so
  the reminder reads the diff through git rather than from change.diff. git's
  output for a diff that size overflows spawnSync's default buffer.
*/
function largeDiff(tmp) {
  const git = (...args) => {
    const config = ["user.name=guard", "user.email=guard@example.com", "commit.gpgsign=false", "core.hooksPath=/dev/null"];
    const run = spawnSync("git", [...config.flatMap((c) => ["-c", c]), ...args], { cwd: tmp, encoding: "utf8" });
    if (run.status !== 0) throw new Error(`git ${args[0]} failed in the smoke fixture: ${run.stderr || run.error?.message}`);
  };
  const skill = join(tmp, "skills", "navigator", "run-spike", "SKILL.md");
  rmSync(join(tmp, "change.diff"));
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "base");
  const step = "1. Run the case and log every tool call to the spike's own log file.\n";
  writeFileSync(skill, readFileSync(skill, "utf8") + step.repeat(20_000));
  git("commit", "-qam", "a step list over 1 MB");
  return { GUARD_BASE: "HEAD~1" };
}

/*
  Adds a reference that names Claude Code's home folder and holds a NUL byte.
  The byte is written here, so no file in the repo carries one. A markdown file
  is read whatever it holds.
*/
function nulReference(tmp) {
  const refs = join(tmp, "skills", "reviewer", "audit-design", "references");
  mkdirSync(refs, { recursive: true });
  writeFileSync(join(refs, "notes.md"), "Read ~/.claude/settings.json first.\n\0\n");
  return {};
}

function copyFixture(from, to) {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    const p = join(from, name);
    if (statSync(p).isDirectory()) copyFixture(p, join(to, name));
    else copyFileSync(p, join(to, name === "SKILL.fixture.md" ? "SKILL.md" : name));
  }
}

function selftest() {
  const fixtures = join(dirname(SCRIPT), "guard-fixtures");
  let wrong = 0;
  for (const { check, fixture, fails, expect, build, as } of SELFTEST) {
    const tmp = mkdtempSync(join(tmpdir(), `guard-${fixture}-`));
    try {
      copyFixture(join(fixtures, fixture), tmp);
      const env = build ? { ...process.env, ...build(tmp) } : process.env;
      const args = [SCRIPT, "--root", tmp, "--only", check];
      if (existsSync(join(tmp, "change.diff"))) args.push("--diff", join(tmp, "change.diff"));
      const run = spawnSync(process.execPath, args, { encoding: "utf8", env });
      const out = `${run.stdout}${run.stderr}`;
      const ok = (fails ? run.status === 1 : run.status === 0) && out.includes(expect);
      if (!ok) wrong++;
      const lines = out.split("\n");
      const at = lines.findIndex((l) => l.includes(expect));
      const shown = (at === -1 ? lines.slice(0, 1) : lines.slice(at, at + 2)).map((l) => l.trim()).filter(Boolean);
      console.log(
        `${ok ? "ok  " : "FAIL"} ${check}: exit ${run.status} on scripts/guard-fixtures/${fixture}/${as ? ` ${as}` : ""} ` +
          `(${fails ? "must fail" : "must remind and pass"})\n     ${shown.join("\n     ")}`,
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
  console.log(wrong ? `\nguard:selftest: ${wrong} check(s) did not catch their fixture.` : `\nguard:selftest: ok, every check caught its fixture.`);
  process.exit(wrong ? 1 : 0);
}

// ── 12. House style ─────────────────────────────────────────────────────────

function styleReport() {
  const files = [
    ...markdownUnder(SKILLS),
    ...markdownUnder(join(root, "host")),
    ...markdownUnder(join(root, "captain")),
    ...["README.md", "INSTALL.md", "CHANGELOG.md", "AGENTS.md"]
      .map((n) => join(root, n))
      .filter((p) => existsSync(p)),
  ];
  return checkHouseStyle(files, {
    standard: STANDARD,
    rel: (f) => relative(root, f),
  });
}

// ── Run ─────────────────────────────────────────────────────────────────────

const CHECKS = {
  layout: checkLayout,
  frontmatter: checkFrontmatter,
  "skill-index": checkSkillIndex,
  "hand-index": checkHandIndex,
  references: checkSkillReferences,
  "host-slots": checkHostSlots,
  "host-paths": checkNoHostPaths,
  templates: checkTemplates,
  "captain-templates": checkCaptainTemplates,
  "captain-slots": checkCaptainSlots,
  "lookup-copies": checkLookupCopies,
  "overrides-copies": checkOverridesCopies,
  "scratch-copies": checkScratchCopies,
  "install-copy": checkInstallCopy,
  "driver-shape": checkDriverShape,
  borrow: checkBorrows,
  harness: checkHarness,
  "hook-paths": checkHookPaths,
  "subagent-briefs": checkSubagentBriefs,
};

if (argv.includes("--selftest")) selftest();

const only = flag("--only");
if (only !== null) {
  const names = only.split(",").filter(Boolean);
  const unknown = names.filter((n) => !CHECKS[n] && n !== "smoke");
  if (!names.length || unknown.length) {
    console.error(`--only takes check names: ${[...Object.keys(CHECKS), "smoke"].join(", ")}.`);
    process.exit(2);
  }
  for (const name of names) if (CHECKS[name]) CHECKS[name]();
  if (names.includes("smoke")) smokeReminder();
  if (findings.length) {
    console.error(findings.join("\n\n"));
    console.error(`\n${findings.length} finding(s).`);
    process.exit(1);
  }
  console.log(`guard: ok — ran ${names.join(", ")}.`);
  process.exit(0);
}

for (const check of Object.values(CHECKS)) check();
const style = styleReport();
findings.push(...style.findings);
smokeReminder();

if (findings.length) {
  console.error(findings.join("\n\n"));
  console.error(`\n${findings.length} finding(s).`);
  process.exit(1);
}
console.log(
  `guard: ok — ${skillFolders().length} skill folder(s) in ${handFolders().length} hand(s), ` +
    `${style.total} markdown file(s) read, ` +
    `${style.prose} of them for prose, ${style.pending} yet to opt in with \`house_style: true\`, ` +
    `${style.longSentences} sentence(s) over 26 words (advisory).`,
);
