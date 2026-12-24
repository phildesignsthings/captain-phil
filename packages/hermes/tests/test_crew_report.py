"""Tests for crew-report: the per-hand, per-day usage table and the fuel and lanes samples."""

from __future__ import annotations

import io
import json
import os
import tempfile
import unittest
from argparse import Namespace
from contextlib import redirect_stdout
from datetime import datetime, timedelta, timezone
from pathlib import Path

from support import REPO  # noqa: F401  (puts the plugin on the path)

from plugin import crew_report, fuel

DAY = datetime(2026, 12, 17).astimezone()
NOON = (DAY + timedelta(hours=12)).timestamp()


def session(tokens_in=1000, calls=4, tools=10, prompt="x" * 400, first="y" * 400):
    return {
        "input_tokens": 10, "output_tokens": 90, "cache_read_tokens": tokens_in, "cache_write_tokens": 200,
        "tool_call_count": tools, "api_call_count": calls, "system_prompt": prompt,
        "messages": [{"role": "user", "content": first}, {"role": "assistant", "content": "ok"}],
    }


def fake_hermes(exports: dict, done: list, running: list | None = None):
    """A stand-in for the hermes CLI: writes each hand's export, and answers kanban list."""
    def run(argv):
        if argv[1:3] == ["kanban", "list"]:
            return json.dumps(running if "running" in argv else done)
        hand, out = argv[2], Path(argv[-1])
        out.write_text("".join(json.dumps(s) + "\n" for s in exports.get(hand, [])), encoding="utf-8")
        return ""
    return run


