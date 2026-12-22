"""claude_code runs Claude Code in the crew's tmux session where there is one, and straight from the bot where not.

The tmux tests run their own tmux server: TMUX_TMPDIR points at a scratch folder, so the
server's socket lives there and a real session of the same name on the machine is never seen
or touched. The Claude Code binary is a stand-in script that prints what it was given.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from support import REPO
from plugin import claude_run

TMUX = shutil.which("tmux", path=os.pathsep.join([os.environ.get("PATH", ""), "/opt/homebrew/bin", "/usr/local/bin"]))

FAKE_CLAUDE = """#!/bin/sh
if [ "$1" = auth ]; then
  # With the token, the login a run would get from it; without, the keychain's, from auth.json.
  if [ -n "$CLAUDE_CODE_OAUTH_TOKEN" ]; then echo '{"loggedIn": true, "authMethod": "oauth_token"}'; exit 0; fi
  cat "$(dirname "$0")/auth.json"; exit 0
fi
prompt=$(cat)
for a in "$@"; do echo "arg: $a"; done
echo "token: ${CLAUDE_CODE_OAUTH_TOKEN:-unset}"
echo "cwd: $(pwd -P)"
echo "prompt: $prompt"
case "$prompt" in *slow*) sleep 3 ;; esac
case "$prompt" in *fail*) exit 3 ;; esac
"""


class ClaudeCode(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(dir=os.environ.get("TMPDIR"))
        root = Path(self.dir.name)
        self.sockets = root / "s"
        self.sockets.mkdir()
        self.work = root / "work"
        self.work.mkdir()
        fake = root / "claude"
        fake.write_text(FAKE_CLAUDE, encoding="utf-8")
        fake.chmod(0o755)
        self.auth = root / "auth.json"
        self.auth.write_text('{"loggedIn": true, "authMethod": "claude.ai", "subscriptionType": "team"}', encoding="utf-8")
        self.runs = root / "runs"
        env = {
            "TMUX_TMPDIR": str(self.sockets),
            "CAPTAIN_PHIL_RUNS": str(root / "runs"),
            "CAPTAIN_PHIL_CLAUDE": str(fake),
            "CLAUDE_CODE_OAUTH_TOKEN": "set",
        }
        patcher = mock.patch.dict(os.environ, env)
        patcher.start()
        self.addCleanup(patcher.stop)
        for key in ("TMUX", claude_run.SESSION_ENV):
            os.environ.pop(key, None)

    def tearDown(self):
        if TMUX:
            subprocess.run([TMUX, "kill-server"], capture_output=True)
        self.dir.cleanup()

    def session(self, name):
        # The server starts with the token in its environment, as a session opened after a login would.
        subprocess.run([TMUX, "new-session", "-d", "-s", name, "sleep 600"], check=True)

    def windows(self, name):
        found = subprocess.run([TMUX, "list-windows", "-t", f"={name}", "-F", "#{window_name}"], capture_output=True, text=True)
        return found.stdout.split()

    def call(self, **args) -> dict:
        return json.loads(claude_run.claude_code(args))

    def start(self, prompt="Read one Figma file.", **args) -> dict:
        args.setdefault("cwd", str(self.work))
        args.setdefault("wait_seconds", 30)
        return self.call(action="start", prompt=prompt, **args)

    @unittest.skipUnless(TMUX, "tmux isn't installed")
    def test_no_session_runs_straight_from_the_bot_and_says_the_connectors_are_missing(self):
        out = self.start()
        self.assertEqual(out["status"], "done")
        self.assertEqual(out["via"], "direct")
        self.assertIn("No crew tmux session on this host", out["note"])
        self.assertIn("without the claude.ai connectors", out["note"])
        self.assertEqual(out["note"].count("\n"), 0)
        self.assertIn("token: set", out["output"])

    @unittest.skipUnless(TMUX, "tmux isn't installed")
    def test_a_crew_session_runs_it_in_a_new_window_without_the_token(self):
        self.session("crew")
        out = self.start(args=["--model", "sonnet", "--allowedTools", "mcp__claude_ai_Figma__whoami"])
        self.assertEqual(out["status"], "done", out)
        self.assertTrue(out["via"].startswith("tmux session crew, window claude-"), out["via"])
        self.assertNotIn("note", out)
        self.assertEqual(out["exit_code"], 0)
        self.assertIn("token: unset", out["output"])
        self.assertIn(f"cwd: {self.work.resolve()}", out["output"])
        self.assertIn("prompt: Read one Figma file.", out["output"])
        self.assertIn("arg: -p\narg: --model\narg: sonnet\narg: --allowedTools\narg: mcp__claude_ai_Figma__whoami", out["output"])
        # The window closes itself when the run ends; the session's own window stays.
        time.sleep(0.5)
        self.assertEqual(len(self.windows("crew")), 1)

    @unittest.skipUnless(TMUX, "tmux isn't installed")
    def test_only_a_session_of_exactly_that_name_counts(self):
        self.session("crewman")
        out = self.start()
        self.assertEqual(out["via"], "direct")
        self.assertIn("No crew tmux session on this host", out["note"])
        self.assertIn("token: set", out["output"])

    @unittest.skipUnless(TMUX, "tmux isn't installed")
    def test_the_session_name_comes_from_the_environment(self):
        os.environ[claude_run.SESSION_ENV] = "goji"
        self.session("crew")
        out = self.start()
        self.assertEqual(out["via"], "direct")
        self.assertIn("No goji tmux session", out["note"])
        self.session("goji")
        out = self.start()
        self.assertTrue(out["via"].startswith("tmux session goji, window "), out["via"])
        self.assertIn("token: unset", out["output"])

    @unittest.skipUnless(TMUX, "tmux isn't installed")
    def test_a_word_with_spaces_and_quotes_reaches_claude_as_one_word(self):
        self.session("crew")
        word = "it's \"one\" word; $(touch nope)"
        out = self.start(args=["--append-system-prompt", word])
        self.assertIn(f"arg: {word}\n", out["output"])
        self.assertFalse((self.work / "nope").exists())

    @unittest.skipUnless(TMUX, "tmux isn't installed")
    def test_a_long_run_comes_back_running_and_wait_reads_it_when_it_ends(self):
        self.session("crew")
        out = self.start(prompt="a slow one, then fail", wait_seconds=0)
        self.assertEqual(out["status"], "running")
        self.assertNotIn("output", out)
        done = self.call(action="wait", run=out["run"], wait_seconds=30)
        self.assertEqual(done["status"], "done")
        self.assertEqual(done["exit_code"], 3)
        self.assertEqual(done["via"], out["via"])
        self.assertIn("prompt: a slow one, then fail", done["output"])

    # The crew session check lock-check runs.

    @unittest.skipUnless(TMUX, "tmux isn't installed")
    def test_crew_login_passes_a_session_logged_in_to_claude_ai_without_the_token(self):
        self.session("crew")
        ok, detail = claude_run.crew_login(wait_seconds=20)
        self.assertTrue(ok, detail)
        self.assertEqual(detail, "the crew tmux session's Claude Code is logged in to claude.ai (team)")
        # It cleans up after itself: no folder left behind, and the window closed.
        self.assertEqual(list(self.runs.iterdir()) if self.runs.exists() else [], [])
        time.sleep(0.5)
        self.assertEqual(len(self.windows("crew")), 1)

    @unittest.skipUnless(TMUX, "tmux isn't installed")
    def test_crew_login_with_no_session_names_the_fix(self):
        self.session("crewman")
        ok, detail = claude_run.crew_login(wait_seconds=5)
        self.assertFalse(ok)
        self.assertIn("no crew tmux session", detail)
        self.assertIn("`tmux new -s crew`", detail)
        self.assertIn("not over ssh", detail)

    @unittest.skipUnless(TMUX, "tmux isn't installed")
    def test_crew_login_logged_out_names_the_fix(self):
        self.auth.write_text('{"loggedIn": false}', encoding="utf-8")
        self.session("crew")
        ok, detail = claude_run.crew_login(wait_seconds=20)
        self.assertFalse(ok)
        self.assertIn("isn't logged in", detail)
        self.assertIn("`/login`", detail)

    @unittest.skipUnless(TMUX, "tmux isn't installed")
    def test_crew_login_wants_the_claude_ai_login_the_connectors_need(self):
        self.auth.write_text('{"loggedIn": true, "authMethod": "api_key"}', encoding="utf-8")
        self.session("crew")
        ok, detail = claude_run.crew_login(wait_seconds=20)
        self.assertFalse(ok)
        self.assertIn("'api_key', which carries no claude.ai connectors", detail)

    @unittest.skipUnless(TMUX, "tmux isn't installed")
    def test_crew_login_reads_the_session_name_from_the_environment(self):
        os.environ[claude_run.SESSION_ENV] = "deck"
        self.session("crew")
        ok, detail = claude_run.crew_login(wait_seconds=5)
        self.assertFalse(ok)
        self.assertIn("no deck tmux session", detail)

    def test_crew_login_without_tmux_names_the_fix(self):
        with mock.patch.object(claude_run, "find_bin", return_value=None):
            ok, detail = claude_run.crew_login(wait_seconds=1)
        self.assertFalse(ok)
        self.assertIn("tmux isn't installed", detail)

    def test_bad_calls_come_back_as_errors(self):
        self.assertIn("prompt", self.call(action="start")["error"])
        self.assertIn("list of strings", self.call(prompt="x", args="--model sonnet")["error"])
        self.assertIn("not a folder", self.call(prompt="x", cwd=str(self.work / "gone"))["error"])
        self.assertIn("the `run` id", self.call(action="wait", run="../../etc")["error"])
        self.assertIn("No run", self.call(action="wait", run="20261216-120000-abcdef")["error"])
        self.assertIn("start or wait", self.call(action="stop")["error"])
        with mock.patch.dict(os.environ, {"CAPTAIN_PHIL_CLAUDE": ""}), mock.patch.object(claude_run, "find_bin", return_value=None):
            self.assertIn("isn't installed", self.call(prompt="x")["error"])


class Registration(unittest.TestCase):
    def test_the_plugin_registers_claude_code_with_its_schema(self):
        import plugin

        ctx = mock.Mock()
        plugin.register(ctx)
        calls = {c.kwargs["name"]: c.kwargs for c in ctx.register_tool.call_args_list}
        kwargs = calls["claude_code"]
        self.assertEqual(kwargs["toolset"], "captain-phil")
        self.assertEqual(kwargs["schema"]["name"], "claude_code")
        self.assertEqual(kwargs["schema"]["parameters"]["type"], "object")
        self.assertIs(kwargs["handler"], claude_run.handle)

    def test_the_manifest_declares_the_tool(self):
        manifest = (REPO / "packages" / "hermes" / "plugin" / "plugin.yaml").read_text(encoding="utf-8")
        self.assertRegex(manifest, r"provides_tools:\s*\n(\s*- \w+\n)*\s*- claude_code\n")
