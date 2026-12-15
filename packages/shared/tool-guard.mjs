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
// "ye'll"). A quote mark is not part of the word, so 'Ahoy' in single quotes is read.
const PIRATE = new RegExp(`(?<!\\w|\\w')(?:${PIRATE_WORDS.join("|")})(?!\\w|'\\w)`, "gi");

// Every pirate word in a piece of text, in the order found. "ARR" in capitals is
// the revenue acronym, not the voice, so it passes.
export function pirateWords(text) {
  return [...String(text).matchAll(PIRATE)].map((m) => m[0]).filter((w) => w !== "ARR");
}

/*
  Splits a shell command into its simple commands, keeping quotes and heredoc
  bodies with the command they belong to. It splits on ;, &, |, && and ||
  and on newlines outside quotes. A heredoc's body runs from the line after
  `<<WORD` to the line holding WORD, and joins the command that opened it.
*/
export function splitCommands(command) {
  const out = [];
  let cur = "";
  let quote = null;
  const heredocs = [];
  const src = String(command);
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
      out.push(cur);
      cur = "";
      continue;
    }
    if (c === ";" || c === "&" || c === "|") {
      out.push(cur);
      cur = "";
      if ((c === "&" || c === "|") && src[i + 1] === c) i++;
      continue;
    }
    cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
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
    cur += c;
  }
  if (cur || any) words.push(cur);
  return words;
}

const GIT_OPTIONS_WITH_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace"]);

// Where a simple command's program sits, past variable assignments and
// wrappers such as `env` and `sudo`.
function programIndex(words) {
  let i = 0;
  while (i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i])) i++;
  while (i < words.length && ["command", "env", "exec", "sudo", "nohup"].includes(words[i])) i++;
  return i;
}

// The program a simple command runs, without its folder.
export function programOf(words) {
  return (words[programIndex(words)] ?? "").split("/").pop();
}

// Which publishing command a simple command is, if any: "git commit", "gh pr create" or null.
export function publishingCommand(words) {
  const program = programOf(words);
  const rest = words.slice(programIndex(words) + 1);
  if (program === "git") {
    for (let j = 0; j < rest.length; j++) {
      const w = rest[j];
      if (GIT_OPTIONS_WITH_VALUE.has(w)) {
        j++;
        continue;
      }
      if (w.startsWith("-")) continue;
      return w === "commit" ? "git commit" : null;
    }
    return null;
  }
  if (program === "gh") {
    const plain = rest.filter((w, j) => !w.startsWith("-") && !["-R", "--repo"].includes(rest[j - 1]));
    return plain[0] === "pr" && plain[1] === "create" ? "gh pr create" : null;
  }
  return null;
}

// Files a publishing command reads its message or body from.
export function messageFiles(kind, words) {
  const flags = kind === "git commit" ? ["-F", "--file"] : ["-F", "--body-file"];
  const files = [];
  for (let j = 0; j < words.length; j++) {
    const w = words[j];
    for (const flag of flags) {
      if (w === flag && j + 1 < words.length) files.push(words[j + 1]);
      else if (flag.startsWith("--") && w.startsWith(`${flag}=`)) files.push(w.slice(flag.length + 1));
      else if (flag === "-F" && w.startsWith("-F") && w.length > 2) files.push(w.slice(2));
    }
  }
  return files.filter((f) => f && f !== "-");
}

/*
  The verdict for one tool call. `cwd` resolves a relative message file.

  Every tool sits on one of three lists, and a tool on none of them is read
  the strict way.
  - Content tools write, patch, read, search or fetch text and run nothing,
    so they always pass, whatever their text says about commits.
  - Command tools run what they are given. A shell command is split into
    simple commands. A `git commit` or `gh pr create` among them is read with
    its heredoc body and any message file it names. Any other simple command
    that names one of the two is read whole, unless its program only prints
    or searches text (`bash -c`, `python3 -c` and a heredoc to an interpreter
    are read; `grep` and `echo` are not). A code snippet is read whole,
    because there is no shell to split. process_manage runs a command only
    when it writes to a process's stdin, so only `write` and `submit` are read.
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

function readCommand(command, base, found) {
  for (const simple of splitCommands(command)) {
    const words = shellWords(simple);
    const kind = publishingCommand(words);
    if (!kind) {
      if (!TEXT_PROGRAMS.includes(programOf(words))) readWhole(simple, "the command", found);
      continue;
    }
    for (const w of pirateWords(simple)) found.push({ kind, where: "the command", word: w });
    for (const file of messageFiles(kind, words)) {
      const path = isAbsolute(file) ? file : resolve(base, file);
      if (!existsSync(path)) continue;
      let text;
      try {
        text = readFileSync(path, "utf8");
      } catch {
        continue;
      }
      for (const w of pirateWords(text)) found.push({ kind, where: file, word: w });
    }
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