class Measures(unittest.TestCase):
    def test_a_hands_row(self):
        cards = [{"assignee": "designer", "completed_at": NOON}, {"assignee": "designer", "completed_at": NOON - 86400},
                 {"assignee": "builder", "completed_at": NOON}]
        row = crew_report.hand_row("designer", [session(), session(tokens_in=3000, calls=2)], cards,
                                   DAY.timestamp(), (DAY + timedelta(days=1)).timestamp())
        self.assertEqual(row["sessions"], 2)
        self.assertEqual(row["tokens"], 1300 + 3300)
        self.assertEqual(row["tool_calls"], 20)
        self.assertEqual(row["cards_done"], 1, "only the designer's card finished on the day counts")
        self.assertEqual(row["tokens_per_card"], 4600)
        self.assertEqual(row["start_load"], 200, "system prompt plus first message, in characters / 4")
        self.assertEqual(row["context_per_call"], (1210 // 4 + 3210 // 2) // 2)

    def test_no_cards_done_leaves_tokens_per_card_empty(self):
        row = crew_report.hand_row("scribe", [session()], [], 0, 1e12)
        self.assertIsNone(row["tokens_per_card"])

    def test_a_session_with_no_api_calls_has_no_context_per_call(self):
        self.assertIsNone(crew_report.context_per_call(session(calls=0)))


class Command(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        os.environ[crew_report.SAMPLES_ENV] = str(Path(self.tmp.name) / "samples.jsonl")
        self.addCleanup(os.environ.pop, crew_report.SAMPLES_ENV, None)
        os.environ["CAPTAIN_PHIL_FUEL"] = str(Path(self.tmp.name) / "no-fuel.json")
        self.addCleanup(os.environ.pop, "CAPTAIN_PHIL_FUEL", None)

    def report(self, **kw):
        args = Namespace(day="2026-12-17", hands="designer,builder", json=True, sample=False, **kw)
        out = io.StringIO()
        with redirect_stdout(out):
            code = crew_report.run(args, fake_hermes({"designer": [session()]}, [{"assignee": "designer", "completed_at": NOON}]))
        return code, out.getvalue()

    def test_the_report_reads_each_hand_and_the_done_cards(self):
        code, out = self.report()
        self.assertEqual(code, 0)
        got = json.loads(out)
        self.assertEqual([r["hand"] for r in got["hands"]], ["designer", "builder"])
        self.assertEqual(got["hands"][0]["cards_done"], 1)
        self.assertEqual(got["hands"][1]["sessions"], 0)

    def test_the_days_samples_show_in_the_report(self):
        path = Path(os.environ[crew_report.SAMPLES_ENV])
        at = datetime.fromtimestamp(NOON).astimezone().isoformat()
        path.write_text(json.dumps({"at": at, "five_hour_used": 40, "week_used": 60,
                                    "road": {"heavy": 2, "light": 4}, "running": {"designer": {"heavy": 1}}}) + "\n")
        got = json.loads(self.report()[1])
        self.assertEqual(len(got["samples"]), 1)
        text = crew_report.report(DAY, got["hands"], got["samples"])
        self.assertIn("road 2 heavy, 4 light  running: designer 1 heavy", text)

    def test_a_sample_counts_running_cards_by_hand_and_weight(self):
        running = [{"assignee": "designer", "body": "**Weight:** heavy\n..."}, {"assignee": "builder", "body": "no weight line"}]
        sample = crew_report.take_sample(fake_hermes({}, [], running))
        self.assertEqual(sample["running"], {"designer": {"heavy": 1}, "builder": {"unmarked": 1}})
        self.assertIsNone(sample["five_hour_used"], "no reading, so no number")
        self.assertEqual(sample["road"], "hold", "the fuel check holds with no reading")

    def test_a_title_tag_counts_and_wins_over_the_body_weight_line(self):
        running = [{"assignee": "designer", "title": "[heavy] Leg 1 of 2: draw", "body": "no weight line"},
                   {"assignee": "builder", "title": "[Light] Leg 2 of 2: a fix", "body": "**Weight:** heavy"}]
        sample = crew_report.take_sample(fake_hermes({}, [], running))
        self.assertEqual(sample["running"], {"designer": {"heavy": 1}, "builder": {"light": 1}})

    def test_a_sample_past_six_hours_records_one_lane_in_all(self):
        now = datetime(2026, 12, 17, 18, 0, tzinfo=timezone.utc)
        Path(os.environ["CAPTAIN_PHIL_FUEL"]).write_text(json.dumps({
            "read_at": (now - timedelta(hours=7)).isoformat(),
            "session": {"used_percent": 10, "resets_at": None},
            "week": {"used_percent": 40, "resets_at": None},
        }), encoding="utf-8")
        sample = crew_report.take_sample(fake_hermes({}, [], []), now=now)
        self.assertEqual(sample["road"], {"heavy": 1, "light": 1, "total": 1})
        self.assertIn("road 1 in all  running: none", crew_report.report(DAY, [], [sample]))


class GateLine(unittest.TestCase):
    def test_one_lane_in_all_reads_as_a_total(self):
        got = fuel.parse_gate("FILE · five-hour window at 0%, week at 40%, stale reading 420 minutes old · "
                              "road: 1 lane in all, heavy or light (no reading in 6 hours)")
        self.assertEqual(got["verdict"], "file")
        self.assertEqual(got["road"], {"heavy": 1, "light": 1, "total": 1})
        self.assertEqual(got["road_text"], "1 lane in all, heavy or light (no reading in 6 hours)")

    def test_heavy_and_light_lanes_read_as_two_numbers(self):
        got = fuel.parse_gate("FILE · five-hour window at 9%, week at 30%, reading 5 minutes old · road: 2 heavy lanes, 4 light (on pace)")
        self.assertEqual(got["road"], {"heavy": 2, "light": 4})

    def test_a_hold_has_no_road_and_keeps_its_reason_and_resume_time(self):
        got = fuel.parse_gate("HOLD · the week is at 90%, inside the 15% kept for the designer · resumes 2026-12-22T08:02:00.000Z")
        self.assertEqual((got["verdict"], got["road"]), ("hold", None))
        self.assertEqual(got["reason"], "the week is at 90%, inside the 15% kept for the designer")
        self.assertEqual(got["resumes"], "2026-12-22T08:02:00.000Z")

    def test_anything_else_has_no_verdict(self):
        self.assertIsNone(fuel.parse_gate("node: command not found")["verdict"])

    def test_a_hold_with_no_resume_time_has_none(self):
        got = fuel.parse_gate("HOLD · no fuel reading at /x/fuel.json: the meter hasn't run yet · resumes after the meter reads again")
        self.assertIsNone(got["resumes"])


if __name__ == "__main__":
    unittest.main()
