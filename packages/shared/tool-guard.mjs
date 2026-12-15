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

const PIRATE = new RegExp(`(?<![\\w'])(?:${PIRATE_WORDS.join("|")})(?![\\w'])`, "gi");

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

// Which publishing command a simple command is, if any: "git commit", "gh pr create" or null.
export function publishingCommand(words) {
  let i = 0;
  while (i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i])) i++;
  while (i < words.length && ["command", "env", "exec", "sudo", "nohup"].includes(words[i])) i++;
  const program = (words[i] ?? "").split("/").pop();
  const rest = words.slice(i + 1);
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

  Only tools that run a command are read. The terminal tool's command is split
  into simple commands, and only a `git commit` or `gh pr create` among them
  is read, with its heredoc body and any message file it names. A code tool's
  snippet (Python that shells out) is read whole when it names one of the two
  commands, because there is no shell to split. Every other tool passes:
  writing, patching, reading or searching text that mentions a commit runs
  nothing.
*/
const SHELL_TOOLS = ["terminal", "Bash", "bash", "shell"];
const CODE_TOOLS = ["execute_code"];

export function verdict(input, cwd = process.cwd()) {
  const tool = input?.tool_name ?? "";
  const args = input?.args ?? input?.tool_input ?? {};
  const found = [];
  const base = typeof args.workdir === "string" && args.workdir ? args.workdir : cwd;
  const command = typeof args.command === "string" ? args.command : null;
  if (command !== null && SHELL_TOOLS.includes(tool)) {
    for (const simple of splitCommands(command)) {
      const words = shellWords(simple);
      const kind = publishingCommand(words);
      if (!kind) continue;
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
  } else if (CODE_TOOLS.includes(tool)) {
    const text = Object.values(args)
      .filter((v) => typeof v === "string")
      .join("\n");
    const kind = /\bgit\b[\s\S]{0,80}?\bcommit\b/.test(text)
      ? "git commit"
      : /\bgh\b[\s\S]{0,40}?\bpr\b[\s\S]{0,20}?\bcreate\b/.test(text)
        ? "gh pr create"
        : null;
    if (kind) for (const w of pirateWords(text)) found.push({ kind, where: `the ${tool} call`, word: w });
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
