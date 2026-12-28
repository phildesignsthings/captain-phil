"""fuel_read and fuel-watch take a fresh reading in the crew's tmux session, and the watch says once when it's stale.

The tmux tests run their own tmux server: TMUX_TMPDIR points at a scratch folder, so a real
session of the same name on the machine is never seen or touched. Node is /bin/sh and the meter
a stand-in script, so no Claude Code screen is driven: the stand-in writes the fuel file the way
the meter does, from the usage screen when FAKE_USAGE is "ok", and from the stream on stdin when
it gets `--events -`.

Cron's /usr/bin/python3 has no ruamel, which the plugin package needs and fuel_watch doesn't. There
the module is imported on its own, the way the cron script imports it.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

try:
    from support import REPO  # noqa: F401  puts the plugin on the path
    from plugin import fuel_watch
except ModuleNotFoundError as error:
    if error.name not in ("ruamel", "hermes_yaml"):
        raise
    REPO = Path(__file__).resolve().parents[3]
    sys.path.insert(0, str(REPO / "packages" / "hermes" / "plugin"))
    import fuel_watch  # type: ignore[no-redef]

TMUX = shutil.which("tmux", path=os.pathsep.join([os.environ.get("PATH", ""), "/opt/homebrew/bin", "/usr/local/bin"]))
NODE = shutil.which("node") or "node"
CRON_PYTHON = "/usr/bin/python3"
NOW = datetime(2026, 12, 19, 19, 18, tzinfo=timezone.utc)

FAKE_METER = """#!/bin/sh
# Stands in for fuel-meter.mjs, run as `/bin/sh <this> <args>`.
out=""; events=""
while [ $# -gt 0 ]; do
  case "$1" in --out) out="$2"; shift ;; --events) events="$2"; shift ;; esac
  shift
done
now=$(date -u +%Y-%m-%dT%H:%M:%SZ)
if [ -n "$events" ]; then
  stream=$(cat)
  echo "$stream" > "$(dirname "$0")/stream.txt"
  case "$stream" in *rate_limit_event*) ;; *) echo "no rate_limit_event"; exit 1 ;; esac
  via=rate_limit_event
else
  [ "$FAKE_USAGE" = ok ] || { echo "fuel-meter: Claude Code isn't signed in to a plan in this shell"; exit 1; }
  via=/usage
