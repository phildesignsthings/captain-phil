#!/usr/bin/env node
// A hook logger for agent spikes. It appends the JSON payload a hook command
// receives on stdin to a log, one payload per line, and prints `{}` so the
// harness reads it as a hook with nothing to say.
//
// The log is the path given as the first argument. With no argument, it is
// hook-payloads.jsonl in $SPIKE_CASE_DIR, the case folder run-case.mjs sets.
// Each payload carries its session id, so one log can serve several cases.
//
// Exits 0 whatever happens, because a logger that fails a hook changes the run
// it is measuring. A payload it could not write goes to stderr instead.
//
// Usage: node log-hook.mjs [<log file>]

import { appendFileSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

function main(argv) {
  const log = argv[0] ?? (process.env.SPIKE_CASE_DIR ? join(process.env.SPIKE_CASE_DIR, "hook-payloads.jsonl") : null);
  let payload = "";
  try {
    payload = readFileSync(0, "utf8").trim();
  } catch {
    // No stdin is a payload of nothing, and still a call worth a line.
  }
  const line = (payload ? payload.replace(/\n/g, " ") : "{}") + "\n";
  try {
    if (!log) throw new Error("no log path given and SPIKE_CASE_DIR is unset");
    appendFileSync(log, line);
  } catch (error) {
    process.stderr.write(`log-hook: ${error.message}; payload: ${line}`);
  }
  process.stdout.write("{}\n");
  return 0;
}

// A skill installs as .agents/skills/<name>/, and a harness's own skills folder
// links to it, so the entry path typed through the link never equals the
// already-resolved import.meta.url. Compare real paths, or the script exits 0
// having run nothing.
function invokedDirectly(moduleUrl) {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(moduleUrl));
  } catch {
    return false;
  }
}

if (invokedDirectly(import.meta.url)) process.exit(main(process.argv.slice(2)));
