"""The plugin's one pre_tool_call hook. It holds two rules.

1. No pirate words in commit or pull request text. The rule lives once, in
   packages/shared/tool-guard.mjs, so the Claude Code package can call the same script. This
   hook only decides whether a call could be a `git commit` or a `gh pr create`, and if so
   asks the script.
2. No `claude -p` from a hand bot's own shell. The bot runs under the host gateway, a
   LaunchDaemon, so that run can't read the keychain and isn't logged in, and the token in
   the bots' .env doesn't reach it. The claude_code tool runs Claude Code in the crew's
   logged-in tmux session instead. This rule is Hermes's alone, so it lives here.

A pre_tool_call callback can return {"action": "block", "message": ...}; one that raises or
runs past plugins.hook_callback_timeout blocks the tool, so this hook catches its own
errors and blocks when it can't decide (docs: user-guide/features/hooks, "pre_tool_call").
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from pathlib import Path

# The source tree keeps the script at packages/shared/, two folders above this plugin; the built
# package (scripts/build-packages.mjs) carries a byte-identical copy inside plugin/. resolve()
# follows the symlink a profile's plugins/ folder holds, back into the release.
PLUGIN_DIR = Path(__file__).resolve().parent
NODE_FALLBACKS = ["/opt/homebrew/bin/node", "/usr/local/bin/node"]
GUARD_TIMEOUT_S = 10


def guard_candidates(plugin_dir: Path | None = None) -> list[Path]:
    here = Path(plugin_dir or PLUGIN_DIR)
    return [here / "tool-guard.mjs", here.parents[1] / "shared" / "tool-guard.mjs"]


def guard_script(plugin_dir: Path | None = None) -> Path | None:
    return next((p for p in guard_candidates(plugin_dir) if p.is_file()), None)

# Tools whose arguments a shell runs: the terminal, and input typed into a process it started.
SHELL_TOOLS = {"terminal", "process_manage"}

# `claude -p`, `claude --print` or `claude --print=<x>` where `claude` is the command: at the
# start, after a separator or `$(`, or as the script of `bash -c` / `zsh -lc` / `sh -c`. It may
# sit behind any `VAR=value`, `env` (with its flags), `exec`, `command`, `nohup`, `time`,
# `timeout <n>`, `sudo [-u <user>]`, `xargs [flags]`, `caffeinate [flags]`, `npx [flags]` or the
# shell words `then`, `do`, `else` and `{`, and be named, given by path, or be the npx package
# `@anthropic-ai/claude-code`. Its flags may come before -p, up to a `--`, after which the words
# belong to the command it starts. This catches a bot sliding back into the habit, not one set on
# getting round it: text that only names the command, inside quotes or after `grep`, passes.
FLAGS = r"(?:\s+-[^\s;&|]+(?:\s+\d+)?)*"
BARE_CLAUDE = re.compile(
    r"(?:^|[;&|(`\n]|\$\(|\b(?:ba|z|da)?sh(?:\s+-[A-Za-z]+)*?\s+-[A-Za-z]*c[A-Za-z]*\s+['\"]?)\s*"
    r"(?:(?:[A-Za-z_][A-Za-z0-9_]*=\S*|env(?:\s+-u\s+\S+|\s+-[A-Za-z-]+)*|exec|command|nohup|time"
    r"|timeout\s+\S+|sudo(?:\s+-u\s+\S+|\s+-[A-Za-z]+)*|xargs" + FLAGS + r"|caffeinate" + FLAGS
    + r"|npx" + FLAGS + r"|then|do|else|\{)\s+)*"
    r"(?:\S*/)?claude(?:-code(?:@[^\s;&|]+)?)?(?:\s+(?!--(?:\s|$))[^\s;&|]+)*?"
    r"\s+(?:-p|--print(?:=[^\s;&|)]*)?)(?=\s|$|[;&|)'\"])"
)

# A heredoc's body is text for the command it feeds, so its lines are dropped before the search.
# `<<EOF`, `<<'EOF'`, `<<"EOF"` and `<<-EOF` (whose closing line may be indented with tabs).
HEREDOC = re.compile(r"(?<!<)<<(?!<)(-?)\s*(['\"]?)([A-Za-z_][A-Za-z0-9_]*)\2")


def without_heredoc_bodies(text: str) -> str:
    kept, closing = [], []
    for line in text.split("\n"):
        if closing:
            dash, word = closing[0]
            if (line.lstrip("\t") if dash else line) == word:
                closing.pop(0)
            continue
        kept.append(line)
        closing = [(m.group(1), m.group(3)) for m in HEREDOC.finditer(line)]
    return "\n".join(kept)

CLAUDE_MESSAGE = (
    "Blocked: run Claude Code with the claude_code tool, never `claude -p` from the terminal. A hand "
    "bot's shell runs under the host gateway, a LaunchDaemon, so Claude Code there isn't logged in "
    "and gets no connectors; claude_code runs it in the crew's logged-in tmux session. If claude_code "
    "says it ran direct because there's no crew session, block the card as a capability gap with the "
    "reason \"crew tmux session missing: the captain reopens it\", and try no other route."
)


def bare_claude(tool_name: str, args) -> bool:
    """True when a shell tool's arguments start `claude -p` themselves."""
    return tool_name in SHELL_TOOLS and bool(BARE_CLAUDE.search(without_heredoc_bodies(text_of(args))))

