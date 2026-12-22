"""Fresh fuel readings from inside the crew's tmux session, and one 🚧 line when the reading goes stale.

The fuel meter reads the seat's usage from Claude Code, so it needs Claude Code's login. A hand
bot's terminal tool doesn't have it, and neither does a job the gateway runs (claude_run.py says
why), so the meter can't run from there. The crew's tmux session can: it was opened in the bots'
user's logged-in macOS account and reads the keychain. So this module runs the meter in a new
window of that session, the way the claude_code tool runs Claude Code, and waits for it.

A read tries the usage screen first (`fuel-meter.mjs --cwd <folder>`), which costs no usage. If
that fails, it sends one word to the cheapest model with `--output-format stream-json` and feeds
the run's `rate_limit_event` to the meter (`--events -`), which costs a sliver.

  fuel_read                       a tool: take a fresh reading now, then return what fuel_left does
  hermes captain-phil fuel-watch  take a fresh reading, then print one 🚧 line when the reading is
                                  still more than an hour old. Run it on a schedule.

The watch prints its line once per stale stretch: it notes the stale reading's `read_at` in
`fuel-watch.json` beside the fuel file, and stays quiet until a newer reading comes in and goes
stale in turn. Empty output means nothing to say, so a no-agent cron job delivers only the line.
The line says what the first mate does on that reading from run-voyage's fuel check itself
(fuel.gate), so it never says the crew runs while the check holds.

  CAPTAIN_PHIL_FUEL_CWD  the folder the meter opens Claude Code in, ~/fuel by default. Claude Code
                         must already trust it: the meter never answers the trust question.
  CAPTAIN_PHIL_NODE      the Node binary, else the newest under ~/.nvm, else `node` on PATH
  CAPTAIN_PHIL_METER     the meter script, else packages/shared/fuel-meter.mjs in this checkout
  CAPTAIN_PHIL_FUEL      the fuel file (fuel.py), CAPTAIN_PHIL_CREW_SESSION and CAPTAIN_PHIL_RUNS
                         (claude_run.py) as for the other tools

For a run outside Hermes, `python3 fuel_watch.py read` or `python3 fuel_watch.py watch [flags]`.
A handler returns a JSON string, and an error is returned as {"error": ...}, never raised (docs:
developer-guide/adding-tools, "Key Rules").
"""

from __future__ import annotations

import argparse
import json
import os
import re
import secrets
import shlex
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

try:
    from . import claude_run, fuel
except ImportError:  # run as a script, from a cron job
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import claude_run  # type: ignore[no-redef]
    import fuel  # type: ignore[no-redef]

STALE_MINUTES = 60
READ_WAIT = 150
PING_PROMPT = "Reply with one word: ok"
STATE_NAME = "fuel-watch.json"

SCHEMA = {
    "name": "fuel_read",
    "description": (
        "Take a fresh fuel reading now, in the crew's tmux session where Claude Code is signed in, "
        "then return what fuel_left returns, plus how the reading was taken. Use it when the fuel "
        "check says the reading is stale. Never run the fuel meter from the terminal: it isn't "
        "signed in there."
    ),
    "parameters": {"type": "object", "properties": {}, "required": []},
}


def meter_path() -> Path:
    found = os.environ.get("CAPTAIN_PHIL_METER")
    if found:
        return Path(found).expanduser()
    return Path(__file__).resolve().parents[2] / "shared" / "fuel-meter.mjs"


def _version(folder: Path) -> tuple:
    return tuple(int(n) for n in re.findall(r"\d+", folder.name)[:3])


def node_bin() -> str | None:
    found = os.environ.get("CAPTAIN_PHIL_NODE")
    if found:
        return found
    nvm = sorted(Path.home().glob(".nvm/versions/node/v*/bin/node"), key=lambda p: _version(p.parents[1]))
    return str(nvm[-1]) if nvm else claude_run.find_bin("node")


def fuel_cwd() -> str:
    return os.path.expanduser(os.environ.get("CAPTAIN_PHIL_FUEL_CWD") or "~/fuel")


