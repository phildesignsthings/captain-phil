"""The claude_code tool: runs Claude Code headless for a hand bot, with the connectors when it can.

A hand bot runs under the host gateway, a LaunchDaemon, where the bots' user's keychain can't be
read. A `claude -p` the bot starts there gets no claude.ai connectors (Figma, Slack, Drive and the
rest): the `setup-token` token in the bots' Hermes `.env` runs the model only, and a run started
from the terminal tool doesn't see that token and isn't logged in at all. A run started in
a tmux session the bots' user opened in its logged-in macOS account reads the keychain, and gets
them. So where that session exists, this tool starts the run in a new window of it, without the
token in its environment, and reads the run's log. Where it doesn't, the run goes straight from
the bot as before, and the tool says in one line that the connectors are missing.

  CAPTAIN_PHIL_CREW_SESSION   the session's name, `crew` by default
  CAPTAIN_PHIL_CLAUDE         the Claude Code binary, else `claude` on PATH or in ~/.local/bin
  CAPTAIN_PHIL_RUNS           where each run's folder goes, ~/.cache/captain-phil/claude-runs by default

A run's folder holds `prompt.md`, `run.sh`, `run.log` and, once the run ends, `exit` with its
exit code: the marker `wait` looks for. A handler returns a JSON string, and an error is returned
as {"error": ...}, never raised (docs: developer-guide/adding-tools, "Key Rules").

lock-check's crew_session line asks `crew_login()` whether the session is open and its Claude Code
is logged in to claude.ai, the same way, from a new window without the token.

For a smoke run outside Hermes, `python3 claude_run.py '<the tool's arguments as JSON>'` prints
what the tool would return.
"""

from __future__ import annotations

import json
import os
import re
import secrets
import shlex
import shutil
import subprocess
import sys
import time
from pathlib import Path

SESSION_ENV = "CAPTAIN_PHIL_CREW_SESSION"
DEFAULT_SESSION = "crew"
TOKEN_ENV = "CLAUDE_CODE_OAUTH_TOKEN"
DEFAULT_WAIT = 240
MAX_WAIT = 600
OUTPUT_CHARS = 20000
# The gateway's PATH is launchd's short default, which holds neither tmux nor Claude Code.
EXTRA_BIN = ("~/.local/bin", "/opt/homebrew/bin", "/usr/local/bin")
RUN_ID = re.compile(r"^\d{8}-\d{6}-[0-9a-f]{6}$")

SCHEMA = {
    "name": "claude_code",
    "description": (
        "Run Claude Code headless (`claude -p`) on a prompt, and read what it printed. Use this "
        "rather than running claude in the terminal: on a host with the crew's tmux session it "
        "runs there, where the claude.ai connectors (Figma, Slack, Drive, Sheets, Linear and the "
        "rest) are signed in. `start` returns once the run ends or `wait_seconds` pass; while "
        "it's still running, call `wait` with its `run` id. Name every MCP tool the run may use "
        "in `args`, as `--allowedTools`."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "action": {
                "type": "string",
                "enum": ["start", "wait"],
                "description": "`start` a run, or `wait` on one already started. Default start.",
            },
            "prompt": {"type": "string", "description": "start: the prompt, as Claude Code reads it."},
            "cwd": {"type": "string", "description": "start: the folder the run works in. Default the bot's home."},
            "args": {
                "type": "array",
                "items": {"type": "string"},
                "description": (
                    "start: more Claude Code flags, one list item per word, such as "
                    "[\"--model\", \"sonnet\", \"--allowedTools\", \"mcp__claude_ai_Figma__whoami\"]."
                ),
            },
            "run": {"type": "string", "description": "wait: the run id `start` returned."},
            "wait_seconds": {
                "type": "integer",
                "description": f"How long to wait for the run to end before returning, 0 to {MAX_WAIT}. Default {DEFAULT_WAIT}.",
            },
        },
        "required": [],
    },
}


def session_name() -> str:
    return os.environ.get(SESSION_ENV, "").strip() or DEFAULT_SESSION


def runs_dir() -> Path:
    found = os.environ.get("CAPTAIN_PHIL_RUNS")
    return Path(found).expanduser() if found else Path.home() / ".cache" / "captain-phil" / "claude-runs"


def _search_path() -> str:
    extra = [os.path.expanduser(p) for p in EXTRA_BIN]
    return os.pathsep.join([os.environ.get("PATH", ""), *extra])


def find_bin(name: str) -> str | None:
    return shutil.which(name, path=_search_path())


def claude_bin() -> str | None:
    return os.environ.get("CAPTAIN_PHIL_CLAUDE") or find_bin("claude")


