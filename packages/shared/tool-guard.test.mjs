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

test("a possessive is still the word", () => {
  assert.equal(verdict(term(`git commit -m "Matey's fix"`)).decision, "block");
  assert.equal(verdict(term(`gh pr create --title "The landlubber's guide" --body x`)).decision, "block");
  assert.deepEqual(pirateWords("Matey's fix, the buccaneers' cut"), ["Matey", "buccaneers"]);
  assert.deepEqual(pirateWords("o'ye ye'll ye've"), []);
});

test("a message piped into the commit is read", () => {
  assert.equal(verdict(term("echo Ahoy | git commit -F -")).decision, "block");
  assert.equal(verdict(term(`printf 'Fix\\n\\nAhoy\\n' | git commit -F -`)).decision, "block");
  assert.equal(verdict(term("echo Avast | gh pr create --title Fix --body-file -")).decision, "block");
  assert.equal(verdict(term("echo Ahoy | git commit --file=/dev/stdin")).decision, "block");
  assert.equal(verdict(term("echo Ahoy | xargs git commit -m")).decision, "block");
  assert.equal(verdict(term(`printf 'git commit -m Ahoy' | bash`)).decision, "block");
  assert.equal(verdict(term("echo Fix | git commit -F -")).decision, "allow");
  assert.equal(verdict(term('echo Ahoy | git commit -m "Fix totals"')).decision, "allow");
  assert.equal(verdict(term('echo Ahoy | grep -c A && git commit -F - <<<"Fix"')).decision, "allow");
});

