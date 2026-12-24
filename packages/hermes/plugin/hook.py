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
# start, after a separator, `(`, a backtick or `$(`, or after a `bash -c`, `zsh -lc` or `sh -c`
# anywhere in the text (the shell named as a whole word, so `./deploy.sh -c` isn't one). It may
# sit behind any `VAR=value`, `env` (with its flags), `exec`, `command`, `nohup`, `time`,
# `timeout [flags] <n>`, `sudo [-u <user>]`, `xargs [flags]` (`-I {}` and its other flags that
# take a value included), `caffeinate [flags]`, `npx [flags]` or the shell words `then`, `do`, `else`
# and `{`, and be named, given by path, or be the npx package `@anthropic-ai/claude-code`. Its
# flags may come before -p, up to a `--`, after which the words belong to the command it starts.
# This catches a bot sliding back into the habit, not one set on getting round it: text that only
# names the command, inside quotes or after `grep`, passes, unless a separator or a `sh -c` sits
# right before it. Those block, inside quotes too (`echo "a; claude -p"`, a commit message that
# names a `bash -c 'claude -p'` run): the `sh -c` opener isn't tied to a command position, so a
# run wrapped in `tmux new-window "bash -lc '…'"`, `ssh` or `watch` is still caught.
FLAGS = r"(?:\s+-[^\s;&|]+(?:\s+\d+)?)*"
# Each xargs or timeout flag can be read only one way. A second way doubles the search with every
# flag, and 40 of them took a minute.
# A value after an xargs flag: a quoted string, else one word, such as `{}`, `%` or `'\n'`. A word
# that starts with `-` is read as the next flag instead.
QUOTED = r"""(?:'[^']*'|"[^"]*")(?=\s)"""
VALUE = r"(?!-[^\s;&|]|" + QUOTED + r")[^\s;&|]+|" + QUOTED
# xargs flags that take their value as the next word (BSD and GNU). One goes without only when
# a flag or `claude` itself comes next.
XARGS_VALUED = (
    r"(?:-[adEIJLnPRSs]|--(?:arg-file|delimiter|max-args|max-chars|max-procs|process-slot-var))"
    r"(?![^\s;&|])"
)
XARGS_FLAGS = (
    r"(?:\s+(?:" + XARGS_VALUED + r"(?:\s+(?:" + VALUE + r")|(?=\s+(?:-|(?:\S*/)?claude)))"
    + r"|(?!" + XARGS_VALUED + r")-[^\s;&|]+(?:\s+\d+)?))*"
)
# timeout's -s and -k take the next word too (`-s KILL`); the duration follows the flags.
TIMEOUT_VALUED = r"(?:-[fpv]*[sk]|--signal|--kill-after)(?!\S)"
TIMEOUT_FLAGS = r"(?:\s+(?:" + TIMEOUT_VALUED + r"\s+(?!-)\S+|(?!" + TIMEOUT_VALUED + r")-\S+))*"
BARE_CLAUDE = re.compile(
    r"(?:^|[;&|(`\n]|\$\(|(?<![\w.-])(?:ba|z|da)?sh(?:\s+-[A-Za-z]+)*?\s+-[A-Za-z]*c[A-Za-z]*\s+['\"]?)\s*"
    r"(?:(?:[A-Za-z_][A-Za-z0-9_]*=\S*|env(?:\s+-u\s+\S+|\s+-[A-Za-z-]+)*|exec|command|nohup|time"
    r"|timeout" + TIMEOUT_FLAGS + r"\s+\S+|sudo(?:\s+-u\s+\S+|\s+-[A-Za-z]+)*"
    r"|xargs" + XARGS_FLAGS + r"|caffeinate" + FLAGS
    + r"|npx" + FLAGS + r"|then|do|else|\{)\s+)*"
    r"(?:\S*/)?claude(?:-code(?:@[^\s;&|]+)?)?(?:\s+(?!--(?:\s|$))[^\s;&|]+)*?"
    r"\s+(?:-p|--print(?:=[^\s;&|)]*)?)(?=\s|$|[;&|)'\"])"
)


