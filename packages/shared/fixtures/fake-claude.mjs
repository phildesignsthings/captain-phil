#!/usr/bin/env node
// A stand-in for the interactive harness, for fuel-meter.test.mjs. It runs in a tmux pane the
// way the real one does: a one-time notice closed by Escape, then the input prompt, then the
// usage screen when `/usage` and Enter arrive. FAKE_SCREEN names the screen to print, and
// FAKE_MODE=trust shows a folder-trust question instead, which the meter must never answer.
import { readFileSync } from "node:fs";

const screen = process.env.FAKE_SCREEN ? readFileSync(process.env.FAKE_SCREEN, "utf8") : "";
const out = (s) => process.stdout.write(s.replace(/\n/g, "\r\n"));
const clear = () => process.stdout.write("\x1b[2J\x1b[H");

process.stdin.setRawMode(true);
process.stdin.resume();
process.stdin.setEncoding("utf8");

let state = process.env.FAKE_MODE === "trust" ? "trust" : "notice";
let typed = "";

function prompt() {
  clear();
  out(" Stand-in harness\n\n" + "─".repeat(60) + "\n❯ " + typed + "\n" + "─".repeat(60) + "\n  ? for shortcuts\n");
}

if (state === "trust") {
  out(" Do you trust the files in this folder?\n\n  ❯ 1. Yes, proceed\n    2. No, exit\n\n  Enter to confirm · Esc to cancel\n");
} else {
  out(" A one-time notice\n\n  ❯ Apply\n    Keep\n\n  enter to confirm · esc to close\n");
}

process.stdin.on("data", (key) => {
  if (state === "trust") return;
  if (state === "notice") {
    if (key === "\x1b") {
      state = "prompt";
      prompt();
    }
    return;
  }
  if (state === "usage") {
    if (key === "\x1b") {
      state = "prompt";
      typed = "";
      prompt();
    }
    return;
  }
  if (key === "\r") {
    if (typed === "/usage") {
      state = "usage";
      clear();
      out(screen);
    } else {
      typed = "";
      prompt();
    }
    return;
  }
  typed += key;
  prompt();
});
