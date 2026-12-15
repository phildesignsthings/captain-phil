#!/usr/bin/env node
// The hand bots' tool guard. It holds one rule: no pirate words in the text of a
// `git commit` or a `gh pr create`. Pirate voice belongs in chat, and anything
// people at work read stays plain.
//
// It locks nothing else. The release folder, the managed scope and each bot's
// skills folder are read-only to the bots' macOS user, so file permissions do
// the locking.
//
// Input, on stdin, is one JSON object. Hermes' plugin hook sends
// {"tool_name", "args"}; a Claude Code hook sends {"tool_name", "tool_input"}.
// Both are read. The verdict is one JSON object on stdout:
//   {"decision": "allow"}                        exit 0
//   {"decision": "block", "reason": "..."}       exit 2, the reason also on stderr
// Exit 2 with the reason on stderr is the block format Claude Code hooks use,
// and Hermes shell hooks accept it too (docs: user-guide/features/hooks,
// "Shell Hooks"). Unreadable input is a block, because a policy hook that
// can't decide must not let the call through (docs: user-guide/features/hooks,
// "pre_tool_call").
//
// Node standard library only.
import { readFileSync, existsSync, realpathSync } from "node:fs";
import { resolve, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";

// Stage pirate (skills/all-hands/crewman/references/do-not-use.md) and the period
// words the greeting uses (skills/all-hands/crewman/references/lexicon.md). Each
// is matched as a whole word, case-insensitive. Words with an everyday sense
// ("port", "prize", "rum", "the company") are left out, so plain text never
// trips the rule. "Rodger" and "crewman" are names, not voice, and stay allowed.
export const PIRATE_WORDS = [
  "a+r+r+",
  "y+a+r+r*",
  "ahoy",
  "avast",
  "matey",
  "me hearties",
  "shiver me timbers",
  "shiver my timbers",
  "landlubber",
  "grog",
  "walk the plank",
  "davy jones",
  "yo[ -]ho",
  "scallywag",
  "hornswoggle",
  "blimey",
  "savvy\\?",
  "x marks the spot",
  "aye",
  "ye",
  "'sblood",
  "'zounds",
  "damme",
  "damnation seize",
  "blood and wounds",
  "plague take it",
  "a pox on",
  "split me",
  "'tis",
  "'twas",
  "an't",
  "messmate",
  "shipmate",
  "landman",
  "lubber",
  "larboard",
  "gentlemen of fortune",
  "upon the account",
  "pieces of eight",
  "doubloons?",
  "buccaneers?",
  "belly-timber",
  "made governor of an island",
  "brethren of the coast",
];

// An apostrophe next to a word only stops a match inside a contraction ("o'ye",
// "ye'll"). A quote mark is not part of the word, so 'Ahoy' in single quotes is read,
// and a possessive ("Matey's") is still the word.
const PIRATE = new RegExp(`(?<!\\w|\\w')(?:${PIRATE_WORDS.join("|")})(?!\\w|'(?!s\\b)\\w)`, "gi");

// Every pirate word in a piece of text, in the order found. "ARR" in capitals is
// the revenue acronym, not the voice, so it passes. A written escape (`\n`, `\t`)
// separates words the way the character it stands for does.
export function pirateWords(text) {
  const plain = String(text).replace(/\\[nrt]/g, "  ");
  return [...plain.matchAll(PIRATE)].map((m) => m[0]).filter((w) => w !== "ARR");
}

/*
  Splits a shell command into its simple commands, keeping quotes and heredoc
  bodies with the command they belong to. It splits on ;, &, |, && and ||
  and on newlines outside quotes. A heredoc's body runs from the line after
  `<<WORD` to the line holding WORD, and joins the command that opened it.
  Each part carries the operator that ended it, so a pipe can be told apart.
*/
function splitParts(command) {
  const out = [];
  let cur = "";
  let quote = null;
  const heredocs = [];
  const src = String(command);
  const finish = (sep) => {
    out.push({ text: cur.trim(), sep });
    cur = "";
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      cur += c;
      if (c === "\\" && quote === '"' && i + 1 < src.length) cur += src[++i];
      else if (c === quote) quote = null;
      continue;
    }
    if (c === "\\" && i + 1 < src.length) {
      cur += c + src[++i];
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      cur += c;
      continue;
    }
    if (c === "<" && src[i + 1] === "<" && src[i + 2] !== "<") {
      const m = /^<<-?\s*(['"]?)([\w.-]+)\1/.exec(src.slice(i));
      if (m) {
        heredocs.push(m[2]);
        cur += m[0];
        i += m[0].length - 1;
        continue;
      }
    }
    if (c === "\n") {
      if (heredocs.length) {
        // The body belongs to the current command, up to each delimiter line.
        let rest = src.slice(i + 1);
        let body = "";
        while (heredocs.length) {
          const word = heredocs.shift();
          const end = new RegExp(`^\\s*${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "m").exec(rest);
          if (!end) {
            body += rest;
            rest = "";
            break;
          }
          body += rest.slice(0, end.index + end[0].length);
          rest = rest.slice(end.index + end[0].length);
        }
        cur += "\n" + body;
        i = src.length - rest.length - 1;
      }
      finish("\n");
      continue;
    }
    // `2>&1` and `&>file` are redirections, not the background operator.
    if (c === "&" && (src[i - 1] === ">" || src[i - 1] === "<" || src[i + 1] === ">")) {
      cur += c;
      continue;
    }
    if (c === "|" && src[i + 1] !== "|") {
      if (src[i + 1] === "&") i++;
      finish("|");
      continue;
    }
    if (c === ";" || c === "&" || c === "|") {
      if ((c === "&" || c === "|") && src[i + 1] === c) i++;
      finish(c);
      continue;
    }
    cur += c;
  }
  finish(null);
  return out;
}

export function splitCommands(command) {
  return splitParts(command).map((p) => p.text).filter(Boolean);
}

// The pipelines in a shell command: each is the list of simple commands joined by `|`.
export function splitPipelines(command) {
  const pipelines = [];
  let cur = [];
  for (const { text, sep } of splitParts(command)) {
    if (text) cur.push(text);
    if (sep !== "|" && cur.length) {
      pipelines.push(cur);
      cur = [];
    }
  }
  return pipelines;
}

// Shell words of one simple command, quotes removed. Good enough to find the
// program, its subcommand and its message flags; the text scan reads the raw
// command, so nothing hides in quoting.
export function shellWords(command) {
  const words = [];
  let cur = "";
  let quote = null;
  let any = false;
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === "\\" && quote === '"' && i + 1 < command.length) cur += command[++i];
      else cur += c;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      any = true;
      continue;
    }
    if (c === "\\" && i + 1 < command.length) {
      cur += command[++i];
      any = true;
      continue;
    }
    if (/\s/.test(c)) {
      if (cur || any) words.push(cur);
      cur = "";
      any = false;
      if (c === "\n") break; // a heredoc body is text, not words
      continue;
    }
    if (c === "#" && !cur && !any) break; // a comment runs to the end of the line
    cur += c;
  }
  if (cur || any) words.push(cur);
  return words;
}

const GIT_OPTIONS_WITH_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env"]);
const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=/;

// Where a simple command's program sits, past variable assignments and
// wrappers such as `env` and `sudo`, in any order.
function programIndex(words) {
  let i = 0;
  for (;;) {
    while (i < words.length && ASSIGNMENT.test(words[i])) i++;
    if (i < words.length && ["command", "env", "exec", "sudo", "nohup"].includes(words[i])) i++;
    else return i;
  }
}

const baseName = (word) => String(word ?? "").split("/").pop();

// The program a simple command runs, without its folder.
export function programOf(words) {
  return baseName(words[programIndex(words)]);
}

// The subcommand of a git command that starts at words[0], past its global
// options, and where it sits. A word git has no subcommand by is not a call to git.
function gitSubcommand(words) {
  for (let j = 1; j < words.length; j++) {
    const w = words[j];
    if (GIT_OPTIONS_WITH_VALUE.has(w)) {
      j++;
      continue;
    }
    if (w.startsWith("-")) continue;
    return /^[a-z][a-z0-9-]*$/.test(w) ? { name: w, at: j } : null;
  }
  return null;
}

// The plain words of a gh command that starts at words[0]: its command and subcommand first.
function ghWords(words) {
  const rest = words.slice(1);
  const plain = rest.filter((w, j) => !w.startsWith("-") && !["-R", "--repo"].includes(rest[j - 1]));
  return /^[a-z][a-z-]*$/.test(plain[0] ?? "") ? plain : [];
}

// Which publishing command a simple command is, if any: "git commit", "gh pr create" or null.
export function publishingCommand(words) {
  const here = words.slice(programIndex(words));
  const program = baseName(here[0]);
  if (program === "git-commit") return "git commit";
  if (program === "git") return gitSubcommand(here)?.name === "commit" ? "git commit" : null;
  if (program === "gh") {
    const [command, sub] = ghWords(here);
    return command === "pr" && sub === "create" ? "gh pr create" : null;
  }
  return null;
}

// What a publishing command reads its message or body from: files, a commit
// template, and stdin, named "-" or "/dev/stdin".
const STDIN_NAMES = ["-", "/dev/stdin", "/dev/fd/0"];
function messageSources(kind, words) {
  const flags = kind === "git commit" ? ["-F", "--file", "-t", "--template"] : ["-F", "--body-file"];
  const files = [];
  for (let j = 0; j < words.length; j++) {
    const w = words[j];
    for (const flag of flags) {
      if (w === flag && j + 1 < words.length) files.push(words[j + 1]);
      else if (flag.startsWith("--") && w.startsWith(`${flag}=`)) files.push(w.slice(flag.length + 1));
      else if (!flag.startsWith("--") && w.startsWith(flag) && w.length > 2) files.push(w.slice(2));
    }
  }
  return files.filter(Boolean);
}

// Files a publishing command reads its message or body from.
export function messageFiles(kind, words) {
  return messageSources(kind, words).filter((f) => !STDIN_NAMES.includes(f));
}

// Files sent to a command's stdin with `<`.
function stdinFiles(words) {
  const files = [];
  for (let j = 0; j < words.length; j++) {
    const m = /^0?<(?![<(&])(.*)$/s.exec(words[j]);
    if (m && m[1]) files.push(m[1]);
    else if (m && j + 1 < words.length) files.push(words[j + 1]);
  }
  return files;
}

/*
  The verdict for one tool call. `cwd` resolves a relative message file.

  Every tool sits on one of three lists, and a tool on none of them is read
  the strict way.
  - Content tools write, patch, read, search or fetch text and run nothing,
    so they always pass, whatever their text says about commits.
  - Command tools run what they are given. A shell command is split into
    pipelines and simple commands. A `git commit` or `gh pr create` among them
    is read with its heredoc body, any message file or template it names, the
    variables it uses, and, when it reads its message from stdin, whatever is
    piped or redirected in. Any other simple command is read whole only when it
    runs commands it's handed as text: `bash -c`, `python3 -c`, a heredoc to an
    interpreter, `eval`, `ssh`, or a git subcommand that isn't read-only. Read-only
    git (`log`, `show`, `diff`, `grep`, `blame`) and programs that only read or
    edit text (`grep`, `sed`, a script given a file) pass. A code snippet is read
    whole, because there is no shell to split. process_manage runs a command only
    when it writes to a process's stdin, so only `write` and `submit` are read,
    both ways, since that process may be a shell or a REPL.
  - Any other tool, including one added after this list was written, has
    every string in its arguments read whole, nested ones included. A tool
    the guard doesn't know is blocked on the same text a code snippet is,
    rather than let through.
*/
const SHELL_TOOLS = ["terminal", "Bash", "bash", "shell"];
const CODE_TOOLS = ["execute_code", "browser_exec"];
const STDIN_ACTIONS = ["write", "submit"];
const CONTENT_TOOLS = [
  // Hermes
  "read_file", "write_file", "patch", "search_files",
  "web_search", "web_extract",
  "vision_analyze", "video_analyze", "image_generate", "video_generate",
  "skills_list", "skill_view", "skill_manage",
  "memory", "todo_list", "session_search", "clarify", "text_to_speech",
  "kanban_show", "kanban_list", "kanban_complete", "kanban_block", "kanban_request_review",
  "kanban_request_changes", "kanban_heartbeat", "kanban_comment", "kanban_create", "kanban_link",
  "kanban_unblock", "kanban_attach", "kanban_attach_url", "kanban_attachments",
  // Claude Code
  "Read", "Write", "Edit", "MultiEdit", "NotebookEdit", "Glob", "Grep",
  "WebFetch", "WebSearch", "TodoWrite",
];

// Programs that only print or search the text they're given. A simple command
// that runs one of them passes even when its text names a commit.
const TEXT_PROGRAMS = ["echo", "printf", "grep", "egrep", "fgrep", "rg", "ag", "cat", "head", "tail", "wc", "less"];

const NAMES_GIT_COMMIT = /\bgit\b[\s\S]{0,80}?\bcommit\b/;
const NAMES_PR_CREATE = /\bgh\b[\s\S]{0,40}?\bpr\b[\s\S]{0,20}?\bcreate\b/;

function namedKind(text) {
  return NAMES_GIT_COMMIT.test(text) ? "git commit" : NAMES_PR_CREATE.test(text) ? "gh pr create" : null;
}

// Every string in a tool's arguments, nested objects and arrays included.
function stringsIn(value, out = []) {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) stringsIn(v, out);
  else if (value && typeof value === "object") for (const v of Object.values(value)) stringsIn(v, out);
  return out;
}

function readWhole(text, where, found) {
  const kind = namedKind(text);
  if (kind) for (const w of pirateWords(text)) found.push({ kind, where, word: w });
}

// Programs that run commands they're handed as text. A shell or interpreter does
// when it gets code in a flag or on stdin rather than a script file; the command
// runners always do.
const SHELLS = ["bash", "sh", "zsh", "dash", "ksh", "mksh", "ash", "fish", "csh", "tcsh"];
const INTERPRETER = /^(python[\d.]*|node|nodejs|deno|bun|perl|ruby|php|lua|osascript|pwsh|Rscript)$/;
const CODE_FLAG = /^(-[A-Za-z]*[cerEp]|--(eval|print|command))$/;
const COMMAND_RUNNERS = ["eval", "ssh", "su", "doas", "runuser", "watch"];
// Launchers that add the text piped into them to the command they run.
const STDIN_ARG_PROGRAMS = ["xargs", "parallel"];
// git and gh subcommands that only read. One of them passes even when its
// arguments name a commit, as `git log --grep commit` does.
const READ_ONLY_GIT = [
  "log", "show", "diff", "grep", "blame", "annotate", "status", "shortlog", "whatchanged",
  "reflog", "describe", "rev-parse", "rev-list", "ls-files", "ls-tree", "cat-file", "name-rev", "help",
];
const READ_ONLY_GH = [
  "pr view", "pr list", "pr diff", "pr checks", "pr status", "issue view", "issue list", "issue status",
  "repo view", "run view", "run list", "release view", "release list", "search", "browse", "status",
];

// Whether a shell or interpreter, given these arguments, runs code from a flag or
// stdin. A script file named first runs the file, which the guard can't read.
function runsGivenCode(args) {
  if (args.some((a) => CODE_FLAG.test(a))) return true;
  for (let j = 0; j < args.length; j++) {
    const a = args[j];
    if (/^\d*(<|>|&>)/.test(a)) {
      if (/^\d*(<|>>?|&>>?)$/.test(a)) j++; // a redirection, and the file after it
      continue;
    }
    if (a === "-") return true;
    if (!a.startsWith("-")) return false;
  }
  return true;
}

// Whether the git command at words[k] only reads. Config given on the command
// line (`-c`, or a GIT_ variable set before it) can run a command, so it doesn't count.
function gitReadsOnly(words, k) {
  const here = words.slice(k);
  const sub = gitSubcommand(here);
  if (!sub || !READ_ONLY_GIT.includes(sub.name)) return false;
  if (here.slice(1, sub.at).some((w) => w === "-c" || w.startsWith("--config-env"))) return false;
  if (sub.name === "grep" && here.some((w) => /^(-O|--open-files-in-pager)/.test(w))) return false;
  return !namedKind(words.slice(0, k).join(" "));
}

function ghReadsOnly(here) {
  const [command, sub] = ghWords(here);
  return READ_ONLY_GH.includes(command) || READ_ONLY_GH.includes(`${command} ${sub}`);
}

// The publishing command a simple command runs, wherever it sits: first, or behind
// a launcher such as `xargs`, `timeout`, `nice`, `find -exec` or `uv run`.
function findPublishing(words) {
  const start = programIndex(words);
  if (TEXT_PROGRAMS.includes(baseName(words[start]))) return null;
  for (let k = start; k < words.length; k++) {
    const here = words.slice(k);
    const name = baseName(here[0]);
    if (!["git", "gh", "git-commit"].includes(name)) continue;
    const kind = publishingCommand(here);
    if (kind) return { kind, words: here };
    if ((name === "git" && gitSubcommand(here)) || (name === "gh" && ghWords(here).length)) return null;
  }
  return null;
}

// Whether a simple command that isn't itself a commit runs other commands: a shell
// or interpreter given code, a command runner such as `eval` or `ssh`, or a git or
// gh subcommand that isn't read-only. Any other program passes, even when its
// arguments name a commit, because it only reads, edits or prints them.
function runsCommands(words) {
  const start = programIndex(words);
  if (TEXT_PROGRAMS.includes(baseName(words[start]))) return false;
  for (let k = start; k < words.length; k++) {
    const here = words.slice(k);
    const name = baseName(here[0]);
    if (name === "git" && gitSubcommand(here)) return !gitReadsOnly(words, k);
    if (name === "gh" && ghWords(here).length) return !ghReadsOnly(here);
    if ((SHELLS.includes(name) || INTERPRETER.test(name)) && runsGivenCode(here.slice(1))) return true;
    if (COMMAND_RUNNERS.includes(name) && (k === start || !words[k - 1].startsWith("-"))) return true;
  }
  return false;
}

/*
  What each shell variable set in a command could hold, so a message passed as
  "$MSG" is read. A variable holds the whole simple command that sets it: an
  assignment or `export`, and `read`, `printf -v`, `mapfile` and `readarray`
  with whatever is piped or redirected into them.
*/
export function shellVariables(command) {
  const vars = new Map();
  const add = (name, value) => vars.set(name, (vars.has(name) ? `${vars.get(name)}\n` : "") + value);
  for (const pipeline of splitPipelines(command)) {
    pipeline.forEach((simple, i) => {
      const words = commandWords(simple);
      const text = pipeline.slice(0, i + 1).join("\n");
      let j = 0;
      for (; j < words.length && ASSIGNMENT.test(words[j]); j++) add(ASSIGNMENT.exec(words[j])[1], text);
      const program = words[j];
      const args = words.slice(j + 1);
      if (["export", "declare", "local", "readonly", "typeset"].includes(program)) {
        for (const w of args) if (ASSIGNMENT.test(w)) add(ASSIGNMENT.exec(w)[1], text);
      } else if (["read", "mapfile", "readarray"].includes(program)) {
        for (const w of args) if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(w)) add(w, text);
      } else if ((program === "printf" && args[0] === "-v") || program === "for" || program === "select") {
        const name = program === "printf" ? args[1] : args[0];
        if (name) add(name, text);
      }
    });
  }
  return vars;
}

// Shell text followed by the value of every variable it uses, and of the variables those use.
function withVariables(text, vars, seen = new Set()) {
  let out = text;
  for (const [, name] of text.matchAll(/\$\{?([A-Za-z_][A-Za-z0-9_]*)/g)) {
    if (seen.has(name) || !vars.has(name)) continue;
    seen.add(name);
    out += `\n${withVariables(vars.get(name), vars, seen)}`;
  }
  return out;
}

function readCommand(command, base, found, vars = shellVariables(command)) {
  for (const pipeline of splitPipelines(command)) {
    pipeline.forEach((simple, i) => {
      readSimple(simple, pipeline.slice(0, i), base, vars, found);
      for (const inner of substitutions(simple)) readCommand(inner, base, found, vars);
    });
  }
}

// The commands inside `$(…)`, `<(…)`, `>(…)` and backticks, which run before the
// command they sit in. Single quotes keep them as text.
function substitutions(text) {
  const out = [];
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote === "'") {
      if (c === "'") quote = null;
      continue;
    }
    if (c === "\\") i++;
    else if (c === "'" && !quote) quote = "'";
    else if (c === '"') quote = quote ? null : '"';
    else if ("$<>".includes(c) && text[i + 1] === "(" && text[i + 2] !== "(") {
      let depth = 0;
      let j = i + 1;
      for (; j < text.length; j++) {
        if (text[j] === "(") depth++;
        else if (text[j] === ")" && --depth === 0) break;
      }
      out.push(text.slice(i + 2, j));
      i = j;
    } else if (c === "`") {
      const j = text.indexOf("`", i + 1);
      if (j < 0) break;
      out.push(text.slice(i + 1, j));
      i = j;
    }
  }
  return out;
}

// A simple command's words, past the shell keywords and grouping that can open
// it (`if`, `then`, `do`, `!`, `{`, and a subshell's `(`).
const OPENERS = ["(", "{", "!", "if", "then", "else", "elif", "do", "while", "until", "time"];
function commandWords(simple) {
  const words = shellWords(simple);
  let i = 0;
  while (i < words.length && OPENERS.includes(words[i])) i++;
  const rest = words.slice(i);
  if (rest[0]?.startsWith("(")) rest[0] = rest[0].replace(/^\(+/, "");
  return rest;
}

// One simple command, with the commands piped into it (`upstream`).
function readSimple(simple, upstream, base, vars, found) {
  const words = commandWords(simple);
  const text = withVariables(simple, vars);
  const piped = upstream.map((s) => withVariables(s, vars));
  const publishing = findPublishing(words);
  if (!publishing) {
    if (runsCommands(words)) readWhole([...piped, text].join("\n"), "the command", found);
    return;
  }
  const { kind } = publishing;
  const read = (t, where) => {
    for (const w of pirateWords(t)) found.push({ kind, where, word: w });
  };
  read(text, "the command");
  const sources = messageSources(kind, publishing.words);
  const files = sources.filter((f) => !STDIN_NAMES.includes(f));
  if (sources.some((f) => STDIN_NAMES.includes(f)) || STDIN_ARG_PROGRAMS.includes(programOf(words))) {
    for (const p of piped) read(p, "the text piped in");
    files.push(...stdinFiles(publishing.words));
  }
  for (const file of files) {
    const path = isAbsolute(file) ? file : resolve(base, file);
    if (!existsSync(path)) continue;
    let content;
    try {
      content = readFileSync(path, "utf8");
    } catch {
      continue;
    }
    read(content, file);
  }
}

export function verdict(input, cwd = process.cwd()) {
  const tool = input?.tool_name ?? "";
  const args = input?.args ?? input?.tool_input ?? {};
  const found = [];
  const base = typeof args.workdir === "string" && args.workdir ? args.workdir : cwd;
  if (CONTENT_TOOLS.includes(tool)) return { decision: "allow" };
  if (SHELL_TOOLS.includes(tool) && typeof args.command === "string") {
    readCommand(args.command, base, found);
  } else if (tool === "process_manage" && !STDIN_ACTIONS.includes(args.action)) {
    // list, poll, log, wait, kill, close and handoff send nothing to a process.
  } else if (tool === "process_manage" && typeof args.data === "string") {
    readCommand(args.data, base, found);
    readWhole(args.data, "the process_manage call", found);
  } else if (CODE_TOOLS.includes(tool)) {
    readWhole(stringsIn(args).join("\n"), `the ${tool} call`, found);
  } else {
    // A tool on no list, read the same way as a code snippet.
    readWhole(stringsIn(args).join("\n"), `the ${tool || "tool"} call`, found);
  }
  if (!found.length) return { decision: "allow" };
  const words = [...new Set(found.map((f) => f.word.toLowerCase()))];
  const kinds = [...new Set(found.map((f) => f.kind))];
  return {
    decision: "block",
    reason:
      `Blocked: pirate words in ${kinds.join(" and ")} text (${words.map((w) => `"${w}"`).join(", ")}). ` +
      `Pirate voice stays in chat; commit messages and pull requests are plain. Rewrite the text ` +
      `in plain words and run it again.`,
  };
}

function main() {
  let input;
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
  } catch (error) {
    const reason = `Blocked: the tool guard could not read its input (${error.message}), so it can't clear the call.`;
    process.stdout.write(JSON.stringify({ decision: "block", reason }) + "\n");
    process.stderr.write(reason + "\n");
    process.exit(2);
  }
  const result = verdict(input);
  process.stdout.write(JSON.stringify(result) + "\n");
  if (result.decision === "block") {
    process.stderr.write(result.reason + "\n");
    process.exit(2);
  }
}

// Real paths on both sides, so a symlinked install still runs (AGENTS.md, the main-module rule).
const self = realpathSync(fileURLToPath(import.meta.url));
const entry = process.argv[1] ? (() => { try { return realpathSync(process.argv[1]); } catch { return null; } })() : null;
if (entry === self) main();