def read_script(folder: Path, node: str, meter: Path, claude: str, cwd: str, out: Path) -> str:
    """The script one read runs in the crew window: the usage screen, then a one-word run's event."""
    q = shlex.quote
    log, done, via = q(str(folder / "read.log")), q(str(folder / "exit")), q(str(folder / "via"))
    meter_cmd = f"{q(node)} {q(str(meter))}"
    token = f"env -u {claude_run.TOKEN_ENV}"
    ping = f"{token} {q(claude)} -p --model haiku --output-format stream-json --verbose"
    return "\n".join([
        "#!/bin/sh",
        f"export PATH={q(os.pathsep.join(os.path.expanduser(p) for p in claude_run.EXTRA_BIN))}:\"$PATH\"",
        f"cd {q(cwd)} || {{ echo \"can't open the folder\" {q(cwd)} >> {log}; echo 1 > {done}.tmp; mv {done}.tmp {done}; exit 1; }}",
        f"if {token} {meter_cmd} --cwd {q(cwd)} --harness {q(claude)} --out {q(str(out))} >> {log} 2>&1; then",
        f"  echo /usage > {via}; code=0",
        "else",
        f"  echo 'the usage screen gave no reading; trying a one-word run' >> {log}",
        f"  printf %s {q(PING_PROMPT)} | {ping} 2>> {log} | {meter_cmd} --events - --out {q(str(out))} >> {log} 2>&1",
        f"  code=$?; [ $code = 0 ] && echo rate_limit_event > {via}",
        "fi",
        f"echo $code > {done}.tmp && mv {done}.tmp {done}",
        "",
    ])


def take_reading(wait_seconds: int = READ_WAIT) -> dict:
    """Run the meter in a new window of the crew session and wait. {"ok", and "via" or "error"}."""
    name = claude_run.session_name()
    tmux = claude_run.find_bin("tmux")
    if not tmux:
        return {"ok": False, "error": f"tmux isn't installed, so there's no {name} session to read the fuel in"}
    if not claude_run.crew_session(tmux, name):
        return {"ok": False, "error": f"no {name} tmux session on this host, so nothing signed in can read the fuel. "
                                      f"Fix: {claude_run.OPEN_SESSION.format(name=name)}"}
    claude = claude_run.claude_bin()
    if not claude:
        return {"ok": False, "error": "Claude Code isn't installed for this user: no `claude` on PATH or in ~/.local/bin"}
    node = node_bin()
    if not node:
        return {"ok": False, "error": "Node isn't installed for this user: no `node` under ~/.nvm or on PATH"}
    meter = meter_path()
    if not meter.is_file():
        return {"ok": False, "error": f"no fuel meter at {meter}"}
    cwd = fuel_cwd()
    if not os.path.isdir(cwd):
        return {"ok": False, "error": f"the meter's folder {cwd} doesn't exist. Make it, and have Claude Code trust it"}

    folder = claude_run.runs_dir() / ("fuel-" + time.strftime("%Y%m%d-%H%M%S") + "-" + secrets.token_hex(3))
    folder.mkdir(parents=True)
    (folder / "read.sh").write_text(read_script(folder, node, meter, claude, cwd, fuel.fuel_path()), encoding="utf-8")
    opened = subprocess.run(
        [tmux, "new-window", "-d", "-t", f"={name}:", "-n", f"fuel-{folder.name[-6:]}",
         f"/bin/sh {shlex.quote(str(folder / 'read.sh'))}"],
        capture_output=True, text=True,
    )
    if opened.returncode != 0:
        shutil.rmtree(folder, ignore_errors=True)
        return {"ok": False, "error": f"the {name} tmux session wouldn't open a window ({opened.stderr.strip()})"}
    done = folder / "exit"
    deadline = time.monotonic() + wait_seconds
    while not done.is_file() and time.monotonic() < deadline:
        time.sleep(1)
    log = (folder / "read.log").read_text(encoding="utf-8", errors="replace") if (folder / "read.log").is_file() else ""
    code = done.read_text(encoding="utf-8").strip() if done.is_file() else None
    via = (folder / "via").read_text(encoding="utf-8").strip() if (folder / "via").is_file() else None
    # Every read drops its folder, failed or not: a watch every 15 minutes with the meter down
    # would leave 96 a day. The error carries the log's last line instead.
    shutil.rmtree(folder, ignore_errors=True)
    if code is None:
        return {"ok": False, "error": f"the read in the {name} session gave no answer in {wait_seconds}s"}
    if code == "0" and via:
        return {"ok": True, "via": via}
    last = next((line for line in reversed(log.splitlines()) if line.strip()), "no output")
    return {"ok": False, "error": f"no reading, from either the usage screen or a one-word run: {last[:200]}"}


def fuel_read(args: dict | None = None) -> str:
    del args
    took = take_reading()
    out = json.loads(fuel.fuel_left({}))
    out["fresh_read"] = f"taken just now, via {took['via']}" if took["ok"] else f"failed: {took['error']}"
    return json.dumps(out)


