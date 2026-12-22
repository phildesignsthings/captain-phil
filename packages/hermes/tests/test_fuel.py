"""fuel_left reads the fuel meter's file and says how much of the seat is left."""

from __future__ import annotations

import json
import os
import subprocess
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

from support import REPO  # puts the plugin on the path
from plugin import fuel, fuel_watch, hook

NOW = datetime(2026, 12, 15, 12, 0, tzinfo=timezone.utc)


def reading(**overrides) -> dict:
    out = {
        "read_at": "2026-12-15T11:50:00Z",
        "session": {"used_percent": 40, "resets_at": "2026-12-15T14:00:00Z"},
        "week": {"used_percent": 62.5, "resets_at": "2026-12-19T08:00:00Z"},
    }
    out.update(overrides)
    return out


class FuelLeft(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.path = Path(self.dir.name) / "fuel.json"

    def tearDown(self):
        self.dir.cleanup()

    def ask(self, data=None, raw=None) -> dict:
        if raw is not None:
            self.path.write_text(raw, encoding="utf-8")
        elif data is not None:
            self.path.write_text(json.dumps(data), encoding="utf-8")
        return json.loads(fuel.fuel_left({}, path=self.path, now=NOW))

    def test_a_reading_gives_what_is_left_of_both_windows(self):
        out = self.ask(reading())
        self.assertEqual(out["session"], {"used_percent": 40, "left_percent": 60, "resets_at": "2026-12-15T14:00:00Z"})
        self.assertEqual(out["week"]["left_percent"], 37.5)
        self.assertEqual(out["week"]["resets_at"], "2026-12-19T08:00:00Z")
        self.assertEqual(out["read_at"], "2026-12-15T11:50:00Z")
        self.assertEqual(out["age_minutes"], 10)
        self.assertEqual(out["source"], str(self.path))

    def test_no_file_yet_is_an_error_naming_the_path(self):
        out = self.ask()
        self.assertIn("error", out)
        self.assertIn(str(self.path), out["error"])
        self.assertIn("the fuel meter hasn't run yet", out["error"])

    def test_a_broken_file_is_an_error_not_a_crash(self):
        for raw in ("{not json", "[]", json.dumps(reading(session={"used_percent": "lots"})),
                    json.dumps(reading(week={"used_percent": 140, "resets_at": "x"})),
                    json.dumps(reading(read_at="yesterday")), json.dumps({"session": {}})):
            with self.subTest(raw=raw):
                self.assertIn("error", self.ask(raw=raw))

    def test_a_seat_with_no_five_hour_window_reads_as_session_null(self):
        out = self.ask(reading(session=None))
        self.assertNotIn("error", out)
        self.assertIsNone(out["session"])
        self.assertIn("no five-hour window", out["note"])
        self.assertEqual(out["week"]["left_percent"], 37.5)
        self.assertEqual(out["age_minutes"], 10)

    def test_a_reading_with_no_session_key_is_still_an_error(self):
        data = reading()
        del data["session"]
        out = self.ask(data)
        self.assertIn("error", out)
        self.assertIn("`session`", out["error"])

    def test_a_session_that_is_not_a_window_is_still_an_error(self):
        for session in ("none", [], 0, False, {}, {"used_percent": "lots"}, {"used_percent": -1}, {"used_percent": True}):
            with self.subTest(session=session):
                self.assertIn("error", self.ask(reading(session=session)))

    def test_the_week_is_never_allowed_to_be_null(self):
        self.assertIn("error", self.ask(reading(week=None)))

    def test_a_reading_with_a_session_carries_no_note(self):
        self.assertNotIn("note", self.ask(reading()))

    def test_extra_fields_the_meter_adds_pass_through(self):
        out = self.ask(reading(extra_usage={"spent": 0}))
        self.assertEqual(out["extra_usage"], {"spent": 0})

    def meter(self, stream: str) -> datetime:
        """Runs the meter on a stream in packages/shared/fixtures into the test's file, and returns the reading's time."""
        node = hook.node_binary()
        if not node:
            self.skipTest("needs Node on PATH")
        fixture = REPO / "packages" / "shared" / "fixtures" / stream
        run = subprocess.run(
            [node, str(REPO / "packages" / "shared" / "fuel-meter.mjs"), "--events", str(fixture), "--out", str(self.path)],
            capture_output=True, text=True, timeout=60,
        )
        self.assertEqual(run.returncode, 0, run.stderr)
        return datetime.fromisoformat(json.loads(self.path.read_text(encoding="utf-8"))["read_at"].replace("Z", "+00:00"))

    def test_a_reading_from_a_runs_rate_limit_event_reads_like_one_from_usage(self):
        read_at = self.meter("stream-week-only.jsonl")
        out = json.loads(fuel.fuel_left({}, path=self.path, now=read_at + timedelta(minutes=10)))
        self.assertNotIn("error", out)
        self.assertEqual(out["read_via"], "rate_limit_event")
        self.assertEqual(out["read_at"], "2026-12-16T15:33:34.978Z")
        self.assertIsNone(out["session"])
        self.assertIn("note", out)
        self.assertEqual(out["week"], {"used_percent": 11, "left_percent": 89, "resets_at": "2026-12-22T07:00:00.000Z"})
        self.assertEqual(out["age_minutes"], 10)

    def test_a_rate_limit_event_with_both_windows_reads_both(self):
        read_at = self.meter("stream-two-windows.jsonl")
        out = json.loads(fuel.fuel_left({}, path=self.path, now=read_at + timedelta(minutes=5)))
        self.assertNotIn("error", out)
        self.assertEqual(out["session"], {"used_percent": 59, "left_percent": 41, "resets_at": "2026-09-25T17:10:00.000Z"})
        self.assertEqual(out["week"], {"used_percent": 14, "left_percent": 86, "resets_at": "2026-09-29T07:00:00.000Z"})
        self.assertEqual(out["age_minutes"], 5)

    def test_the_path_comes_from_the_environment_first(self):
        with mock.patch.dict(os.environ, {"CAPTAIN_PHIL_FUEL": str(self.path)}):
            self.assertEqual(fuel.fuel_path(), self.path)
        with mock.patch.dict(os.environ, {}, clear=True):
            self.assertEqual(fuel.fuel_path(home=Path("/Users/bot")), Path("/Users/bot/.config/captain-phil/fuel.json"))

    def test_the_handler_takes_the_registry_arguments(self):
        with mock.patch.dict(os.environ, {"CAPTAIN_PHIL_FUEL": str(self.path)}):
            self.path.write_text(json.dumps(reading()), encoding="utf-8")
            out = json.loads(fuel.handle({}, task_id="t1"))
        self.assertIn("session", out)


class Registration(unittest.TestCase):
    def test_the_plugin_registers_fuel_left_with_its_schema(self):
        import plugin

        ctx = mock.Mock()
        plugin.register(ctx)
        calls = {c.kwargs["name"]: c.kwargs for c in ctx.register_tool.call_args_list}
        self.assertEqual(sorted(calls), ["claude_code", "fuel_left", "fuel_read"])
        self.assertEqual(calls["fuel_read"]["schema"]["name"], "fuel_read")
        self.assertIs(calls["fuel_read"]["handler"], fuel_watch.handle)
        kwargs = calls["fuel_left"]
        self.assertEqual(kwargs["name"], "fuel_left")
        self.assertEqual(kwargs["schema"]["name"], "fuel_left")
        self.assertTrue(kwargs["schema"]["description"])
        self.assertEqual(kwargs["schema"]["parameters"]["type"], "object")
        self.assertIs(kwargs["handler"], fuel.handle)

    def test_the_manifest_declares_the_tool(self):
        manifest = (REPO / "packages" / "hermes" / "plugin" / "plugin.yaml").read_text(encoding="utf-8")
        self.assertRegex(manifest, r"provides_tools:\s*\n\s*- fuel_left")
