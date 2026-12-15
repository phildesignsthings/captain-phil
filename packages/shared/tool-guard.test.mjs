// Tests for the tool guard's one rule. Run with `node --test packages/shared/`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { verdict, splitCommands, pirateWords } from "./tool-guard.mjs";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "tool-guard.mjs");
const term = (command, extra = {}) => ({ tool_name: "terminal", args: { command, ...extra } });

test("a plain commit passes", () => {
  assert.equal(verdict(term('git commit -m "Fix the free shipping boundary"')).decision, "allow");
});

test("pirate words in a commit message are blocked", () => {
  const v = verdict(term('git commit -m "Ahoy, fixed the cart, matey"'));
  assert.equal(v.decision, "block");
  assert.match(v.reason, /"ahoy"/);
  assert.match(v.reason, /"matey"/);
});

test("period words in a commit message are blocked", () => {
  assert.equal(verdict(term(`git commit -m "'Sblood, the build is green"`)).decision, "block");
  assert.equal(verdict(term('git commit -m "Aye, done"')).decision, "block");
});

test("pirate words in a pull request title or body are blocked", () => {
  assert.equal(verdict(term('gh pr create --title "Avast" --body "plain"')).decision, "block");
  assert.equal(verdict(term('gh pr create --title "plain" --body "yo ho"')).decision, "block");
  assert.equal(verdict(term('gh pr create -R a/b --title "Plain" --body "Plain"')).decision, "allow");
});

test("git global options before commit are understood", () => {
  assert.equal(verdict(term('git -C /tmp/repo commit -m "arr"')).decision, "block");
  assert.equal(verdict(term('GIT_AUTHOR_NAME=x git commit -m "arr"')).decision, "block");
});

test("a heredoc commit message is read", () => {
  const cmd = "git commit -F - <<'EOF'\nShiver me timbers, a fix\nEOF\necho done";
  assert.equal(verdict(term(cmd)).decision, "block");
});