def handle(args: dict, **kwargs) -> str:
    """The registry handler: (args, **kwargs) (docs: developer-guide/adding-tools, "Key Rules")."""
    del kwargs
    try:
        return fuel_read(args)
    except OSError as error:
        return json.dumps({"error": f"The fuel read couldn't start or be read: {error}"})


# -- The watch --------------------------------------------------------------------------------


def _local(iso: str) -> str:
    when = datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone()
    return when.strftime("%a %H:%M %Z")


def _span(minutes: float) -> str:
    if minutes < 90:
        return f"{round(minutes)} minutes"
    return f"{minutes / 60:.1f} hours"


def _then(checked: dict) -> str:
    """What the first mate does on this reading, in the fuel check's own words."""
    if checked["verdict"] == "file":
        return f"the first mate files cards on {checked['road_text'] or 'the road the fuel check gives'}"
    if checked["verdict"] == "hold":
        until = f"until {_local(checked['resumes'])}" if checked["resumes"] else "until the meter reads again"
        return f"the first mate holds every card {until} ({checked['reason']})"
    return f"the fuel check couldn't say what the first mate does ({checked['reason']})"


def stale_line(reading: dict, checked: dict, failed: str | None, stale_minutes: int = STALE_MINUTES) -> str | None:
    """The 🚧 line for a reading more than `stale_minutes` old, or None while it's fresh enough.

    `checked` is the fuel check's verdict on the reading (fuel.gate), so the line says what the
    gate does rather than guessing it from the reading's age.
    """
    failure = f" Fresh read failed: {failed}" if failed else ""
    if "error" in reading:
        return f"🚧 fuel: no usable reading ({reading['error']}), so {_then(checked)}.{failure}"
    age = reading["age_minutes"]
    if age <= stale_minutes:
        return None
    return (f"🚧 fuel: the last reading is {_span(age)} old (taken {_local(reading['read_at'])}, via "
            f"{reading.get('read_via', 'the meter')}), so {_then(checked)}.{failure}")


def watch(read: bool = True, stale_minutes: int = STALE_MINUTES, feed_file: Path | None = None, now: datetime | None = None) -> str:
    """One watch tick: a fresh read, then the 🚧 line if the reading is still stale and not yet posted."""
    failed = None
    if read:
        took = take_reading()
        failed = None if took["ok"] else took["error"]
    path = fuel.fuel_path()
    reading = json.loads(fuel.fuel_left({}, path=path, now=now))
    state_path = path.parent / STATE_NAME
    try:
        state = json.loads(state_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        state = {}
    line = stale_line(reading, fuel.gate(path, now=now, node=node_bin() or "node"), failed, stale_minutes)
    key = reading.get("read_at") or reading.get("error")
    if line is None:
        state_path.unlink(missing_ok=True)
        return ""
    if state.get("posted_for") == key:
        return ""
    state_path.parent.mkdir(parents=True, exist_ok=True)
    state_path.write_text(json.dumps({"posted_for": key, "posted_at": datetime.now(timezone.utc).isoformat(timespec="seconds")}), encoding="utf-8")
    if feed_file:
        feed_file.parent.mkdir(parents=True, exist_ok=True)
        with feed_file.open("a", encoding="utf-8") as feed:
            feed.write(line + "\n")
    return line


def add_arguments(parser) -> None:
    parser.add_argument("--no-read", action="store_true", help="only check the reading's age; take no fresh reading")
    parser.add_argument("--stale-minutes", type=int, default=STALE_MINUTES,
                        help=f"how old a reading gets before the 🚧 line (default {STALE_MINUTES})")
    parser.add_argument("--feed-file", default=None,
                        help="also append the line to this file, for a feed that reads it from elsewhere")


def run(args) -> int:
    feed_file = Path(args.feed_file).expanduser() if args.feed_file else None
    line = watch(read=not args.no_read, stale_minutes=args.stale_minutes, feed_file=feed_file)
    if line:
        print(line)
    return 0


if __name__ == "__main__":
    command = sys.argv[1] if len(sys.argv) > 1 else ""
    if command == "read":
        print(fuel_read())
    elif command == "watch":
        parser = argparse.ArgumentParser(prog="fuel_watch.py watch")
        add_arguments(parser)
        sys.exit(run(parser.parse_args(sys.argv[2:])))
    else:
        print("usage: fuel_watch.py read | watch [--no-read] [--stale-minutes N] [--feed-file <path>]")
        sys.exit(2)
