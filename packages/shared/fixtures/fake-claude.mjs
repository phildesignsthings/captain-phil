#!/usr/bin/env node
// A stand-in for the interactive harness, for fuel-meter.test.mjs. It runs in a tmux pane the
// way the real one does: a one-time notice closed by Escape, then the input prompt, then the
// usage screen when `/usage` and Enter arrive. FAKE_SCREEN names the screen to print, and
// FAKE_MODE=trust shows a folder-trust question instead, which the meter must never answer.
//
// FAKE_TAB draws the screen inside a settings panel with a row of tabs, opened on the tab it
// names. The right arrow steps to the next tab, and only Usage shows FAKE_SCREEN. FAKE_LIT=0
// draws that row with no highlight on the tab showing. `auth status --json` answers signed in, or
// signed out with FAKE_AUTH=out.
import { readFileSync } from "node:fs";

if (process.argv[2] === "auth") {
  process.stdout.write(JSON.stringify({ loggedIn: process.env.FAKE_AUTH !== "out" }) + "\n");
  process.exit(0);
}

const screen = process.env.FAKE_SCREEN ? readFileSync(process.env.FAKE_SCREEN, "utf8") : "";
const TABS = ["Status", "Config", "Usage", "Stats"];
let tab = process.env.FAKE_TAB ? TABS.indexOf(process.env.FAKE_TAB) : -1;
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

function usage() {
  clear();
  if (tab < 0) return out(screen);
  const name = (t, i) => (i === tab && process.env.FAKE_LIT !== "0" ? `\x1b[1m\x1b[48;5;153m ${t} \x1b[0m` : ` ${t} `);
  out(`  \x1b[1mSettings\x1b[0m ${TABS.map(name).join(" ")}\n\n`);
  out(TABS[tab] === "Usage" ? screen : `  ${TABS[tab]} panel\n\n  Session\n  Estimated cost:         $0.0000\n`);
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
    if (key === "\x1b[C" && tab >= 0) {
      tab = (tab + 1) % TABS.length;
      usage();
    } else if (key === "\x1b") {
      state = "prompt";
      typed = "";
      prompt();
    }
    return;
  }
  if (key === "\r") {
    if (typed === "/usage") {
      state = "usage";
      usage();
    } else {
      typed = "";
      prompt();
    }
    return;
  }
  typed += key;
  prompt();
});