def crew_session(tmux: str | None, name: str) -> bool:
    """True when tmux is installed and a session of exactly that name is running."""
    if not tmux:
        return False
    found = subprocess.run([tmux, "has-session", "-t", f"={name}"], capture_output=True, text=True)
    return found.returncode == 0


def run_script(folder: Path, claude: str, args: list[str], cwd: str, in_session: bool) -> str:
    """The shell script one run executes. In the session it drops the token, so the keychain login is used."""
    q = shlex.quote
    log, done = q(str(folder / "run.log")), q(str(folder / "exit"))
    launcher = f"env -u {TOKEN_ENV} " if in_session else ""
    command = " ".join([launcher + q(claude), "-p", *(q(a) for a in args)])
    return "\n".join([
        "#!/bin/sh",
        f"export PATH={q(os.pathsep.join(os.path.expanduser(p) for p in EXTRA_BIN))}:\"$PATH\"",
        f"cd {q(cwd)} || {{ echo \"can't open the folder\" {q(cwd)} >> {log}; echo 1 > {done}.tmp; mv {done}.tmp {done}; exit 1; }}",
        f"{command} < {q(str(folder / 'prompt.md'))} > {log} 2>&1",
        f"echo $? > {done}.tmp && mv {done}.tmp {done}",
        "",
    ])


def no_connectors(why: str) -> str:
    """The one line a direct run carries."""
    return (
        f"{why}, so Claude Code ran straight from the bot, without the "
        "claude.ai connectors (Figma, Slack, Drive and the rest)."
    )


def start(args: dict) -> dict:
    prompt = args.get("prompt")
    if not isinstance(prompt, str) or not prompt.strip():
        return {"error": "start needs a `prompt`."}
    extra = args.get("args") or []
    if not isinstance(extra, list) or not all(isinstance(a, str) for a in extra):
        return {"error": "`args` must be a list of strings, one per word."}
    cwd = os.path.expanduser(args.get("cwd") or "~")
    if not os.path.isdir(cwd):
        return {"error": f"`cwd` {cwd} is not a folder."}
    claude = claude_bin()
    if not claude:
        return {"error": "Claude Code isn't installed for this user: no `claude` on PATH or in ~/.local/bin."}

    run = time.strftime("%Y%m%d-%H%M%S") + "-" + secrets.token_hex(3)
    folder = runs_dir() / run
    folder.mkdir(parents=True)
    (folder / "prompt.md").write_text(prompt, encoding="utf-8")

    name = session_name()
    tmux = find_bin("tmux")
    meta = {"run": run, "folder": str(folder), "cwd": cwd}
    if tmux and crew_session(tmux, name):
        (folder / "run.sh").write_text(run_script(folder, claude, extra, cwd, in_session=True), encoding="utf-8")
        window = f"claude-{run}"
        opened = subprocess.run(
            [tmux, "new-window", "-d", "-t", f"={name}:", "-n", window, f"/bin/sh {shlex.quote(str(folder / 'run.sh'))}"],
            capture_output=True, text=True,
        )
        if opened.returncode == 0:
            meta.update({"via": f"tmux session {name}, window {window}"})
        else:
            meta["note"] = no_connectors(f"The {name} tmux session wouldn't open a window ({opened.stderr.strip()})")
    else:
        meta["note"] = no_connectors(f"No {name} tmux session on this host" if tmux else "tmux isn't installed on this host")

    if "via" not in meta:
        (folder / "run.sh").write_text(run_script(folder, claude, extra, cwd, in_session=False), encoding="utf-8")
        subprocess.Popen(
            ["/bin/sh", str(folder / "run.sh")],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True,
        )
        meta["via"] = "direct"
    (folder / "meta.json").write_text(json.dumps(meta), encoding="utf-8")
    return wait({"run": run, "wait_seconds": args.get("wait_seconds")})


def wait(args: dict) -> dict:
    run = args.get("run")
    if not isinstance(run, str) or not RUN_ID.match(run):
        return {"error": "wait needs the `run` id start returned."}
    folder = runs_dir() / run
    if not (folder / "meta.json").is_file():
        return {"error": f"No run {run} in {runs_dir()}."}
    meta = json.loads((folder / "meta.json").read_text(encoding="utf-8"))
    seconds = args.get("wait_seconds")
    seconds = DEFAULT_WAIT if not isinstance(seconds, int) or isinstance(seconds, bool) else max(0, min(seconds, MAX_WAIT))
    deadline = time.monotonic() + seconds
    done = folder / "exit"
    while not done.is_file() and time.monotonic() < deadline:
        time.sleep(1)
    log = folder / "run.log"
    out = {key: meta[key] for key in ("run", "via", "note") if key in meta}
    out["log"] = str(log)
    if not done.is_file():
        out.update({"status": "running", "log_bytes": log.stat().st_size if log.is_file() else 0})
        return out
    text = log.read_text(encoding="utf-8", errors="replace") if log.is_file() else ""
    code = done.read_text(encoding="utf-8").strip()
    out.update({
        "status": "done",
        "exit_code": int(code) if code.lstrip("-").isdigit() else code,
        "output": text[-OUTPUT_CHARS:],
        "output_truncated": len(text) > OUTPUT_CHARS,
    })
    return out