# Cheap prefilter, so most tool calls never start a Node process.
MAYBE_PUBLISHING = re.compile(r"\bgit\b[\s\S]*?\bcommit\b|\bgh\b[\s\S]*?\bpr\b[\s\S]*?\bcreate\b")


def node_binary() -> str | None:
    found = os.environ.get("CAPTAIN_PHIL_NODE") or shutil.which("node")
    if found:
        return found
    return next((p for p in NODE_FALLBACKS if os.access(p, os.X_OK)), None)


def text_of(args) -> str:
    """Every string in the arguments, nested ones included, so a wrapped call is seen."""
    if isinstance(args, str):
        return args
    if isinstance(args, dict):
        return "\n".join(text_of(v) for v in args.values())
    if isinstance(args, (list, tuple)):
        return "\n".join(text_of(v) for v in args)
    return ""


def ask_guard(tool_name: str, args) -> dict:
    node = node_binary()
    if not node:
        return {"decision": "block", "reason": "Blocked: the tool guard needs Node, and none was found."}
    guard = guard_script()
    if not guard:
        tried = " or ".join(str(p) for p in guard_candidates())
        return {"decision": "block", "reason": f"Blocked: the tool guard script is missing; looked for {tried}."}
    payload = json.dumps({"tool_name": tool_name, "args": args}, default=str)
    done = subprocess.run(
        [node, str(guard)], input=payload, capture_output=True, text=True, timeout=GUARD_TIMEOUT_S
    )
    try:
        return json.loads(done.stdout.strip().splitlines()[-1])
    except (IndexError, json.JSONDecodeError):
        return {"decision": "block", "reason": f"Blocked: the tool guard gave no verdict ({done.stderr.strip()[:200]})."}


def pre_tool_call(tool_name: str = "", args=None, task_id: str = "", **kwargs):
    args = args if args is not None else {}
    if bare_claude(tool_name, args):
        return {"action": "block", "message": CLAUDE_MESSAGE}
    if not MAYBE_PUBLISHING.search(text_of(args)):
        return None
    try:
        verdict = ask_guard(tool_name, args)
    except Exception as error:  # fail closed: a guard that can't decide blocks
        return {"action": "block", "message": f"Blocked: the tool guard failed ({error})."}
    if verdict.get("decision") == "block":
        return {"action": "block", "message": verdict.get("reason") or "Blocked by the tool guard."}
    return None
