"""The pre_tool_call hook hands commit and pull request text to tool-guard.mjs, and nothing else."""

from __future__ import annotations

import shutil
import unittest
from unittest import mock

from support import REPO  # noqa: F401  (puts the plugin on the path)
from plugin import hook


@unittest.skipUnless(hook.node_binary(), "needs Node on PATH")
class Hook(unittest.TestCase):
    def test_the_guard_script_is_found(self):
        self.assertTrue(hook.GUARD.is_file(), hook.GUARD)

    def test_pirate_commit_is_blocked(self):
        out = hook.pre_tool_call("terminal", {"command": 'git commit -m "Ahoy, fixed"'}, "t1")
        self.assertEqual(out["action"], "block")
        self.assertIn("ahoy", out["message"])

    def test_pirate_pr_is_blocked(self):
        out = hook.pre_tool_call("terminal", {"command": 'gh pr create --title "Avast" --body "x"'}, "t1")
        self.assertEqual(out["action"], "block")

    def test_plain_commit_passes(self):
        self.assertIsNone(hook.pre_tool_call("terminal", {"command": 'git commit -m "Fix the boundary"'}, "t1"))

    def test_config_and_memory_writes_pass(self):
        for command in ("hermes config set skills.write_approval false", "echo arr >> ~/.hermes/memories/MEMORY.md"):
            with self.subTest(command=command):
                self.assertIsNone(hook.pre_tool_call("terminal", {"command": command}, "t1"))

    def test_other_tools_never_start_node(self):
        with mock.patch.object(hook.subprocess, "run") as run:
            self.assertIsNone(hook.pre_tool_call("write_file", {"path": "a.md", "content": "Ahoy matey"}, "t1"))
            run.assert_not_called()

    def test_tools_that_run_no_command_pass_whatever_they_say_about_commits(self):
        calls = [
            ("write_file", {"path": "CONTRIBUTING.md", "content": "Run the tests, then git commit the change.\nAye, that is the whole flow."}),
            ("patch", {"path": "lexicon.md", "old_string": "Commands stay plain: git commit text never says ahoy.",
                       "new_string": "Commands stay plain: git commit text never says ahoy or matey."}),
            ("search_files", {"pattern": "ahoy", "path": "git-commit-notes"}),
            ("web_search", {"query": "git commit message style ahoy pirate"}),
            ("read_file", {"path": "git/commit/ahoy.md"}),
        ]
        for tool, args in calls:
            with self.subTest(tool=tool):
                self.assertIsNone(hook.pre_tool_call(tool, args, "t1"))

    def test_code_that_shells_out_to_a_commit_is_still_read(self):
        code = 'import subprocess\nsubprocess.run(["git", "commit", "-m", "Ahoy"])'
        self.assertEqual(hook.pre_tool_call("execute_code", {"code": code}, "t1")["action"], "block")

    def test_no_node_fails_closed(self):
        with mock.patch.object(hook, "node_binary", return_value=None):
            out = hook.pre_tool_call("terminal", {"command": 'git commit -m "plain"'}, "t1")
        self.assertEqual(out["action"], "block")

    def test_a_guard_crash_fails_closed(self):
        with mock.patch.object(hook, "ask_guard", side_effect=RuntimeError("boom")):
            out = hook.pre_tool_call("terminal", {"command": 'git commit -m "plain"'}, "t1")
        self.assertEqual(out["action"], "block")
        self.assertIn("boom", out["message"])


if __name__ == "__main__":
    unittest.main()
