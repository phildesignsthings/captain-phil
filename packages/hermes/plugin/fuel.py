"""The fuel_left tool: how much of the seat's usage is left, from the fuel meter's last reading.

The meter (packages/shared/fuel-meter.mjs, gate 6) reads the seat's usage and writes one JSON
file. This tool only reads that file, so a bot can check its fuel before filing a card. The
file's shape, which the meter writes:

  {
    "read_at": "2026-12-15T11:50:00Z",                                   when the meter read the seat
    "session": {"used_percent": 40, "resets_at": "2026-12-15T14:00:00Z"},   the five-hour window
    "week":    {"used_percent": 62.5, "resets_at": "2026-12-19T08:00:00Z"}  the week
  }

A seat with no five-hour window reads "session": null. The tool returns it as null and adds a
"note" saying the seat has no five-hour window. A missing `session` key, or one that holds
anything but null or an object, is still an error, and so is a null week.

Any other key the meter adds is passed through. The file sits at CAPTAIN_PHIL_FUEL, or at
~/.config/captain-phil/fuel.json in the bots' user's home.

`gate()` asks run-voyage's fuel check (fuel-gate.mjs) for its verdict on the same file, so the
plugin's tools say what the first mate does without restating the check's rules.

A handler returns a JSON string, and an error is returned as {"error": ...}, never raised
(docs: developer-guide/adding-tools, "Key Rules").
"""

from __future__ import annotations

import json
import os
import re
import subprocess
from datetime import datetime, timezone
from pathlib import Path

ENV = "CAPTAIN_PHIL_FUEL"
PLUGIN_DIR = Path(__file__).resolve().parent
ROAD = re.compile(r"road: (\d+) heavy lanes?, (\d+) light")
ROAD_IN_ALL = re.compile(r"road: (\d+) lanes? in all")
WINDOWS = ("session", "week")
NO_SESSION = "This seat has no five-hour window, so only the week limits it."

SCHEMA = {
    "name": "fuel_left",
    "description": (
        "How much of the seat's usage is left, from the fuel meter's last reading: the percent "
        "used and left of the five-hour session window (null, with a note, on a seat that has "
        "none) and of the week, when each resets, and "
        "how many minutes old the reading is. Read it before filing a card."
    ),
    "parameters": {"type": "object", "properties": {}, "required": []},
}


def fuel_path(home: Path | None = None) -> Path:
    found = os.environ.get(ENV)
    if found:
        return Path(found).expanduser()
    return (home or Path.home()) / ".config" / "captain-phil" / "fuel.json"


def _when(value) -> datetime:
    when = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    return when if when.tzinfo else when.replace(tzinfo=timezone.utc)


def _window(reading: dict, name: str) -> dict | None:
    window = reading.get(name)
    if name == "session" and name in reading and window is None:
        return None
    if not isinstance(window, dict):
        raise ValueError(f"no `{name}` window")
    used = window.get("used_percent")
    if isinstance(used, bool) or not isinstance(used, (int, float)) or not 0 <= used <= 100:
        raise ValueError(f"`{name}.used_percent` is {used!r}, not a number from 0 to 100")
    return {"used_percent": used, "left_percent": round(100 - used, 2), "resets_at": window.get("resets_at")}


def fuel_left(args: dict | None = None, path: Path | None = None, now: datetime | None = None) -> str:
    path = path or fuel_path()
    try:
        reading = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return json.dumps({"error": f"No fuel reading at {path}: the fuel meter hasn't run yet."})
    except (OSError, json.JSONDecodeError) as error:
        return json.dumps({"error": f"The fuel reading at {path} can't be read: {error}"})
    try:
        if not isinstance(reading, dict):
            raise ValueError("it isn't a JSON object")
        read_at = _when(reading.get("read_at"))
        out = {key: value for key, value in reading.items() if key not in WINDOWS}
        out.update({name: _window(reading, name) for name in WINDOWS})
    except (TypeError, ValueError) as error:
        return json.dumps({"error": f"The fuel reading at {path} is malformed: {error}"})
    if out["session"] is None:
        out["note"] = NO_SESSION
    age = ((now or datetime.now(timezone.utc)) - read_at).total_seconds() / 60
    out.update({"age_minutes": round(age), "source": str(path)})
    return json.dumps(out)


def gate_script() -> Path | None:
    # The repo keeps skills three folders above the plugin; the built package keeps them beside it.
    for root in (PLUGIN_DIR.parents[2], PLUGIN_DIR.parent):
        script = root / "skills" / "first-mate" / "run-voyage" / "scripts" / "fuel-gate.mjs"
        if script.is_file():
            return script
    return None


def parse_gate(line: str) -> dict:
    """The fuel check's line as {"verdict": "file", "hold" or None, "reason", "road", "road_text", "resumes"}."""
    line = line.strip()
    parts = line.split(" · ")
    verdict = parts[0].lower() if parts[0] in ("FILE", "HOLD") else None
    tail = parts[2] if len(parts) > 2 else ""
    resumes = re.fullmatch(r"resumes (\d{4}-\d\d-\d\dT\S+)", tail)
    road = None
    found = ROAD.search(line)
    single = ROAD_IN_ALL.search(line)
    if found:
        road = {"heavy": int(found[1]), "light": int(found[2])}
    elif single:
        road = {"heavy": 1, "light": 1, "total": int(single[1])}
    return {
        "verdict": verdict,
        "reason": parts[1] if verdict and len(parts) > 1 else (line or "no answer"),
        "road": road if verdict == "file" else None,
        "road_text": tail.removeprefix("road: ") if verdict == "file" and tail.startswith("road: ") else None,
        "resumes": resumes[1] if verdict == "hold" and resumes else None,
    }


def gate(path: Path | None = None, now: datetime | None = None, node: str = "node") -> dict:
    """The fuel check's verdict on the reading at `path`, from fuel-gate.mjs itself (parse_gate's shape).

    `now` pins the check's clock (CAPTAIN_PHIL_FUEL_NOW). A check that can't run comes back with
    verdict None and the reason.
    """
    script = gate_script()
    if not script:
        return parse_gate("run-voyage's fuel-gate.mjs isn't beside this plugin")
    env = dict(os.environ)
    if now:
        env["CAPTAIN_PHIL_FUEL_NOW"] = now.astimezone(timezone.utc).isoformat()
    try:
        got = subprocess.run([node, str(script), "--fuel", str(path or fuel_path())],
                             capture_output=True, text=True, timeout=60, env=env)
    except (OSError, subprocess.TimeoutExpired) as error:
        return parse_gate(f"the fuel check couldn't run: {error}")
    return parse_gate(got.stdout or got.stderr)


def handle(args: dict, **kwargs) -> str:
    """The registry handler: (args, **kwargs) (docs: developer-guide/adding-tools, "Key Rules")."""
    del kwargs
    return fuel_left(args)