OPEN_SESSION = (
    "in the bots' account's own Terminal, logged in at the screen and not over ssh, run "
    "`tmux new -s {name}`, start `claude`, `/login` with the team's Claude account, then detach "
    "with Ctrl-b d"
)
LOGIN_WAIT = 30


def crew_login(wait_seconds: int = LOGIN_WAIT) -> tuple[bool, str]:
    """Whether the crew session exists and its Claude Code is logged in to claude.ai, and the fix if not.

    It asks `claude auth status` from a new window of the session, without the token, as a run does,
    because only that window reads the keychain login the connectors need."""
    name = session_name()
    fix = OPEN_SESSION.format(name=name)
    tmux = find_bin("tmux")
    if not tmux:
        return False, f"tmux isn't installed, so there's no {name} session for Claude Code runs. Install tmux, then {fix}"
    if not crew_session(tmux, name):
        return False, f"no {name} tmux session, so a hand's Claude Code run has no login and no connectors. Fix: {fix}"
    claude = claude_bin()
    if not claude:
        return False, "Claude Code isn't installed for this user: no `claude` on PATH or in ~/.local/bin"

    folder = runs_dir() / ("auth-" + time.strftime("%Y%m%d-%H%M%S") + "-" + secrets.token_hex(3))
    folder.mkdir(parents=True)
    out, done = folder / "status.json", folder / "exit"
    q = shlex.quote
    script = "\n".join([
        "#!/bin/sh",
        f"export PATH={q(os.pathsep.join(os.path.expanduser(p) for p in EXTRA_BIN))}:\"$PATH\"",
        f"env -u {TOKEN_ENV} {q(claude)} auth status --json > {q(str(out))} 2>&1",
        f"echo $? > {q(str(done))}.tmp && mv {q(str(done))}.tmp {q(str(done))}",
        "",
    ])
    (folder / "auth.sh").write_text(script, encoding="utf-8")
    try:
        opened = subprocess.run(
            [tmux, "new-window", "-d", "-t", f"={name}:", "-n", f"claude-auth-{folder.name[-6:]}",
             f"/bin/sh {q(str(folder / 'auth.sh'))}"],
            capture_output=True, text=True,
        )
        if opened.returncode != 0:
            return False, f"the {name} tmux session wouldn't open a window ({opened.stderr.strip()}). Fix: close it, then {fix}"
        deadline = time.monotonic() + wait_seconds
        while not done.is_file() and time.monotonic() < deadline:
            time.sleep(0.5)
        if not done.is_file():
            return False, f"`claude auth status` in the {name} session gave no answer in {wait_seconds}s"
        text = out.read_text(encoding="utf-8", errors="replace") if out.is_file() else ""
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    try:
        status = json.loads(text[text.index("{"):])
    except ValueError:
        return False, f"`claude auth status` in the {name} session didn't answer in JSON: {text.strip()[:160]!r}"
    method = status.get("authMethod")
    relogin = (f"Fix: in the {name} session, start `claude` and `/login` with the team's Claude account. A session "
               f"opened over ssh can't read that login, so if it was, close it, then {fix}")
    if status.get("loggedIn") is not True:
        return False, f"Claude Code in the {name} session isn't logged in. {relogin}"
    if method != "claude.ai":
        return False, f"Claude Code in the {name} session is logged in by {method!r}, which carries no claude.ai connectors. {relogin}"
    plan = status.get("subscriptionType")
    return True, f"the {name} tmux session's Claude Code is logged in to claude.ai" + (f" ({plan})" if plan else "")


def claude_code(args: dict | None = None) -> str:
    args = args or {}
    action = args.get("action") or "start"
    if action == "start":
        return json.dumps(start(args))
    if action == "wait":
        return json.dumps(wait(args))
    return json.dumps({"error": f"`action` is start or wait, not {action!r}."})


def handle(args: dict, **kwargs) -> str:
    """The registry handler: (args, **kwargs) (docs: developer-guide/adding-tools, "Key Rules")."""
    del kwargs
    try:
        return claude_code(args)
    except OSError as error:
        return json.dumps({"error": f"The run couldn't start or be read: {error}"})


if __name__ == "__main__":
    print(claude_code(json.loads(sys.argv[1]) if len(sys.argv) > 1 else {}))