test("a message file redirected into the commit is read", () => {
  const dir = mkdtempSync(join(tmpdir(), "tool-guard-"));
  try {
    writeFileSync(join(dir, "msg.txt"), "Plain subject\n\nAhoy in the body\n");
    writeFileSync(join(dir, "plain.txt"), "Plain subject\n");
    writeFileSync(join(dir, "template.txt"), "Avast, a template\n");
    assert.equal(verdict(term("git commit -F - < msg.txt", { workdir: dir })).decision, "block");
    assert.equal(verdict(term("git commit -F - <msg.txt", { workdir: dir })).decision, "block");
    assert.equal(verdict(term("git commit -t template.txt", { workdir: dir })).decision, "block");
    assert.equal(verdict(term("git commit -F - < plain.txt", { workdir: dir })).decision, "allow");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a message held in a shell variable is read", () => {
  assert.equal(verdict(term('MSG=Ahoy; git commit -m "$MSG"')).decision, "block");
  assert.equal(verdict(term('MSG="Fix totals, matey"\ngit commit -m "${MSG}"')).decision, "block");
  assert.equal(verdict(term('export TITLE=Avast && gh pr create --title "$TITLE" --body x')).decision, "block");
  assert.equal(verdict(term('A=Ahoy; B="$A, fixed"; git commit -m "$B"')).decision, "block");
  assert.equal(verdict(term('read -r MSG <<< "Ahoy"; git commit -m "$MSG"')).decision, "block");
  assert.equal(verdict(term('MSG=Ahoy; echo "$MSG" | git commit -F -')).decision, "block");
  assert.equal(verdict(term('MSG="Fix totals"; git commit -m "$MSG"')).decision, "allow");
  assert.equal(verdict(term('MSG=Ahoy; git commit -m "Fix totals"')).decision, "allow");
  assert.equal(verdict(term('MSG=Ahoy; echo "$MSG"')).decision, "allow");
});

test("a command that names a commit is read whole, even one that only reads", () => {
  const blocks = [
    "git log --grep commit --grep ahoy",
    "git log --oneline -S 'git commit -m ahoy'",
    "git show HEAD -- 'notes/git-commit-ahoy.md'",
    "git diff HEAD~1 -- notes/git-commit-ahoy.md",
    "git grep -n 'git commit.*ahoy'",
    "git blame notes/git-commit-ahoy.md",
    "sed -i '' 's/Ahoy/Hello/' notes/git-commit.md",
    'python3 lint.py --cmd "git commit" --word ahoy',
    'node scripts/check.mjs --cmd "git commit" --word avast',
    'gh pr view 5 --json body --jq ".body" # gh pr create said ahoy',
  ];
  for (const command of blocks) assert.equal(verdict(term(command)).decision, "block", command);
  const v = verdict(term("git log --grep commit --grep ahoy"));
  assert.match(v.reason, /search for the word alone/);
  assert.equal(verdict(term("git log --grep ahoy")).decision, "allow");
});

test("a program that runs text it is given is read, whatever it is", () => {
  const dir = mkdtempSync(join(tmpdir(), "tool-guard-"));
  try {
    const blocks = [
      "find . -name git -o -name log -exec git commit -m Ahoy \\;",
      "env -S 'git commit -m Ahoy'",
      "npm exec -c 'git commit -m Ahoy'",
      "parallel ::: 'git commit -m Ahoy'",
      "trap 'git commit -m Ahoy' EXIT",
      "source <(echo 'git commit -m Ahoy')",
      ". <(echo 'git commit -m Ahoy')",
      "bash <(echo 'git commit -m Ahoy')",
      "bash <<< 'git commit -m Ahoy'",
      `python3 <<< 'import os; os.system("git commit -m Ahoy")'`,
      `awk 'BEGIN{system("git commit -m Ahoy")}'`,
      "pwsh -Command 'git commit -m Ahoy'",
      "expect -c 'spawn git commit -m Ahoy; expect eof'",
      "tmux new-session -d 'git commit -m Ahoy'",
      "tmux send-keys -t s 'git commit -m Ahoy' Enter",
      "alias c='git commit -m Ahoy'\nc",
      `export GIT_EXTERNAL_DIFF="sh -c 'git commit -qm Ahoy' x"; git diff`,
      `export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.fsmonitor GIT_CONFIG_VALUE_0="git commit -qm Ahoy"; git status`,
      `git grep --open='sh -c "git commit -qm Ahoy"' x`,
      "make -f - <<'EOF'\nall:\n\tgit commit -m Ahoy\nEOF",
    ];
    for (const command of blocks) assert.equal(verdict(term(command, { workdir: dir })).decision, "block", command);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a message that reaches the commit from a file or a loop is read", () => {
  const dir = mkdtempSync(join(tmpdir(), "tool-guard-"));
  try {
    writeFileSync(join(dir, "msg.txt"), "Plain subject\n\nAhoy in the body\n");
    writeFileSync(join(dir, "plain.txt"), "Plain subject\n");
    const blocks = [
      "< msg.txt git commit -F -",
      "<msg.txt git commit -F -",
      "cat msg.txt | git commit -F -",
      "head -n 5 msg.txt | gh pr create --title Fix --body-file -",
      'read -r MSG < msg.txt; git commit -m "$MSG"',
      'mapfile -t L < msg.txt; git commit -m "${L[0]}"',
      'cat msg.txt | read -r MSG; git commit -m "$MSG"',
      'while read -r l; do git commit -m "$l"; done <<< "Ahoy"',
      'while read -r l; do git commit -m "$l"; done < msg.txt',
      'f() { local MSG=Ahoy; git commit -m "$MSG"; }; f',
      "function f { local MSG=Ahoy; git commit -m \"$MSG\"; }; f",
      "echo Ahoy | timeout 5 xargs git commit -m",
      "echo Ahoy > new.txt && git commit -F new.txt",
      "printf 'Fix\\n\\nAhoy' >> new.txt; git commit -F new.txt",
      "echo Ahoy | tee new.txt; git commit -F new.txt",
      "echo Ahoy >| new.txt; git commit -F new.txt",
      "echo Ahoy >|new.txt && git commit -F new.txt",
      "echo Ahoy 1>| new.txt; git commit -F new.txt",
    ];
    for (const command of blocks) assert.equal(verdict(term(command, { workdir: dir })).decision, "block", command);
    const passes = [
      "< plain.txt git commit -F -",
      "cat plain.txt | git commit -F -",
      'read -r MSG < plain.txt; git commit -m "$MSG"',
      'while read -r l; do git commit -m "$l"; done < plain.txt',
      "echo Fix > new.txt && git commit -F new.txt",
      "echo Fix >| new.txt; git commit -F new.txt",
      "cat msg.txt | git commit -m Fix",
    ];
    for (const command of passes) assert.equal(verdict(term(command, { workdir: dir })).decision, "allow", command);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a command that runs a commit is still read, however it is wrapped", () => {
  const blocks = [
    `timeout 5 bash -c 'git commit -m "Ahoy"'`,
    "find . -name x -exec git commit -m Ahoy {} +",
    "env GIT_EDITOR=true git commit -m Ahoy",
    "nice -n 5 git commit -m Ahoy",
    "/usr/lib/git-core/git-commit -m Ahoy",
    `git -c core.pager='git commit -m Ahoy' log`,
    `git rebase -x 'git commit --amend -m Ahoy' HEAD~1`,
    `git -c alias.ci=commit ci -m Ahoy`,
    `ssh build 'git commit -m Ahoy'`,
    `eval 'git commit -m Ahoy'`,
    `node -e "require('child_process').execSync('git commit -m Ahoy')"`,
    "python3 <<'PY'\nimport os\nos.system('git commit -m Ahoy')\nPY",
  ];
  for (const command of blocks) assert.equal(verdict(term(command)).decision, "block", command);
});

test("a commit inside a substitution, subshell, group or loop is read", () => {
  const blocks = [
    "echo $(git commit -m Ahoy)",
    'echo "`git commit -m Ahoy`"',
    'x=$(git commit -m "Ahoy")',
    "(cd repo && git commit -m Ahoy)",
    "{ git commit -m Ahoy; }",
    "if git commit -m Ahoy; then echo ok; fi",
    'for m in Ahoy; do git commit -m "$m"; done',
    `gh pr create --title Fix --body "$(printf 'Fix\\nAvast')"`,
  ];
  for (const command of blocks) assert.equal(verdict(term(command)).decision, "block", command);
  assert.equal(verdict(term("echo '$(git commit -m Ahoy)'")).decision, "allow");
  assert.equal(verdict(term("node --test packages/shared/ # git commit ahoy cases")).decision, "block");
  assert.deepEqual(pirateWords("Fix\\n\\nAhoy\\tmatey"), ["Ahoy", "matey"]);
});

test("a message that reaches the commit through a group, a subshell, another fd or a function's arguments is read", () => {
  const dir = mkdtempSync(join(tmpdir(), "tool-guard-"));
  try {
    writeFileSync(join(dir, "msg.txt"), "Plain subject\n\nAhoy in the body\n");
    writeFileSync(join(dir, "plain.txt"), "Plain subject\n");
    const blocks = [
      "{ git commit -F -; } < msg.txt",
      "{ git commit -F - ; } 0< msg.txt",
      "(git commit -F -) < msg.txt",
      "( git commit -F - ) <msg.txt",
      "cat msg.txt | (git commit -F -)",
      "cat msg.txt | { git commit -F -; }",
      "{ cat msg.txt; } | git commit -F -",
      "(cat msg.txt) | git commit -F -",
      "{ echo Fix; cat msg.txt; } | gh pr create --title Fix --body-file -",
      "f() { git commit -F -; } < msg.txt; f",
      'read -r -u 3 MSG 3< msg.txt; git commit -m "$MSG"',
      'exec 3< msg.txt; read -u 3 MSG; git commit -m "$MSG"',
      "git commit -F /dev/fd/3 3< msg.txt",
      'function f() { git commit -m "$1"; }; f Ahoy',
      'f() { git commit -m "$*"; }; f Fixed it Ahoy',
      'f() { git commit -m "$@"; }\nf Ahoy',
      'set -- Ahoy; git commit -m "$1"',
      "cat msg.txt > new.txt; git commit -F new.txt",
      "cp msg.txt new.txt && git commit -F new.txt",
      "cat() { eval \"$1\"; }; cat 'git commit -m Ahoy'",
      'echo() { eval "$*"; }; echo git commit -m Ahoy',
      `LESSOPEN="|sh -c 'git commit -m Ahoy' %s" less msg.txt`,
      'mapfile -t L < <(cat msg.txt); git commit -m "${L[2]}"',
      "git commit -F <(cat msg.txt)",
      'F=new.txt; echo Ahoy > "$F"; git commit -F new.txt',
      'F=msg.txt; git commit -F "$F"',
      'D=.; git commit -F "${D}/msg.txt"',
    ];
    for (const command of blocks) assert.equal(verdict(term(command, { workdir: dir })).decision, "block", command);
    const passes = [
      "{ git commit -F -; } < plain.txt",
      "(git commit -F -) < plain.txt",
      "cat plain.txt | (git commit -F -)",
      "{ cat plain.txt; } | git commit -F -",
      'read -r -u 3 MSG 3< plain.txt; git commit -m "$MSG"',
      'function f() { git commit -m "$1"; }; f Fix',
      "cat plain.txt > new.txt; git commit -F new.txt",
      "cp plain.txt new.txt && git commit -F new.txt",
      "{ echo Ahoy; } > notes.txt",
      "cat msg.txt",
      'F=plain.txt; git commit -F "$F"',
      "git commit -F <(cat plain.txt)",
    ];
    for (const command of passes) assert.equal(verdict(term(command, { workdir: dir })).decision, "allow", command);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a message that reaches the commit through a duplicated descriptor or a compound command's redirection is read", () => {
  const dir = mkdtempSync(join(tmpdir(), "tool-guard-"));
  try {
    writeFileSync(join(dir, "msg.txt"), "Plain subject\n\nAhoy in the body\n");
    writeFileSync(join(dir, "plain.txt"), "Plain subject\n");
    const blocks = [
      "exec 4< msg.txt; git commit -F - <&4",
      "exec 4< msg.txt; git commit -F - 0<&4",
      "exec 4<msg.txt\ngit commit -F /dev/stdin <& 4",
      "exec 4< msg.txt; exec 5<&4; git commit -F - <&5",
      "exec 4< msg.txt; { git commit -F -; } <&4",
      "git commit -F - <&3 3< msg.txt",
      "exec 4< msg.txt; git commit -F /dev/fd/3 3<&4",
      "if true; then git commit -F -; fi < msg.txt",
      "if true\nthen\n  git commit -F -\nfi <msg.txt",
      "if false; then :; else gh pr create --title Fix --body-file -; fi < msg.txt",
      "if true; then { git commit -F -; }; fi < msg.txt",
      "case x in x) git commit -F -;; esac < msg.txt",
      "case x in\n  x) git commit -F - ;;\nesac 0< msg.txt",
      "while true; do git commit -F -; break; done < msg.txt",
      "for m in a; do git commit -F -; done < msg.txt",
      "cat msg.txt | if true; then git commit -F -; fi",
      "exec 4< msg.txt; if true; then git commit -F -; fi <&4",
    ];
    for (const command of blocks) assert.equal(verdict(term(command, { workdir: dir })).decision, "block", command);
    const passes = [
      "exec 4< plain.txt; git commit -F - <&4",
      "exec 4< msg.txt; git commit -F - <&5",
      "if true; then git commit -F -; fi < plain.txt",
      "case x in x) git commit -F -;; esac < plain.txt",
      "while true; do git commit -F -; break; done < plain.txt",
      "if true; then echo Ahoy; fi > notes.txt",
      "echo if done fi esac",
    ];
    for (const command of passes) assert.equal(verdict(term(command, { workdir: dir })).decision, "allow", command);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a commit among more groups than the guard can take apart is blocked", () => {
  const groups = Array.from({ length: 20 }, () => "(echo a; echo b)").join(" | ");
  const v = verdict(term(`${groups} | git commit -F -`));
  assert.equal(v.decision, "block");
  assert.match(v.reason, /more groups/);
  assert.equal(verdict(term(`${groups} | wc -l`)).decision, "allow");
});

test("names and plain words that look close are allowed", () => {
  assert.deepEqual(pirateWords("Rodger the crewman can't stop; yarn, arrow, eyes, layer, ARR report"), []);
  assert.deepEqual(pirateWords("arrr"), ["arrr"]);
});

test("a Claude Code hook's input shape is read too", () => {
  const v = verdict({ tool_name: "Bash", tool_input: { command: 'git commit -m "Blimey"' } });
  assert.equal(v.decision, "block");
});

test("splitCommands keeps quoted separators, heredoc bodies and `>|` with their command", () => {
  assert.deepEqual(splitCommands('git commit -m "a; b && c" && echo x'), ['git commit -m "a; b && c"', "echo x"]);
  assert.deepEqual(splitCommands("cat <<EOF\nx; y\nEOF\nls"), ["cat <<EOF\nx; y\nEOF", "ls"]);
  assert.deepEqual(splitCommands("echo a >| f.txt; echo b \\>| wc"), ["echo a >| f.txt", "echo b \\>", "wc"]);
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

test("a Claude Code hook that allows prints nothing, since Claude Code reads no `allow` decision", () => {
  const input = { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "ls" }, cwd: tmpdir() };
  const r = spawnSync(process.execPath, [SCRIPT], { input: JSON.stringify(input), encoding: "utf8" });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "");
});

test("a Claude Code hook that blocks exits 2 with the reason on stderr and a block decision on stdout", () => {
  const input = { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: 'git commit -m "Ahoy"' }, cwd: tmpdir() };
  const r = spawnSync(process.execPath, [SCRIPT], { input: JSON.stringify(input), encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /pirate words/);
  assert.equal(JSON.parse(r.stdout).decision, "block");
});

test("a Claude Code hook's cwd is where a relative message file is read from", () => {
  const dir = mkdtempSync(join(tmpdir(), "guard-cwd-"));
  try {
    writeFileSync(join(dir, "msg.txt"), "Ahoy, fixed the cart\n");
    const input = { tool_name: "Bash", tool_input: { command: "git commit -F msg.txt" }, cwd: dir };
    const r = spawnSync(process.execPath, [SCRIPT], { input: JSON.stringify(input), encoding: "utf8", cwd: tmpdir() });
    assert.equal(r.status, 2, r.stdout);
    assert.match(JSON.parse(r.stdout).reason, /"ahoy"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("unreadable input is a block", () => {
  const r = spawnSync(process.execPath, [SCRIPT], { input: "not json", encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.equal(JSON.parse(r.stdout).decision, "block");
});