fi
printf '{"read_at": "%s", "read_via": "%s", "session": {"used_percent": 7, "resets_at": null}, "week": {"used_percent": 40, "resets_at": null}}' "$now" "$via" > "$out"
echo "fuel-meter: wrote $out"
"""

FAKE_CLAUDE = """#!/bin/sh
cat > /dev/null
echo "token: ${CLAUDE_CODE_OAUTH_TOKEN:-unset} args: $*" >&2
echo '{"type":"rate_limit_event","rate_limit_info":{}}'
"""


def reading(minutes_old: float, via: str = "rate_limit_event", week: float = 40) -> dict:
    return {
        "read_at": (NOW - timedelta(minutes=minutes_old)).isoformat().replace("+00:00", "Z"),
        "read_via": via,
        "session": {"used_percent": 7, "resets_at": None},
        "week": {"used_percent": week, "resets_at": None},
    }


class Base(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(dir=os.environ.get("TMPDIR"))
        root = Path(self.dir.name)
        self.root = root
        self.sockets = root / "s"
        self.sockets.mkdir()
        self.cwd = root / "fuel"
        self.cwd.mkdir()
        self.fuel = root / "config" / "fuel.json"
        self.fuel.parent.mkdir()
        meter = root / "meter.sh"
        meter.write_text(FAKE_METER, encoding="utf-8")
        claude = root / "claude"
        claude.write_text(FAKE_CLAUDE, encoding="utf-8")
        claude.chmod(0o755)
        env = {
            "TMUX_TMPDIR": str(self.sockets),
            "CAPTAIN_PHIL_RUNS": str(root / "runs"),
            "CAPTAIN_PHIL_CLAUDE": str(claude),
            "CAPTAIN_PHIL_NODE": "/bin/sh",
            "CAPTAIN_PHIL_METER": str(meter),
            "CAPTAIN_PHIL_FUEL_CWD": str(self.cwd),
            "CAPTAIN_PHIL_FUEL": str(self.fuel),
            "CLAUDE_CODE_OAUTH_TOKEN": "set",
        }
        patcher = mock.patch.dict(os.environ, env)
        patcher.start()
        self.addCleanup(patcher.stop)
        for key in ("TMUX", "CAPTAIN_PHIL_CREW_SESSION", "FAKE_USAGE"):
            os.environ.pop(key, None)

    def tearDown(self):
        if TMUX:
            subprocess.run([TMUX, "kill-server"], capture_output=True)
        self.dir.cleanup()

    def session(self, name="crew", usage="ok"):
        # The session's environment is where the meter's window runs, as in the bots' own session.
        subprocess.run([TMUX, "new-session", "-d", "-s", name, "-e", f"FAKE_USAGE={usage}", "sleep 600"], check=True)

    def windows(self, name="crew"):
        found = subprocess.run([TMUX, "list-windows", "-t", f"={name}", "-F", "#{window_name}"], capture_output=True, text=True)
        return found.stdout.split()

    def written(self) -> dict:
        return json.loads(self.fuel.read_text(encoding="utf-8"))


class TakeReading(Base):
    @unittest.skipUnless(TMUX, "tmux isn't installed")
    def test_the_usage_screen_is_read_in_a_window_of_the_crew_session(self):
        self.session(usage="ok")
        got = fuel_watch.take_reading(wait_seconds=20)
        self.assertEqual(got, {"ok": True, "via": "/usage"})
        self.assertEqual(self.written()["read_via"], "/usage")
        time.sleep(0.5)
        self.assertEqual(len(self.windows()), 1)
        self.assertEqual(list((self.root / "runs").iterdir()), [])

    @unittest.skipUnless(TMUX, "tmux isn't installed")
    def test_when_the_screen_gives_nothing_a_one_word_run_feeds_its_event_to_the_meter(self):
        self.session(usage="no")
        got = fuel_watch.take_reading(wait_seconds=20)
        self.assertEqual(got, {"ok": True, "via": "rate_limit_event"})
        self.assertEqual(self.written()["read_via"], "rate_limit_event")
        stream = (self.root / "stream.txt").read_text(encoding="utf-8")
        self.assertIn("rate_limit_event", stream)

    def test_the_one_word_run_uses_the_keychain_login_not_the_token(self):
        folder = self.root / "runs" / "probe"
        folder.mkdir(parents=True)
        text = fuel_watch.read_script(folder, "/bin/sh", Path("/m.mjs"), "/c/claude", str(self.cwd), self.fuel)
        self.assertIn("env -u CLAUDE_CODE_OAUTH_TOKEN /c/claude -p --model haiku --output-format stream-json --verbose", text)
        self.assertIn("env -u CLAUDE_CODE_OAUTH_TOKEN /bin/sh /m.mjs --cwd", text)
        self.assertIn("--events - --out", text)

    @unittest.skipUnless(TMUX, "tmux isn't installed")
    def test_a_read_that_fails_both_ways_says_why_and_leaves_no_run_folder(self):
        self.session(usage="no")
        os.environ["CAPTAIN_PHIL_CLAUDE"] = "/usr/bin/true"
        got = fuel_watch.take_reading(wait_seconds=20)
        self.assertFalse(got["ok"])
        self.assertIn("no reading, from either the usage screen or a one-word run: no rate_limit_event", got["error"])
        self.assertEqual(list((self.root / "runs").iterdir()), [])
        self.assertFalse(self.fuel.exists())

    @unittest.skipUnless(TMUX, "tmux isn't installed")
    def test_a_read_that_gives_no_answer_in_time_leaves_no_run_folder(self):
        self.session(usage="ok")
        got = fuel_watch.take_reading(wait_seconds=0)
        self.assertIn("gave no answer in 0s", got["error"])
        self.assertEqual(list((self.root / "runs").iterdir()), [])

    @unittest.skipUnless(TMUX, "tmux isn't installed")
    def test_no_crew_session_names_the_fix(self):
        got = fuel_watch.take_reading(wait_seconds=5)
        self.assertFalse(got["ok"])
        self.assertIn("no crew tmux session", got["error"])
        self.assertIn("tmux new -s crew", got["error"])

    @unittest.skipUnless(TMUX, "tmux isn't installed")
    def test_a_missing_meter_folder_is_named(self):
        self.session()
        os.environ["CAPTAIN_PHIL_FUEL_CWD"] = str(self.root / "nowhere")
        got = fuel_watch.take_reading(wait_seconds=5)
        self.assertIn("doesn't exist", got["error"])

    @unittest.skipUnless(TMUX, "tmux isn't installed")
    def test_the_tool_returns_the_fresh_reading_and_how_it_was_taken(self):
        self.session(usage="ok")
        out = json.loads(fuel_watch.fuel_read({}))
        self.assertEqual(out["fresh_read"], "taken just now, via /usage")
        self.assertEqual(out["week"]["left_percent"], 60)
        self.assertLessEqual(out["age_minutes"], 1)

    def test_the_meter_is_the_one_in_this_checkout(self):
        os.environ.pop("CAPTAIN_PHIL_METER")
        self.assertEqual(fuel_watch.meter_path(), REPO / "packages" / "shared" / "fuel-meter.mjs")
        self.assertTrue(fuel_watch.meter_path().is_file())


class Watch(Base):
    def setUp(self):
        super().setUp()
        # The line asks run-voyage's fuel check, which needs a real Node, not the meter's stand-in.
        os.environ["CAPTAIN_PHIL_NODE"] = NODE

    def tick(self, minutes_old=None, week=40, **kwargs) -> str:
        if minutes_old is not None:
            self.fuel.write_text(json.dumps(reading(minutes_old, week=week)), encoding="utf-8")
        return fuel_watch.watch(read=False, now=NOW, **kwargs)

    def test_a_reading_under_an_hour_old_says_nothing(self):
        self.assertEqual(self.tick(59), "")

    def test_a_reading_over_an_hour_old_posts_one_line_once(self):
        line = self.tick(245)
        self.assertTrue(line.startswith("🚧 fuel: the last reading is 4.1 hours old"), line)
        self.assertIn("via rate_limit_event", line)
        self.assertIn("so the first mate files cards on 1 heavy lane, 2 light (stale reading).", line)
        self.assertEqual(line.count("\n"), 0)
        self.assertEqual(self.tick(), "")
        self.assertEqual(self.tick(), "")

    def test_a_fresh_reading_clears_it_and_the_next_stale_one_posts_again(self):
        self.assertTrue(self.tick(90))
        self.assertEqual(self.tick(5), "")
        self.assertFalse((self.fuel.parent / fuel_watch.STATE_NAME).exists())
        self.assertTrue(self.tick(70))

    def test_a_newer_reading_that_is_still_stale_posts_again(self):
        self.assertTrue(self.tick(300))
        self.assertTrue(self.tick(120))

    def test_past_six_hours_the_line_says_one_lane(self):
        self.assertIn("files cards on 1 lane in all, heavy or light (no reading in 6 hours)", self.tick(7 * 60))

    def test_a_stale_reading_the_fuel_check_holds_never_says_the_crew_runs(self):
        line = self.tick(120, week=90)
        self.assertIn("so the first mate holds every card until the meter reads again", line)
        self.assertIn("the week is at 90%", line)
        self.assertNotIn("files cards", line)
        self.assertNotIn("narrow road", line)

    def test_past_six_hours_a_week_at_85_still_holds(self):
        line = self.tick(7 * 60, week=86)
        self.assertIn("holds every card", line)
        self.assertNotIn("lane in all", line)

    def test_no_reading_at_all_says_every_card_holds(self):
        line = self.tick()
        self.assertTrue(line.startswith("🚧 fuel: no usable reading"), line)
        self.assertIn("holds every card", line)
        self.assertEqual(self.tick(), "")

    def test_the_line_also_goes_to_the_feed_file(self):
        feed = self.root / "feed" / "feed.log"
        line = self.tick(90, feed_file=feed)
        self.assertEqual(feed.read_text(encoding="utf-8"), line + "\n")
        self.tick(feed_file=feed)
        self.assertEqual(feed.read_text(encoding="utf-8").count("🚧"), 1)

    def test_the_stale_line_can_be_set(self):
        self.assertEqual(self.tick(20, stale_minutes=30), "")
        self.assertTrue(self.tick(40, stale_minutes=30))

    def assert_the_check_could_not_say(self, line, reason):
        self.assertTrue(line.startswith("🚧 fuel: the last reading is"), line)
        self.assertIn(f"so the fuel check couldn't say what the first mate does ({reason}", line)
        for claim in ("files cards", "holds every card", "lane", "narrow road"):
            self.assertNotIn(claim, line)

    def test_a_missing_node_binary_says_the_check_could_not_say(self):
        missing = str(self.root / "no-node")
        os.environ["CAPTAIN_PHIL_NODE"] = missing
        line = self.tick(120)
        self.assert_the_check_could_not_say(line, "the fuel check couldn't run: ")
        self.assertIn(missing, line)

    def test_a_missing_check_script_says_the_check_could_not_say(self):
        # An empty tree: neither place gate_script() looks holds fuel-gate.mjs.
        with mock.patch.object(fuel_watch.fuel, "PLUGIN_DIR", self.root / "a" / "b" / "plugin"):
            line = self.tick(120)
        self.assert_the_check_could_not_say(line, "run-voyage's fuel-gate.mjs isn't beside this plugin)")

    @unittest.skipUnless(os.path.exists(CRON_PYTHON), f"{CRON_PYTHON} isn't there")
    def test_the_cron_python_says_the_check_could_not_say_without_node(self):
        missing = str(self.root / "no-node")
        os.environ["CAPTAIN_PHIL_NODE"] = missing
        self.fuel.write_text(json.dumps(reading(24 * 60)), encoding="utf-8")
        got = subprocess.run([CRON_PYTHON, str(Path(fuel_watch.__file__)), "watch", "--no-read"], capture_output=True, text=True)
        self.assertEqual(got.returncode, 0, got.stderr)
        self.assert_the_check_could_not_say(got.stdout, "the fuel check couldn't run: ")
        self.assertIn(missing, got.stdout)

    @unittest.skipUnless(TMUX, "tmux isn't installed")
    def test_a_failed_fresh_read_is_named_on_the_line(self):
        self.fuel.write_text(json.dumps(reading(245)), encoding="utf-8")
        line = fuel_watch.watch(read=True, now=NOW)
        self.assertIn("Fresh read failed: no crew tmux session", line)

    def test_the_script_runs_on_its_own_as_a_cron_job_would(self):
        self.fuel.write_text(json.dumps(reading(24 * 60)), encoding="utf-8")
        script = Path(fuel_watch.__file__)
        got = subprocess.run(["python3", str(script), "watch", "--no-read"], capture_output=True, text=True)
        self.assertEqual(got.returncode, 0, got.stderr)
        self.assertTrue(got.stdout.startswith("🚧 fuel: the last reading is"), got.stdout)
        again = subprocess.run(["python3", str(script), "watch", "--no-read"], capture_output=True, text=True)
        self.assertEqual(again.stdout, "")


if __name__ == "__main__":
    unittest.main()