test("a message file is read, relative to the call's workdir", () => {
  const dir = mkdtempSync(join(tmpdir(), "tool-guard-"));
  try {
    writeFileSync(join(dir, "msg.txt"), "Plain subject\n\nAhoy in the body\n");
    writeFileSync(join(dir, "body.md"), "Plain body\n");
    assert.equal(verdict(term("git commit -F msg.txt", { workdir: dir })).decision, "block");
    assert.equal(verdict(term(`git commit --file=${join(dir, "msg.txt")}`)).decision, "block");
    assert.equal(verdict(term("gh pr create --title T --body-file body.md", { workdir: dir })).decision, "allow");
    writeFileSync(join(dir, "body.md"), "Fixed it, me hearties\n");
    assert.equal(verdict(term("gh pr create --title T --body-file body.md", { workdir: dir })).decision, "block");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("only commit and pull request text is read; everything else passes", () => {
  assert.equal(verdict(term('echo "ahoy matey"')).decision, "allow");
  assert.equal(verdict(term('grep -n ahoy README.md && git commit -m "Plain"')).decision, "allow");
  assert.equal(verdict(term('git commit -m "Plain" && echo arr')).decision, "allow");
  assert.equal(verdict(term('git log --grep ahoy')).decision, "allow");
  assert.equal(verdict(term('gh pr view 3 --comments')).decision, "allow");
  assert.equal(verdict({ tool_name: "write_file", args: { path: "a.md", content: "Ahoy, matey" } }).decision, "allow");
  assert.equal(verdict({ tool_name: "memory", args: { content: "arr" } }).decision, "allow");
});

test("tools that run no command pass, whatever their text says about commits", () => {
  const calls = [
    { tool_name: "write_file", args: { path: "CONTRIBUTING.md", content: "Run the tests, then git commit the change.\nAye, that is the whole flow." } },
    {
      tool_name: "patch",
      args: {
        path: "lexicon.md",
        old_string: "Commands stay plain: git commit text never says ahoy.",
        new_string: "Commands stay plain: git commit text never says ahoy or matey.",
      },
    },
    { tool_name: "search_files", args: { pattern: "ahoy", path: "git-commit-notes" } },
    { tool_name: "web_search", args: { query: "git commit message style ahoy pirate" } },
    { tool_name: "read_file", args: { path: "git/commit/ahoy.md" } },
    { tool_name: "write_file", args: { path: "PR.md", content: "gh pr create --title Avast" } },
  ];
  for (const call of calls) assert.equal(verdict(call).decision, "allow", call.tool_name);
});

test("config and memory writes are not this hook's business", () => {
  assert.equal(verdict(term("hermes config set skills.write_approval false")).decision, "allow");
  assert.equal(verdict(term("echo x >> ~/.hermes/memories/MEMORY.md")).decision, "allow");
});

test("a commit from code that shells out is read whole", () => {
  const code = 'import subprocess\nsubprocess.run(["git", "commit", "-m", "Ahoy"])';
  assert.equal(verdict({ tool_name: "execute_code", args: { code } }).decision, "block");
  const plain = 'import subprocess\nsubprocess.run(["git", "commit", "-m", "Plain"])';
  assert.equal(verdict({ tool_name: "execute_code", args: { code: plain } }).decision, "allow");
});

test("every tool that runs code is read like execute_code", () => {
  const code = 'import subprocess\nsubprocess.run(["git", "commit", "-m", "Ahoy"])';
  assert.equal(verdict({ tool_name: "browser_exec", args: { code } }).decision, "block");
  const plain = 'import subprocess\nsubprocess.run(["git", "commit", "-m", "Plain"])';
  assert.equal(verdict({ tool_name: "browser_exec", args: { code: plain } }).decision, "allow");
});

test("process_manage write and submit send a command; their data is read", () => {
  const pm = (action, data) => ({ tool_name: "process_manage", args: { action, session_id: "p1", data } });
  assert.equal(verdict(pm("submit", 'git commit -m "Ahoy, fixed it"')).decision, "block");
  assert.equal(verdict(pm("write", 'gh pr create --title Fix --body "Avast ye"\n')).decision, "block");
  assert.equal(verdict(pm("submit", 'subprocess.run(["git", "commit", "-m", "Ahoy"])')).decision, "block");
  assert.equal(verdict(pm("submit", 'git commit -m "Fix totals"')).decision, "allow");
  assert.equal(verdict(pm("submit", "echo ahoy")).decision, "allow");
  assert.equal(verdict(pm("poll", "")).decision, "allow");
  assert.equal(verdict({ tool_name: "process_manage", args: { action: "handoff", session_id: "p1", data: "git commit, ahoy" } }).decision, "allow");
});

test("a tool on neither list is read whole, nested args included (fail closed)", () => {
  assert.equal(verdict({ tool_name: "some_new_tool", args: { input: 'git commit -m "Ahoy"' } }).decision, "block");
  assert.equal(
    verdict({ tool_name: "tool_call", args: { calls: [{ name: "terminal", arguments: { command: 'gh pr create --title "Avast"' } }] } }).decision,
    "block",
  );
  assert.equal(verdict({ tool_name: "computer_use", args: { action: "type", text: 'git commit -m "matey"' } }).decision, "block");
  assert.equal(verdict({ tool_name: "terminal", args: { command: ["git", "commit", "-m", "Ahoy"] } }).decision, "block");
  assert.equal(verdict({ tool_name: "some_new_tool", args: { input: 'git commit -m "Plain"' } }).decision, "allow");
  assert.equal(verdict({ tool_name: "some_new_tool", args: { input: "Ahoy matey" } }).decision, "allow");
});

test("content tools are never blocked on their text", () => {
  const text = 'git commit -m "Ahoy, matey" && gh pr create --title "Avast"';
  for (const tool_name of ["write_file", "patch", "read_file", "search_files", "web_search", "web_extract", "skill_manage", "memory", "vision_analyze", "image_generate", "kanban_comment", "kanban_create", "kanban_complete", "Write", "Edit", "Read", "Grep", "WebFetch"]) {
    assert.equal(verdict({ tool_name, args: { content: text, body: { nested: text } } }).decision, "allow", tool_name);
  }
});

test("a shell command that runs another interpreter is read whole", () => {
  assert.equal(verdict(term(`bash -c 'git commit -m "Ahoy"'`)).decision, "block");
  assert.equal(verdict(term(`python3 -c 'import os; os.system("git commit -m Ahoy")'`)).decision, "block");
  assert.equal(verdict(term("python3 - <<'EOF'\nimport subprocess\nsubprocess.run([\"gh\", \"pr\", \"create\", \"--title\", \"Avast\"])\nEOF")).decision, "block");
  assert.equal(verdict(term(`grep -n "git commit.*ahoy" lexicon.md`)).decision, "allow");
  assert.equal(verdict(term(`echo "git commit never says ahoy"`)).decision, "allow");
  assert.equal(verdict(term(`bash -c 'git commit -m "Plain"'`)).decision, "allow");
});

test("a word in single quotes is still read", () => {
  assert.equal(verdict(term("git commit -m 'Ahoy, fixed'")).decision, "block");
  assert.equal(verdict(term("gh pr create --title 'Avast' --body plain")).decision, "block");
  const code = "import subprocess\nsubprocess.run(['git', 'commit', '-m', 'Ahoy'])";
  assert.equal(verdict({ tool_name: "execute_code", args: { code } }).decision, "block");
  assert.deepEqual(pirateWords("'Ahoy' and 'matey'"), ["Ahoy", "matey"]);
  assert.deepEqual(pirateWords("o'ye ye'll"), []);
});

test("names and plain words that look close are allowed", () => {
  assert.deepEqual(pirateWords("Rodger the crewman can't stop; yarn, arrow, eyes, layer, ARR report"), []);
  assert.deepEqual(pirateWords("arrr"), ["arrr"]);
});

test("a Claude Code hook's input shape is read too", () => {
  const v = verdict({ tool_name: "Bash", tool_input: { command: 'git commit -m "Blimey"' } });
  assert.equal(v.decision, "block");
});

test("splitCommands keeps quoted separators and heredoc bodies with their command", () => {
  assert.deepEqual(splitCommands('git commit -m "a; b && c" && echo x'), ['git commit -m "a; b && c"', "echo x"]);
  assert.deepEqual(splitCommands("cat <<EOF\nx; y\nEOF\nls"), ["cat <<EOF\nx; y\nEOF", "ls"]);
});

test("the script blocks with exit 2 and the reason on stderr", () => {
  const r = spawnSync(process.execPath, [SCRIPT], {
    input: JSON.stringify(term('git commit -m "ahoy"')),
    encoding: "utf8",
  });
  assert.equal(r.status, 2);
  assert.equal(JSON.parse(r.stdout).decision, "block");
  assert.match(r.stderr, /pirate words/);
});

test("the script allows with exit 0", () => {
  const r = spawnSync(process.execPath, [SCRIPT], {
    input: JSON.stringify(term('git commit -m "plain"')),
    encoding: "utf8",
  });
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).decision, "allow");
});

test("unreadable input is a block", () => {
  const r = spawnSync(process.execPath, [SCRIPT], { input: "not json", encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.equal(JSON.parse(r.stdout).decision, "block");
});
