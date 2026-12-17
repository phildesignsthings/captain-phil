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
// {"tool_name", "args"}; a Claude Code hook sends {"tool_name", "tool_input", "cwd"}.
// Both are read, and a relative message file is read from `cwd` when it's given.
// The verdict is one JSON object on stdout:
//   {"decision": "allow"}                        exit 0
//   {"decision": "block", "reason": "..."}       exit 2, the reason also on stderr
// A Claude Code hook (its input names `hook_event_name`) gets no stdout on an allow,
// because Claude Code reads a top-level decision of only "approve" or "block".
// Exit 2 with the reason on stderr is the block format Claude Code hooks use,
// and Hermes shell hooks accept it too (docs: user-guide/features/hooks,
// "Shell Hooks"). Unreadable input is a block, because a policy hook that
// can't decide must not let the call through (docs: user-guide/features/hooks,
// "pre_tool_call").
//
// Node standard library only.
import { readFileSync, statSync, realpathSync } from "node:fs";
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
  let gtAt = -1; // where the last unquoted, unescaped `>` sits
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
    // `>|` writes a file even when noclobber is set; its `|` is not a pipe.
    if (c === "|" && gtAt === i - 1) {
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
    if (c === ">") gtAt = i;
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
  return fdInputs(words).filter(([fd]) => fd === "0").map(([, file]) => file);
}

