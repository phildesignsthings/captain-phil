"""fuel_left reads the fuel meter's file and says how much of the seat is left."""

from __future__ import annotations

import json
import os
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

from support import REPO  # noqa: F401  (puts the plugin on the path)
from plugin import fuel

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

    def test_extra_fields_the_meter_adds_pass_through(self):
        out = self.ask(reading(extra_usage={"spent": 0}))
        self.assertEqual(out["extra_usage"], {"spent": 0})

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
        self.assertEqual(sorted(calls), ["claude_code", "fuel_left"])
        kwargs = calls["fuel_left"]
        self.assertEqual(kwargs["name"], "fuel_left")
        self.assertEqual(kwargs["schema"]["name"], "fuel_left")
        self.assertTrue(kwargs["schema"]["description"])
        self.assertEqual(kwargs["schema"]["parameters"]["type"], "object")
        self.assertIs(kwargs["handler"], fuel.handle)

    def test_the_manifest_declares_the_tool(self):
        manifest = (REPO / "packages" / "hermes" / "plugin" / "plugin.yaml").read_text(encoding="utf-8")
        self.assertRegex(manifest, r"provides_tools:\s*\n\s*- fuel_left")
