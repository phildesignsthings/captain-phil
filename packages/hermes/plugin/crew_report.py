"""`hermes captain-phil crew-report`: the crew's usage, per hand and per day.

A measuring stick for how the crew spends its seat. It reads only documented surfaces:

  hermes -p <hand> sessions export --after <day> --before <day+1> <file>
                         one session per line, with its token totals, tool-call count,
                         API-call count, system prompt and messages (docs: reference/cli-commands,
                         "hermes sessions export")
  hermes kanban list --json --status done --archived
                         the cards each hand finished (docs: user-guide/features/kanban)
  the fuel meter's file  the seat's five-hour window and week (run-voyage references/fuel.md)

Per hand and day it prints sessions, tokens, tool calls, cards done, tokens per finished card,
the start load and the context per call. The start load is the median of the system prompt plus
the first message, in characters / 4, a rough token count: the export holds no per-turn token
counts, so this measures what a leg loads before its first step. The context per call is the
median of a session's input-side tokens over its API calls.

`--sample` appends one line to the samples file instead: the fuel reading, the road's width from
run-voyage's fuel check, and the running cards by hand and weight. Run it on a schedule (every 15
minutes, say), and the report prints the day's samples, so the lanes and the fuel show over time.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import statistics
import subprocess
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

from . import fuel

HANDS = ("first-mate", "navigator", "designer", "builder", "reviewer", "scribe")
SAMPLES_ENV = "CAPTAIN_PHIL_CREW_SAMPLES"
PLUGIN_DIR = Path(__file__).resolve().parent
WEIGHT = re.compile(r"\*\*Weight:\*\*\s*(heavy|light)", re.I)
ROAD = re.compile(r"road: (\d+) heavy lanes?, (\d+) light")
ROAD_IN_ALL = re.compile(r"road: (\d+) lanes? in all")


def hermes_bin() -> str:
    return os.environ.get("HERMES_BIN") or shutil.which("hermes") or str(Path.home() / ".local" / "bin" / "hermes")


def run_cmd(argv: list[str]) -> str:
    return subprocess.run(argv, capture_output=True, text=True, timeout=600, check=True).stdout


def samples_path() -> Path:
    return Path(os.environ.get(SAMPLES_ENV) or Path.home() / ".config" / "captain-phil" / "crew-samples.jsonl").expanduser()


def fuel_gate() -> Path | None:
    # The repo keeps skills two folders above the plugin; the built package keeps them beside it.
    for root in (PLUGIN_DIR.parents[1], PLUGIN_DIR.parent):
        script = root / "skills" / "first-mate" / "run-voyage" / "scripts" / "fuel-gate.mjs"
        if script.is_file():
            return script
    return None


# -- Reading -----------------------------------------------------------------------------------


def sessions_for(hand: str, day: datetime, run=run_cmd) -> list[dict]:
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "export.jsonl"
        after, before = day.isoformat(), (day + timedelta(days=1)).isoformat()
        run([hermes_bin(), "-p", hand, "sessions", "export", "--after", after, "--before", before, str(out)])
        if not out.is_file():
            return []
        return [json.loads(line) for line in out.read_text(encoding="utf-8").split("\n") if line.strip()]


def done_cards(run=run_cmd) -> list[dict]:
    got = json.loads(run([hermes_bin(), "kanban", "list", "--json", "--status", "done", "--archived"]) or "[]")
    return got if isinstance(got, list) else got.get("tasks", [])


def running_cards(run=run_cmd) -> list[dict]:
    got = json.loads(run([hermes_bin(), "kanban", "list", "--json", "--status", "running"]) or "[]")
    return got if isinstance(got, list) else got.get("tasks", [])


# -- Measuring ---------------------------------------------------------------------------------


def median(values) -> int | None:
    values = [v for v in values if v is not None]
    return int(statistics.median(values)) if values else None


def start_load(session: dict) -> int:
    first = next((m for m in session.get("messages") or [] if m.get("role") == "user"), {})
    content = first.get("content")
    text = content if isinstance(content, str) else json.dumps(content or "")
    return (len(session.get("system_prompt") or "") + len(text)) // 4


def context_per_call(session: dict) -> int | None:
    calls = session.get("api_call_count") or 0
    if not calls:
        return None
    return (session.get("input_tokens", 0) + session.get("cache_read_tokens", 0) + session.get("cache_write_tokens", 0)) // calls


def tokens(session: dict) -> int:
    return sum(session.get(k) or 0 for k in ("input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens"))


def hand_row(hand: str, sessions: list[dict], cards: list[dict], start: float, end: float) -> dict:
    done = [c for c in cards if c.get("assignee") == hand and c.get("completed_at") and start <= c["completed_at"] < end]
    total = sum(tokens(s) for s in sessions)
    return {
        "hand": hand,
        "sessions": len(sessions),
        "tokens": total,
        "tool_calls": sum(s.get("tool_call_count") or 0 for s in sessions),
        "cards_done": len(done),
        "tokens_per_card": total // len(done) if done else None,
        "start_load": median(start_load(s) for s in sessions),
        "context_per_call": median(context_per_call(s) for s in sessions),
    }


def day_samples(path: Path, start: float, end: float) -> list[dict]:
    if not path.is_file():
        return []
    rows = [json.loads(line) for line in path.read_text(encoding="utf-8").split("\n") if line.strip()]
    return [r for r in rows if start <= datetime.fromisoformat(r["at"]).timestamp() < end]


# -- Sampling ----------------------------------------------------------------------------------


def take_sample(run=run_cmd, now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    reading = json.loads(fuel.fuel_left({}))
    road = None
    gate = fuel_gate()
    if gate:
        line = subprocess.run(["node", str(gate)], capture_output=True, text=True, timeout=60).stdout
        found = ROAD.search(line)
        single = ROAD_IN_ALL.search(line)
        if found:
            road = {"heavy": int(found[1]), "light": int(found[2])}
        elif single:
            road = {"heavy": 1, "light": 1, "total": int(single[1])}
        else:
            road = "hold" if line.startswith("HOLD") else None
    lanes: dict = {}
    for card in running_cards(run):
        found = WEIGHT.search(card.get("body") or "")
        weight = found[1].lower() if found else "unmarked"
        lanes.setdefault(card.get("assignee") or "nobody", {}).setdefault(weight, 0)
        lanes[card.get("assignee") or "nobody"][weight] += 1
    session = reading.get("session") or {}
    week = reading.get("week") or {}
    return {
        "at": now.isoformat(timespec="seconds"),
        "five_hour_used": session.get("used_percent"),
        "week_used": week.get("used_percent"),
        "road": road,
        "running": lanes,
    }


# -- Printing ----------------------------------------------------------------------------------


def fmt(n) -> str:
    if n is None:
        return "-"
    return f"{n / 1e6:.1f}M" if n >= 1e6 else f"{n / 1e3:.0f}k" if n >= 1e3 else str(n)


def road_text(road) -> str:
    if isinstance(road, str):
        return road
    if not road:
        return "-"
    if road.get("total"):
        return f"{road['total']} in all"
    return f"{road['heavy']} heavy, {road['light']} light"


def report(day: datetime, rows: list[dict], samples: list[dict]) -> str:
    lines = [f"Crew usage, {day.date().isoformat()}", ""]
    head = ("hand", "sessions", "tokens", "tool calls", "cards done", "tokens/card", "start load", "context/call")
    lines.append(" | ".join(head))
    for r in rows:
        cells = (r["hand"], str(r["sessions"]), fmt(r["tokens"]), str(r["tool_calls"]), str(r["cards_done"]),
                 fmt(r["tokens_per_card"]), fmt(r["start_load"]), fmt(r["context_per_call"]))
        lines.append(" | ".join(cells))
    lines += ["", "Fuel and lanes over the day:" if samples else "Fuel and lanes: no samples (run crew-report --sample on a schedule)."]
    for s in samples:
        road = road_text(s["road"])
        running = ", ".join(f"{h} {'/'.join(f'{n} {w}' for w, n in sorted(ws.items()))}" for h, ws in sorted(s["running"].items())) or "none"
        lines.append(f"  {s['at'][11:16]}  five-hour {s['five_hour_used']}%, week {s['week_used']}%  road {road}  running: {running}")
    return "\n".join(lines)


def add_arguments(parser) -> None:
    parser.add_argument("--day", default=None, help="the day to report, YYYY-MM-DD in local time (default: today)")
    parser.add_argument("--hands", default=",".join(HANDS), help="comma-separated hand profiles")
    parser.add_argument("--json", action="store_true", help="print the rows and samples as JSON")
    parser.add_argument("--sample", action="store_true", help="append one fuel and lanes sample, and print nothing else")


def run(args, run_cmd_fn=run_cmd) -> int:
    if args.sample:
        sample = take_sample(run_cmd_fn)
        path = samples_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as f:
            f.write(json.dumps(sample) + "\n")
        print(json.dumps(sample))
        return 0
    local = datetime.now().astimezone()
    day = datetime.fromisoformat(args.day).astimezone() if args.day else local
    day = day.replace(hour=0, minute=0, second=0, microsecond=0)
    start, end = day.timestamp(), (day + timedelta(days=1)).timestamp()
    cards = done_cards(run_cmd_fn)
    rows = [hand_row(h, sessions_for(h, day, run_cmd_fn), cards, start, end) for h in args.hands.split(",") if h]
    samples = day_samples(samples_path(), start, end)
    print(json.dumps({"day": day.date().isoformat(), "hands": rows, "samples": samples}) if args.json else report(day, rows, samples))
    return 0