// Files opened for reading on any descriptor, `< file`, `0<file`, `3< file`
// or `<> file`, as [descriptor, file] pairs.
function fdInputs(words) {
  const out = [];
  for (let j = 0; j < words.length; j++) {
    const m = /^(\d*)<>?(?![<(&])(.*)$/s.exec(words[j]);
    if (!m) continue;
    const file = m[2] || words[j + 1];
    if (file) out.push([m[1] || "0", file]);
  }
  return out;
}

// Descriptors `exec` opens for the rest of the call, `exec 3< msg.txt`, as a
// map of descriptor to files. `exec < file` makes the file every later
// command's stdin, and `exec 5<&3` gives descriptor 5 what 3 holds.
function execInputs(command) {
  const fds = new Map();
  for (const simple of splitCommands(command)) {
    const words = commandWords(simple);
    if (words[0] !== "exec") continue;
    for (const [fd, file] of fdInputs(words)) fds.set(fd, [...(fds.get(fd) ?? []), file]);
    for (const [to, from] of fdDups(words)) fds.set(to, [...(fds.get(to) ?? []), ...(fds.get(from) ?? [])]);
  }
  return fds;
}

// Descriptors a command copies from another for reading, `<&3`, `0<&3` or
// `<& 3`, as [descriptor, source descriptor] pairs.
function fdDups(words) {
  const out = [];
  for (let j = 0; j < words.length; j++) {
    const m = /^(\d*)<&(\d*)$/.exec(words[j]);
    if (!m) continue;
    const from = m[2] || (/^\d+$/.test(words[j + 1] ?? "") ? words[j + 1] : "");
    if (from) out.push([m[1] || "0", from]);
  }
  return out;
}

// The files a simple command can read on a descriptor: opened on it in the
// command, opened by an earlier `exec`, or copied onto it from another.
function filesOn(fd, words, opened, seen = new Set()) {
  if (seen.has(fd)) return [];
  seen.add(fd);
  return [
    ...fdInputs(words).filter(([n]) => n === fd).map(([, file]) => file),
    ...(opened.get(fd) ?? []),
    ...fdDups(words).filter(([to]) => to === fd).flatMap(([, from]) => filesOn(from, words, opened, seen)),
  ];
}

// The names a call defines for itself: functions (`f()`, `f ()`, `function f`)
// and aliases. A text program redefined this way runs whatever its body says.
function definedNames(command) {
  const names = new Set();
  for (const simple of splitCommands(command)) {
    const words = shellWords(simple);
    let i = 0;
    while (OPENERS.includes(words[i])) i++;
    const header = /^([A-Za-z_][\w.:-]*)\(\)$/.exec(words[i] ?? "");
    if (words[i] === "function" && words[i + 1]) names.add(words[i + 1].replace(/\(\)$/, ""));
    else if (header) names.add(header[1]);
    else if (words[i + 1] === "()") names.add(words[i]);
    else if (words[i] === "alias")
      for (const w of words.slice(i + 1)) {
        const m = /^([^=\s]+)=/.exec(w);
        if (m) names.add(m[1]);
      }
  }
  return names;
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
    piped or redirected in, files behind `cat` or `<` opened. A message file the
    same call writes or copies is read as the text that makes it. A group,
    subshell or compound command (`if … fi`, `case … esac`, a loop's `done`)
    passes its redirections and pipes to the commands inside, a file opened on
    another descriptor is read where `read -u`, `/dev/fd/N` or a copy such as
    `<&N` reads it, and a function's arguments are read where its body uses
    `$1` or `$@`.
    Any other simple command that names a commit is read whole, with what's
    piped into it, unless its program only prints or searches text (`echo`,
    `grep`) and the call hasn't redefined it. It fails closed:
    it is not asked whether the command runs the commit or only mentions it, so
    `git log --grep commit --grep <word>` blocks too. A code snippet is read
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

// Launchers that add the text piped into them to the command they run.
const STDIN_ARG_PROGRAMS = ["xargs", "parallel"];

// The publishing command a simple command runs, wherever it sits: first, or behind
// a launcher such as `xargs`, `timeout`, `nice`, `find -exec` or `uv run`. Every
// `git` and `gh` word is tried, so `find -name git -exec git commit` is found.
// `at` is where it starts in `words`.
function findPublishing(words, defined = new Set()) {
  const start = programIndex(words);
  if (onlyText(words, defined)) return null;
  for (let k = start; k < words.length; k++) {
    const here = words.slice(k);
    if (!["git", "gh", "git-commit"].includes(baseName(here[0]))) continue;
    const kind = publishingCommand(here);
    if (kind) return { kind, words: here, at: k };
  }
  return null;
}

// A simple command that only prints or searches text: a text program, not
// redefined by the call, with no variables set for it (`LESSOPEN` makes `less`
// run a command).
function onlyText(words, defined) {
  const start = programIndex(words);
  const program = baseName(words[start]);
  return TEXT_PROGRAMS.includes(program) && !defined.has(program) && !words.slice(0, start).some((w) => ASSIGNMENT.test(w));
}

// The files a simple command reads from: its arguments that aren't flags, and
// what `<` sends to its stdin. A name that isn't a file is skipped when read.
function namedFiles(words) {
  const args = words.slice(programIndex(words) + 1).filter((w) => !w.startsWith("-") && !/^\d*[<>]/.test(w));
  return [...args, ...stdinFiles(words)];
}

/*
  The files a command writes as it runs, each with the text of the simple
  commands that write it: a `>` or `>>` redirection, `tee`, and a copy (`cp`,
  `mv`, `ln`, `install`, `dd`). A message file made earlier in the same call
  doesn't exist yet when the guard reads it, so the text that makes it is read
  instead, with every file that text reads (`cat msg.txt > new.txt`).
*/
const COPY_PROGRAMS = ["cp", "mv", "ln", "install", "ditto", "rsync"];
function writtenFiles(command, base) {
  const written = new Map();
  const values = assignedValues(command);
  for (const pipeline of splitPipelines(command)) {
    pipeline.forEach((simple, i) => {
      const words = commandWords(simple);
      const program = programOf(words);
      const args = words.slice(programIndex(words) + 1).filter((w) => !w.startsWith("-") && !/^\d*[<>]/.test(w));
      const read = pipeline.slice(0, i + 1).flatMap((s) => namedFiles(commandWords(s)));
      const targets = [];
      for (let j = 0; j < words.length; j++) {
        const m = /^(?:\d*|&)>>?\|?(?![&(])(.*)$/s.exec(words[j]);
        if (m && m[1]) targets.push(m[1]);
        else if (m && j + 1 < words.length) targets.push(words[j + 1]);
      }
      if (program === "tee") targets.push(...args);
      if (COPY_PROGRAMS.includes(program) && args.length > 1) targets.push(args[args.length - 1]);
      if (program === "dd") {
        targets.push(...words.filter((w) => w.startsWith("of=")).map((w) => w.slice(3)));
        read.push(...words.filter((w) => w.startsWith("if=")).map((w) => w.slice(3)));
      }
      const text = [pipeline.slice(0, i + 1).join("\n"), ...read.flatMap((f) => fileTexts(f, base, written, values))].join("\n");
      for (const file of targets.flatMap((t) => expandNames(t, values))) {
        const path = isAbsolute(file) ? file : resolve(base, file);
        written.set(path, (written.has(path) ? `${written.get(path)}\n` : "") + text);
      }
    });
  }
  return written;
}

// What a file the command reads could hold: what's on disk now, and the text of
// any command in the same call that writes it. A name built from a variable the
// call sets to a plain value (`F=msg.txt`, then "$F") is tried with that value.
function fileTexts(file, base, written, values = new Map()) {
  const texts = [];
  for (const name of expandNames(file, values)) {
    const path = isAbsolute(name) ? name : resolve(base, name);
    if (written?.has(path)) texts.push(written.get(path));
    try {
      // Only a regular file: /dev/zero, a pipe or a tty would never end.
      if (statSync(path).isFile()) texts.push(readFileSync(path, "utf8"));
    } catch {
      // a missing or unreadable file holds no message
    }
  }
  return texts;
}

// The plain values a call gives its variables, `F=msg.txt` or `export F=msg.txt`.
function assignedValues(command) {
  const values = new Map();
  for (const simple of splitCommands(command))
    for (const word of shellWords(simple)) {
      const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(word);
      if (m) values.set(m[1], [...(values.get(m[1]) ?? []), m[2]]);
    }
  return values;
}

// A file name as written, and as each value its variables are given makes it.
function expandNames(name, values) {
  const out = new Set([name]);
  let frontier = [name];
  for (let round = 0; round < 4 && frontier.length && out.size < 32; round++)
    frontier = frontier.flatMap((n) => {
      const m = [...n.matchAll(/\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?/g)].find((x) => values.has(x[1]));
      if (!m) return [];
      const made = values.get(m[1]).map((v) => n.slice(0, m.index) + v + n.slice(m.index + m[0].length));
      for (const x of made) out.add(x);
      return made;
    });
  return [...out];
}

// The files a process substitution, `<(cat msg.txt)`, reads to feed the command it sits in.
function substitutionFiles(simple) {
  return substitutions(simple).flatMap((inner) => splitCommands(inner).flatMap((s) => namedFiles(commandWords(s))));
}

/*
  What each shell variable set in a command could hold, so a message passed as
  "$MSG" is read. A variable holds the whole simple command that sets it: an
  assignment or `export`, and `read`, `printf -v`, `mapfile` and `readarray`
  with whatever is piped or redirected into them, on any descriptor, a file
  sent in included, and any file `exec` opened. A `while read` loop's variable
  also holds what the loop's `done` is fed. The positional parameters (`$1`,
  `$@`, `$*`) hold every call of a function the command defines, and `set --`.
*/
export function shellVariables(command, base = process.cwd(), written = new Map()) {
  const vars = new Map();
  const add = (name, value) => vars.set(name, (vars.has(name) ? `${vars.get(name)}\n` : "") + value);
  const opened = [...execInputs(command).values()].flat();
  const values = assignedValues(command);
  const fed = (pipeline, i, words) =>
    [
      pipeline.slice(0, i + 1).join("\n"),
      ...[
        ...pipeline.slice(0, i).flatMap((s) => namedFiles(commandWords(s))),
        ...fdInputs(words).map(([, file]) => file),
        ...substitutionFiles(pipeline[i]),
        ...opened,
      ].flatMap((f) => fileTexts(f, base, written, values)),
    ].join("\n");
  const functions = definedNames(command);
  const positional = (text) => {
    for (const name of ["1", "2", "3", "4", "5", "6", "7", "8", "9", "@", "*"]) add(name, text);
  };
  let loopReads = [];
  for (const pipeline of splitPipelines(command)) {
    pipeline.forEach((simple, i) => {
      const words = commandWords(simple);
      const text = pipeline.slice(0, i + 1).join("\n");
      let j = 0;
      for (; j < words.length && ASSIGNMENT.test(words[j]); j++) add(ASSIGNMENT.exec(words[j])[1], text);
      const program = words[j];
      const args = words.slice(j + 1);
      if (functions.has(program)) positional(text);
      if (program === "set" && args.some((w) => w === "--" || !/^[-+]/.test(w))) positional(text);
      if (["export", "declare", "local", "readonly", "typeset"].includes(program)) {
        for (const w of args) if (ASSIGNMENT.test(w)) add(ASSIGNMENT.exec(w)[1], text);
      } else if (["read", "mapfile", "readarray"].includes(program)) {
        const names = args.filter((w) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(w));
        for (const name of names) add(name, fed(pipeline, i, words));
        if (["while", "until"].includes(shellWords(simple)[0])) loopReads.push(...names);
      } else if ((program === "printf" && args[0] === "-v") || program === "for" || program === "select") {
        const name = program === "printf" ? args[1] : args[0];
        if (name) add(name, text);
      } else if (program === "done") {
        for (const name of loopReads) add(name, fed(pipeline, i, words));
        loopReads = [];
      }
    });
  }
  return vars;
}

// Shell text followed by the value of every variable it uses, and of the variables those use.
function withVariables(text, vars, seen = new Set()) {
  let out = text;
  for (const [, name] of text.matchAll(/\$\{?([A-Za-z_][A-Za-z0-9_]*|[0-9@*])/g)) {
    if (seen.has(name) || !vars.has(name)) continue;
    seen.add(name);
    out += `\n${withVariables(vars.get(name), vars, seen)}`;
  }
  return out;
}

function readCommand(command, base, found, vars, written = writtenFiles(command, base), defined = definedNames(command)) {
  vars ??= shellVariables(command, base, written);
  const opened = execInputs(command);
  const values = assignedValues(command);
  for (const pipeline of splitPipelines(command)) {
    pipeline.forEach((simple, i) => {
      readSimple(simple, pipeline.slice(0, i), base, { vars, written, defined, opened, values }, found);
      for (const inner of substitutions(simple)) readCommand(inner, base, found, vars, written, defined);
    });
  }
  // A group, subshell or compound command is read again with its redirections and pipes on every command inside.
  const flat = flattenGroups(command);
  if (flat === null) {
    const kind = namedKind(command);
    if (kind) found.push({ kind, where: "the command", tooMany: true });
  } else if (flat !== command) readCommand(flat, base, found);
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
// it (`if`, `then`, `do`, `!`, `{`, and a subshell's `(`) and a function's
// header (`f()`, `f ()`, `function f`).
const OPENERS = ["(", "{", "!", "if", "then", "else", "elif", "do", "while", "until", "time"];
function commandWords(simple) {
  const words = shellWords(simple);
  let i = 0;
  for (;;) {
    if (OPENERS.includes(words[i])) i++;
    else if (/^[A-Za-z_][\w.:-]*\(\)$/.test(words[i] ?? "")) i++;
    else if (words[i + 1] === "()") i += 2;
    else if (words[i] === "function" && i + 1 < words.length) i += 2;
    else break;
  }
  const rest = words.slice(i);
  if (rest[0]?.startsWith("(")) rest[0] = rest[0].replace(/^\(+/, "");
  return rest;
}

// One simple command, with the commands piped into it (`upstream`). A publishing
// command is read with every place its message can come from. Any other command
// that names a commit is read whole, with what's piped into it, unless it only
// prints or searches text. Whether it runs the commit or only mentions it isn't
// asked: every runner left off a list would be a way through.
function readSimple(simple, upstream, base, { vars, written, defined, opened, values }, found) {
  const words = commandWords(simple);
  const text = withVariables(simple, vars);
  const piped = upstream.map((s) => withVariables(s, vars));
  const publishing = findPublishing(words, defined);
  if (!publishing) {
    if (!onlyText(words, defined)) readWhole([...piped, text].join("\n"), "the command", found);
    return;
  }
  const { kind } = publishing;
  const read = (t, where) => {
    for (const w of pirateWords(t)) found.push({ kind, where, word: w });
  };
  read(text, "the command");
  const sources = messageSources(kind, publishing.words);
  const files = sources.filter((f) => !STDIN_NAMES.includes(f));
  const launchedByStdin = words.slice(0, publishing.at).some((w) => STDIN_ARG_PROGRAMS.includes(baseName(w)));
  if (sources.some((f) => STDIN_NAMES.includes(f)) || launchedByStdin) {
    for (const p of piped) read(p, "the text piped in");
    files.push(...upstream.flatMap((s) => namedFiles(commandWords(s))), ...filesOn("0", words, opened));
  }
  // A message read from another descriptor, `-F /dev/fd/3`, is the file opened on it.
  for (const source of sources) {
    const fd = /^\/(?:dev\/fd|proc\/self\/fd)\/(\d+)$/.exec(source)?.[1];
    if (fd) files.push(...filesOn(fd, words, opened));
  }
  // A substitution, `-F <(cat msg.txt)` or `-m "$(cat msg.txt)"`, feeds it the files it reads.
  files.push(...substitutionFiles(simple));
  for (const file of files) for (const content of fileTexts(file, base, written, values)) read(withVariables(content, vars), file);
}

/*
  A group, `{ …; }`, a subshell, `( … )`, or a compound command, `if … fi`,
  `case … esac` or a loop ending in `done`, passes its redirections and pipes
  to the commands inside it: `{ git commit -F -; } < msg.txt` reads msg.txt.
  The reader goes one simple command at a time, so the call is read again with
  each group taken apart: its pipeline is written out once per command inside,
  each copy in the group's place with the group's redirections, input on the
  first command of the copy and output on the last. The innermost group goes
  first, so an outer group carries an inner one's commands. A call too big to
  take apart returns null, and is read whole.
*/
export function flattenGroups(command) {
  let src = String(command);
  for (let round = 0; round < 1000; round++) {
    const group = firstGroup(src);
    if (!group) return src;
    src = src.slice(0, group.start) + group.text + src.slice(group.end);
    if (src.length > 200_000) return null;
  }
  return null;
}

const REDIRECTIONS =
  /^(?:[ \t]*(?:\d*|&)(?:<<<|<<-?|<>|<&|<|>>?\|?|>&)[ \t]*(?:"(?:[^"\\]|\\.)*"|'[^']*'|[^\s;&|()<>]+))*/;

// The first group to close in `src`, which holds no other group, as the span of
// its pipeline and the text that replaces it.
function firstGroup(src) {
  const tokens = shellTokens(src);
  const stack = [];
  let pair = null;
  for (const t of tokens) {
    if (t.type === "open") {
      t.depth = stack.length;
      stack.push(t);
    } else if (t.type === "close") {
      const top = stack[stack.length - 1];
      // A `)` with no `(` open is text, as a `case` pattern's is, and so is any closer that doesn't match.
      if (!top || CLOSES[top.char] !== t.char) {
        t.type = "text";
        continue;
      }
      stack.pop();
      t.depth = stack.length;
      if (!pair) pair = { open: top, close: t };
    } else t.depth = stack.length;
  }
  if (!pair) return null;
  const { open, close } = pair;
  const depth = open.depth;
  const ends = (t) => t.type === "sep" && t.kind === "other" && t.depth === depth;
  let start = 0;
  let end = src.length;
  for (const t of tokens) {
    if (t.at >= open.at) break;
    if (ends(t)) start = t.at + t.len;
    else if (t.type === "open" && t.depth === depth - 1) start = t.at + t.len;
  }
  const redirs = REDIRECTIONS.exec(src.slice(close.at + close.len))[0];
  const after = close.at + close.len + redirs.length;
  for (const t of tokens) {
    if (t.at < after) continue;
    if (ends(t) || (t.type === "close" && t.depth === depth - 1)) {
      end = t.at;
      break;
    }
  }
  const input = [...redirs.matchAll(/[ \t]*(?:\d*|&)(?:<<<|<<-?|<>|<&|<)[ \t]*(?:"(?:[^"\\]|\\.)*"|'[^']*'|[^\s;&|()<>]+)/g)]
    .map((m) => m[0])
    .join("");
  const output = [...redirs.matchAll(/[ \t]*(?:\d*|&)(?:>>?\|?|>&)[ \t]*(?:"(?:[^"\\]|\\.)*"|'[^']*'|[^\s;&|()<>]+)/g)]
    .map((m) => m[0])
    .join("");
  // A heredoc on the group: its body follows the line, so each copy gets one.
  let body = "";
  const words = [...input.matchAll(/<<-?\s*(['"]?)([\w.-]+)\1/g)].map((m) => m[2]);
  if (words.length && src[end] === "\n") {
    let rest = src.slice(end + 1);
    for (const word of words) {
      const close = new RegExp(`^\\s*${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "m").exec(rest);
      const upTo = close ? close.index + close[0].length : rest.length;
      body += rest.slice(0, upTo);
      rest = rest.slice(upTo);
    }
    end += 1 + body.length;
    body = `\n${body}`;
  }
  const before = src.slice(start, open.at);
  const following = src.slice(after, end - body.length);
  const copies = splitPipelines(src.slice(open.at + open.len, close.at)).map((simples) => {
    const parts = [...simples];
    parts[0] += input;
    parts[parts.length - 1] += output;
    return `${before}${parts.join(" | ")}${following}${body}`;
  });
  const text = copies.length ? copies.join("\n") : `${before}${following}${body}`;
  return { start, end, text: src[end] && src[end] !== "\n" && body ? `${text}\n` : text };
}

/*
  The tokens that shape a shell command: separators, with pipes told apart, and
  the brackets and keywords that open and close a group, a subshell or a
  compound command. Quotes, `$(…)`, `${…}`,
  `<(…)`, `((…))`, backticks, comments and heredoc bodies are skipped, because
  their brackets and separators are text to the command they sit in.
*/
function shellTokens(src) {
  const tokens = [];
  const heredocs = [];
  const wordStart = (i) => i === 0 || /[\s;&|(!]/.test(src[i - 1]);
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "\\") i++;
    else if (c === "'") {
      const j = src.indexOf("'", i + 1);
      if (j < 0) break;
      i = j;
    } else if (c === '"') i = closingQuote(src, i);
    else if (c === "`") {
      const j = src.indexOf("`", i + 1);
      if (j < 0) break;
      i = j;
    } else if ("$<>".includes(c) && src[i + 1] === "(") i = closingBracket(src, i + 1);
    else if (c === "$" && src[i + 1] === "{") i = closingBracket(src, i + 1);
    else if (c === "(" && src[i + 1] === "(") i = closingBracket(src, i);
    else if (c === "#" && wordStart(i)) {
      const j = src.indexOf("\n", i);
      if (j < 0) break;
      i = j - 1;
    } else if (c === "<" && src.startsWith("<<<", i)) i += 2;
    else if (c === "<" && src[i + 1] === "<") {
      const m = /^<<-?\s*(['"]?)([\w.-]+)\1/.exec(src.slice(i));
      if (m) {
        heredocs.push(m[2]);
        i += m[0].length - 1;
      }
    } else if (c === "\n") {
      tokens.push({ type: "sep", kind: "other", at: i, len: 1 });
      let rest = src.slice(i + 1);
      while (heredocs.length) {
        const word = heredocs.shift();
        const close = new RegExp(`^\\s*${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "m").exec(rest);
        rest = close ? rest.slice(close.index + close[0].length) : "";
      }
      i = src.length - rest.length - 1;
    } else if (c === "|") {
      if (src[i - 1] === ">") continue; // `>|` is a redirection
      const len = src[i + 1] === "|" || src[i + 1] === "&" ? 2 : 1;
      tokens.push({ type: "sep", kind: src[i + 1] === "|" ? "other" : "pipe", at: i, len });
      i += len - 1;
    } else if (c === "&") {
      if (src[i - 1] === ">" || src[i - 1] === "<" || src[i + 1] === ">") continue;
      const len = src[i + 1] === "&" ? 2 : 1;
      tokens.push({ type: "sep", kind: "other", at: i, len });
      i += len - 1;
    } else if (c === ";") {
      const len = src[i + 1] === ";" ? 2 : 1;
      tokens.push({ type: "sep", kind: "other", at: i, len });
      i += len - 1;
    } else if (c === "{" && wordStart(i) && /\s/.test(src[i + 1] ?? "")) tokens.push({ type: "open", char: "{", at: i, len: 1 });
    else if (c === "}" && /[\s;&]/.test(src[i - 1] ?? "") && /^(?:$|[\s;&|<>)])/.test(src.slice(i + 1, i + 2)))
      tokens.push({ type: "close", char: "}", at: i, len: 1 });
    else if (c === "(") {
      if (src[i + 1] === ")") i++; // a function header's `()`
      else if (wordStart(i)) tokens.push({ type: "open", char: "(", at: i, len: 1 });
    } else if (c === ")") tokens.push({ type: "close", char: ")", at: i, len: 1 });
    else if (/[a-z]/.test(c) && !/[\w$.-]/.test(src[i - 1] ?? "")) {
      // A compound command's keyword opens or closes it when it starts a command; any other
      // word is skipped whole.
      const word = /[a-z]+/y;
      word.lastIndex = i;
      const w = word.exec(src)[0];
      const kind = Object.hasOwn(COMPOUND_OPEN, w) ? "open" : Object.values(COMPOUND_OPEN).includes(w) ? "close" : null;
      if (kind && /^(?:$|[\s;&|<>()])/.test(src.slice(i + w.length, i + w.length + 1)) && atCommand(src, i))
        tokens.push({ type: kind, char: w, at: i, len: w.length });
      i += w.length - 1;
    }
  }
  return tokens;
}

// The compound commands whose closing keyword can carry redirections for every command inside,
// as `fi < msg.txt` does, each with the keyword that closes it.
const COMPOUND_OPEN = { if: "fi", case: "esac", while: "done", until: "done", for: "done", select: "done" };
const CLOSES = { "{": "}", "(": ")", ...COMPOUND_OPEN };

// Whether the word at `i` starts a command: it opens the text, or follows a
// separator, a bracket, `!` or a keyword that a command follows (`then`, `do`).
const COMMAND_AFTER = ["then", "do", "else", "elif", "time"];
function atCommand(src, i) {
  let j = i - 1;
  while (j >= 0 && (src[j] === " " || src[j] === "\t")) j--;
  if (j < 0 || ";&|(){!\n".includes(src[j])) return true;
  const before = /[a-z]+$/.exec(src.slice(Math.max(0, j - 5), j + 1))?.[0];
  return COMMAND_AFTER.includes(before) && !/[\w$.-]/.test(src[j - before.length] ?? "") && atCommand(src, j - before.length + 1);
}

// Where the double quote opened at `i` closes, or the end of the text.
function closingQuote(src, i) {
  for (let j = i + 1; j < src.length; j++) {
    if (src[j] === "\\") j++;
    else if (src[j] === '"') return j;
  }
  return src.length;
}

// Where the bracket opened at `i` closes, past quotes and nested brackets of its kind.
function closingBracket(src, i) {
  const open = src[i];
  const shut = open === "(" ? ")" : "}";
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (c === "\\") j++;
    else if (c === "'") {
      const k = src.indexOf("'", j + 1);
      if (k < 0) return src.length;
      j = k;
    } else if (c === '"') j = closingQuote(src, j);
    else if (c === open) depth++;
    else if (c === shut && --depth === 0) return j;
  }
  return src.length;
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
  const words = [...new Set(found.filter((f) => f.word).map((f) => f.word.toLowerCase()))];
  const kinds = [...new Set(found.map((f) => f.kind))];
  if (!words.length)
    return {
      decision: "block",
      reason:
        `Blocked: this call runs ${kinds.join(" and ")} among more groups and subshells than the tool ` +
        `guard can take apart, so it can't clear the message. Run the commit or pull request as its own call.`,
    };
  return {
    decision: "block",
    reason:
      `Blocked: pirate words in ${kinds.join(" and ")} text (${words.map((w) => `"${w}"`).join(", ")}). ` +
      `Pirate voice stays in chat; commit messages and pull requests are plain. Rewrite the text ` +
      `in plain words and run it again. A command that only searches or reads is blocked too when ` +
      `it names a commit or pull request near one of these words, as \`git log --grep commit --grep <word>\` ` +
      `does: reword it so it doesn't, and search for the word alone.`,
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
  const result = verdict(input, typeof input?.cwd === "string" && input.cwd ? input.cwd : process.cwd());
  // Claude Code reads a top-level `decision` of only `approve` or `block`, and a clean exit
  // with no output as "go on", so its hooks get no stdout on an allow.
  const claudeCode = typeof input?.hook_event_name === "string";
  if (result.decision !== "block" && claudeCode) process.exit(0);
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