# A `[…]=` subscript or the old `$[…]` sum, where `<<` is a shift. Anything with a quote, comment
# or second bracket inside is left to be read as usual.
SHIFT_BRACKETS = re.compile(r"""\$\[[^][\n'"#\\`]*\]|(?<=\w)\[[^][\n'"#\\`]*\]\+?=""")


def heredoc_word(text: str, i: int) -> tuple[bool, str, int]:
    """The heredoc that opens at text[i], just past `<<`: (tab strip, closing word, end)."""
    strip = text.startswith("-", i)
    i += strip
    while i < len(text) and text[i] in " \t":
        i += 1
    word = []
    while i < len(text) and text[i] not in " \t\n;&|<>()":
        if text.startswith("\\\n", i):  # a continued line joins up, and adds nothing to the word
            i += 2
        elif text[i] == "\\" and i + 1 < len(text):
            word.append(text[i + 1])
            i += 2
        elif text[i] in "'\"":
            end = text.find(text[i], i + 1)
            end = len(text) if end < 0 else end
            word.append(text[i + 1 : end].replace("\\", "") if text[i] == '"' else text[i + 1 : end])
            i = end + 1
        else:
            word.append(text[i])
            i += 1
    return strip, "".join(word), i


def past_quote(text: str, i: int) -> int:
    """Where the quoted string opening at text[i] ends; the end of the text if it never closes."""
    if text[i] == "'":
        end = text.find("'", i + 1)
        return len(text) if end < 0 else end + 1
    i += 1
    while i < len(text):
        if text[i] == "\\":
            i += 2
        elif text[i] == '"':
            return i + 1
        else:
            i += 1
    return len(text)


def past_arithmetic(text: str, i: int) -> int:
    """Where the `((` at text[i] closes; the end of the text if it never does."""
    depth = 0
    for j in range(i, len(text)):
        depth += {"(": 1, ")": -1}.get(text[j], 0)
        if depth == 0:
            return j + 1
    return len(text)


def past_bodies(text: str, i: int, pending: list[tuple[bool, str]]) -> int:
    """Skip the bodies of the heredocs opened on the line before text[i], in order."""
    for strip, word in pending:
        while i < len(text):
            end = text.find("\n", i)
            end = len(text) if end < 0 else end
            line, i = text[i:end], end + 1
            if (line.lstrip("\t") if strip else line) == word:
                break
    return min(i, len(text))


def without_heredoc_bodies(text: str) -> str:
    """The text with every heredoc's body dropped, since a body is text for the command it feeds.

    It reads the text the way the shell does, so a `<<` inside quotes, a comment, `$((…))`,
    `$[…]` or an `a[…]=` subscript opens nothing, and the closing word may be quoted any way
    (`<<'EOF'`, `<<"EOF"`, `<<\\EOF`). A heredoc inside double quotes (`"$(cat <<'EOF'`) reads as
    part of the string, so its body stays in the search and fails closed.
    A body starts on the line after its opener, and `<<-` lets the closing line be indented with
    tabs. Every heredoc on a line is followed, in order. A `<<<` here-string opens nothing, since a
    closing word can't start with `<`. Anything it can't read, such as a quote that never closes,
    opens no heredoc, so the text stays in the search.
    """
    kept, start, pending, i = [], 0, [], 0
    while i < len(text):
        c = text[i]
        if c == "\n":
            i += 1
            if pending:
                kept.append(text[start:i])
                i = start = past_bodies(text, i, pending)
                pending = []
        elif c == "\\":
            i += 2
        elif c in "'\"":
            i = past_quote(text, i)
        elif c == "#" and (i == 0 or text[i - 1] in " \t\n;&|()"):
            end = text.find("\n", i)
            i = len(text) if end < 0 else end
        elif shift := SHIFT_BRACKETS.match(text, i):
            i = shift.end()
        elif text.startswith("((", i):
            i = past_arithmetic(text, i)
        elif text.startswith("<<", i):
            strip, word, i = heredoc_word(text, i + 2)
            if word:
                pending.append((strip, word))
        else:
            i += 1
    kept.append(text[start:])
    return "".join(kept)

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
