"""The pre_tool_call hook hands commit and pull request text to tool-guard.mjs, and nothing else."""

from __future__ import annotations

import shutil
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from support import REPO  # noqa: F401  (puts the plugin on the path)
from plugin import hook


@unittest.skipUnless(hook.node_binary(), "needs Node on PATH")
class Hook(unittest.TestCase):
    def test_the_guard_script_is_found(self):
        self.assertTrue(hook.guard_script().is_file(), hook.guard_candidates())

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

    def test_every_tool_that_runs_a_command_is_read(self):
        code = 'import subprocess\nsubprocess.run(["git", "commit", "-m", "Ahoy"])'
        calls = [
            ("browser_exec", {"code": code}),
            ("process_manage", {"action": "submit", "session_id": "p1", "data": 'git commit -m "Ahoy, fixed it"'}),
            ("process_manage", {"action": "write", "session_id": "p1", "data": 'gh pr create --title Fix --body "Avast ye"\n'}),
            ("terminal", {"command": "bash -c 'git commit -m \"Ahoy\"'"}),
            ("terminal", {"command": "git commit -m 'Ahoy, fixed'"}),
            ("execute_code", {"code": "import subprocess\nsubprocess.run(['git', 'commit', '-m', 'Ahoy'])"}),
        ]
        for tool, args in calls:
            with self.subTest(tool=tool, args=args):
                self.assertEqual(hook.pre_tool_call(tool, args, "t1")["action"], "block")

    def test_a_tool_on_neither_list_fails_closed(self):
        calls = [
            ("some_new_tool", {"input": 'git commit -m "Ahoy"'}),
            ("tool_call", {"calls": [{"name": "terminal", "arguments": {"command": 'gh pr create --title "Avast"'}}]}),
        ]
        for tool, args in calls:
            with self.subTest(tool=tool):
                self.assertEqual(hook.pre_tool_call(tool, args, "t1")["action"], "block")
        self.assertIsNone(hook.pre_tool_call("some_new_tool", {"input": 'git commit -m "Plain"'}, "t1"))

    def test_content_tools_pass_whatever_they_hold(self):
        text = 'git commit -m "Ahoy, matey" && gh pr create --title "Avast"'
        for tool in ("skill_manage", "memory", "web_extract", "kanban_comment", "vision_analyze"):
            with self.subTest(tool=tool):
                self.assertIsNone(hook.pre_tool_call(tool, {"content": text, "nested": {"body": text}}, "t1"))

    def test_a_message_that_reaches_the_commit_another_way_is_read(self):
        for command in (
            "git commit -m \"Matey's fix\"",
            "echo Ahoy | git commit -F -",
            "printf 'Fix\\n\\nAhoy\\n' | git commit -F -",
            'MSG=Ahoy; git commit -m "$MSG"',
        ):
            with self.subTest(command=command):
                self.assertEqual(hook.pre_tool_call("terminal", {"command": command}, "t1")["action"], "block")

    def test_a_command_that_names_a_commit_is_read_whole_even_one_that_only_reads(self):
        for command in (
            "git log --grep commit --grep ahoy",
            "sed -i '' 's/Ahoy/Hello/' notes/git-commit.md",
            'python3 lint.py --cmd "git commit" --word ahoy',
            "trap 'git commit -m Ahoy' EXIT",
            "bash <<< 'git commit -m Ahoy'",
            "find . -name git -o -name log -exec git commit -m Ahoy \\;",
            "echo Ahoy | timeout 5 xargs git commit -m",
            "echo Ahoy > new.txt && git commit -F new.txt",
        ):
            with self.subTest(command=command):
                out = hook.pre_tool_call("terminal", {"command": command}, "t1")
                self.assertEqual(out["action"], "block")
                self.assertIn("search for the word alone", out["message"])

    def test_a_search_for_the_word_alone_passes(self):
        self.assertIsNone(hook.pre_tool_call("terminal", {"command": "git log --grep ahoy"}, "t1"))
        # The command above never reaches Node: the prefilter wants git and commit.
        # This one names both, far apart, so the guard itself has to let it through.
        command = (
            "git log --grep ahoy --format='%h %an %s' --since=2026-01-01 --until=2026-12-31"
            " --no-merges -n 20; echo 'pick a commit from the list'"
        )
        with mock.patch.object(hook, "ask_guard", wraps=hook.ask_guard) as guard:
            self.assertIsNone(hook.pre_tool_call("terminal", {"command": command}, "t1"))
        guard.assert_called_once()

    def test_no_node_fails_closed(self):
        with mock.patch.object(hook, "node_binary", return_value=None):
            out = hook.pre_tool_call("terminal", {"command": 'git commit -m "plain"'}, "t1")
        self.assertEqual(out["action"], "block")

    def test_a_guard_crash_fails_closed(self):
        with mock.patch.object(hook, "ask_guard", side_effect=RuntimeError("boom")):
            out = hook.pre_tool_call("terminal", {"command": 'git commit -m "plain"'}, "t1")
        self.assertEqual(out["action"], "block")
        self.assertIn("boom", out["message"])


class BareClaude(unittest.TestCase):
    """A hand bot runs Claude Code through the claude_code tool, never `claude -p` from its own shell."""

    def blocked(self, tool, args):
        with mock.patch.object(hook.subprocess, "run") as run:
            out = hook.pre_tool_call(tool, args, "t1")
            run.assert_not_called()
        return out

    def test_a_headless_run_from_the_shell_is_blocked_and_points_at_the_tool(self):
        for command in (
            'claude -p "Read the Figma file"',
            "claude --print 'hi'",
            "~/.local/bin/claude -p hi",
            "/Users/bot/.local/bin/claude --model sonnet --allowedTools mcp__x -p 'hi'",
            "cd ~/repos/app && claude -p 'build it'",
            "env -u CLAUDE_CODE_OAUTH_TOKEN claude -p hi",
            "CLAUDE_CODE_OAUTH_TOKEN=x timeout 300 claude -p hi",
            "cat brief.md | claude -p --output-format stream-json --verbose",
            "out=$(claude -p hi)",
            "echo start\nclaude -p hi",
            "nohup claude -p hi > run.log 2>&1 &",
        ):
            with self.subTest(command=command):
                out = self.blocked("terminal", {"command": command})
                self.assertEqual(out["action"], "block")
                self.assertIn("claude_code tool", out["message"])
                self.assertIn("crew tmux session missing: the captain reopens it", out["message"])

    def assert_blocked(self, commands):
        for command in commands:
            with self.subTest(command=command):
                out = self.blocked("terminal", {"command": command})
                self.assertIsNotNone(out, command)
                self.assertEqual(out["action"], "block")
                self.assertIn("claude_code tool", out["message"])

    def test_a_shell_started_with_c_and_a_quoted_run_is_blocked(self):
        self.assert_blocked((
            'bash -c "claude -p hi"',
            "zsh -lc 'claude -p hi'",
            "sh -c 'claude -p hi'",
            "/bin/bash -l -c 'claude --print hi'",
        ))

    def test_a_run_behind_a_shell_keyword_is_blocked(self):
        self.assert_blocked((
            "if true; then claude -p hi; fi",
            "for f in a b; do claude -p hi; done",
            "if false; then :; else claude -p hi; fi",
            "{ claude -p hi; }",
        ))

    def test_a_run_behind_sudo_xargs_or_caffeinate_is_blocked(self):
        self.assert_blocked((
            "sudo claude -p hi",
            "sudo -u bot claude -p hi",
            "cat brief | xargs -0 claude -p",
            "ls | xargs -n 1 claude -p",
            "caffeinate -i claude -p hi",
            "caffeinate -t 3600 claude -p hi",
        ))

    def test_the_npx_package_is_blocked(self):
        self.assert_blocked((
            "npx @anthropic-ai/claude-code -p hi",
            "npx -y @anthropic-ai/claude-code@latest --print hi",
        ))

    def test_print_with_a_value_is_blocked(self):
        self.assert_blocked(("claude --print=true", "claude --print=1 'hi'"))

    def test_a_p_after_double_dash_belongs_to_the_inner_command(self):
        self.assertIsNone(hook.pre_tool_call("terminal", {"command": "claude mcp add figma -- npx -y figma-mcp -p 3845"}, "t1"))

    def test_a_heredoc_body_is_text_not_a_command(self):
        for command in (
            "cat > notes.md <<EOF\nclaude -p hi\nEOF",
            "cat > notes.md <<'EOF'\nclaude -p hi\nEOF\necho done",
            "cat <<-END > notes.md\n\tclaude -p hi\n\tEND",
        ):
            with self.subTest(command=command):
                self.assertIsNone(hook.pre_tool_call("terminal", {"command": command}, "t1"))

    def test_a_run_after_a_heredoc_ends_is_still_blocked(self):
        self.assert_blocked((
            "cat > notes.md <<EOF\nhello\nEOF\nclaude -p hi",
            "cat <<< word\nclaude -p hi\nword",
        ))

    def test_typing_it_into_a_running_shell_is_blocked_too(self):
        out = self.blocked("process_manage", {"action": "submit", "session_id": "p1", "data": "claude -p hi"})
        self.assertEqual(out["action"], "block")

    def test_other_claude_commands_and_text_that_only_names_it_pass(self):
        for command in (
            "claude auth status",
            "claude --version",
            "claude mcp list",
            "grep -rn 'claude -p' skills/",
            'rg "claude --print" docs',
            "which claude",
            "ls -p ~/.claude",
            "claude auth status && ls -p",
            "claudette -p hi",
        ):
            with self.subTest(command=command):
                self.assertIsNone(hook.pre_tool_call("terminal", {"command": command}, "t1"))

    def test_tools_that_run_no_shell_pass(self):
        for tool, args in (
            ("write_file", {"path": "brief.md", "content": "claude -p hi"}),
            ("claude_code", {"action": "start", "prompt": "claude -p hi"}),
            ("kanban_comment", {"body": "the builder ran claude -p from its terminal"}),
        ):
            with self.subTest(tool=tool):
                self.assertIsNone(hook.pre_tool_call(tool, args, "t1"))

    def assert_passes(self, commands):
        for command in commands:
            with self.subTest(command=command):
                self.assertFalse(hook.bare_claude("terminal", {"command": command}))

    def test_a_run_behind_xargs_with_a_replace_string_or_other_valued_flag_is_blocked(self):
        self.assert_blocked((
            "ls | xargs -I {} claude -p {}",
            "ls | xargs -I{} claude -p {}",
            "find . -print0 | xargs -0 -I {} claude -p {}",
            "ls | xargs -t -r -I % claude --print %",
            "ls | xargs -J % claude -p %",
            "ls | xargs -n 1 -P 4 claude -p",
            "ls | xargs -L 1 claude -p",
            "ls | xargs -d '\\n' -I {} claude -p {}",
            "ls | xargs -d ' ' -I {} claude -p {}",
            "ls | xargs -E END claude -p",
            "xargs -a list.txt -I {} claude -p {}",
            "ls | xargs --replace={} claude -p {}",
            "ls | xargs --null --max-procs 4 --max-args 1 claude -p",
            "xargs --arg-file list.txt --process-slot-var SLOT claude -p",
            "ls | xargs -I {} bash -c 'claude -p {}'",
        ))

    def test_a_heredoc_word_in_quotes_a_comment_or_arithmetic_opens_no_heredoc(self):
        self.assert_blocked((
            'echo "<<EOF"\nclaude -p hi',
            "echo '<<EOF'\nclaude -p hi",
            'echo "a\n<<EOF\n"\nclaude -p hi',
            "ls # see <<EOF\nclaude -p hi",
            "echo $((1<<n))\nclaude -p hi",
            "(( x = 1<<3 ))\nclaude -p hi",
        ))

    def test_a_heredoc_delimiter_quoted_any_way_opens_a_heredoc(self):
        self.assert_passes((
            "cat > n.md <<\\EOF\nclaude -p hi\nEOF",
            'cat > n.md <<E"O"F\nclaude -p hi\nEOF',
            "cat > n.md << 'END-OF-NOTE'\nclaude -p hi\nEND-OF-NOTE",
            'echo \\" <<EOF\nclaude -p hi\nEOF',
        ))

    def test_a_run_after_a_quoted_delimiter_closes_or_on_the_opener_line_is_blocked(self):
        self.assert_blocked((
            "cat <<\\EOF\nbody\nEOF\nclaude -p hi",
            'cat <<"EOF"\nbody\nEOF\nclaude -p hi',
            'cat <<E"O"F\nbody\nEOF\nclaude -p hi',
            "cat << 'END-OF-NOTE'\nbody\nEND-OF-NOTE\nclaude -p hi",
            "cat <<EOF | claude -p\nbody\nEOF",
        ))

    def test_a_dash_heredoc_closes_on_a_tab_indented_line_and_a_plain_one_does_not(self):
        self.assert_blocked(("cat <<-END\n\tbody\n\tEND\nclaude -p hi",))
        self.assert_passes(("cat <<END\n\tEND\nclaude -p hi\nEND",))

    def test_every_heredoc_on_a_line_is_followed_in_order(self):
        self.assert_passes((
            "cat <<A <<B\nB\nclaude -p hi\nA\nx\nB",
            "cat <<A <<B\na\nA\nclaude -p hi\nB",
        ))
        self.assert_blocked(("cat <<A <<B\na\nA\nb\nB\nclaude -p hi",))

    def test_a_quoted_run_with_print_last_is_blocked(self):
        self.assert_blocked((
            "bash -c 'claude -p'",
            'sh -c "claude --print"',
            "zsh -lc 'cat brief | claude -p'",
        ))

    def test_a_shell_c_opener_counts_only_as_a_whole_word(self):
        self.assert_passes((
            "./deploy.sh -c 'claude -p hi'",
            "run-sh -c 'claude -p hi'",
        ))
        self.assert_blocked((
            "sudo bash -c 'claude -p hi'",
            "nohup bash -lc 'claude -p hi' &",
            "echo go && /bin/bash -c 'claude -p hi'",
            "x=$(bash -c 'claude -p hi')",
            "bash -c \"bash -c 'claude -p hi'\"",
            "env -i HOME=/x zsh -lc 'claude -p hi'",
            "bash -lc 'exec claude -p hi'",
            "sh -c 'timeout 60 claude -p hi'",
        ))

    def test_a_shell_c_run_wrapped_in_another_command_is_still_caught_even_as_text(self):
        # The opener isn't tied to a command position, so a run handed to a wrapper the prefix list
        # doesn't name still blocks. The cost, fail closed: text that names such a run blocks too.
        self.assert_blocked((
            "tmux new-window \"bash -lc 'claude -p hi'\"",
            "ssh host bash -c 'claude -p hi'",
            "watch -n 60 bash -c 'claude -p hi'",
            "echo \"never bash -c 'claude -p hi'\"",
            "git commit -m \"hook: catch bash -c 'claude -p' too\"",
        ))

    def test_a_long_run_of_xargs_flags_is_read_quickly(self):
        for flag in ("-a ", "-n 1 ", "-I '{}' ", "-d 'a -b' ", "-a xargs "):
            with self.subTest(flag=flag):
                start = time.perf_counter()
                self.assert_passes(("xargs " + flag * 40 + "echo",))
                self.assertLess(time.perf_counter() - start, 0.5)

    def test_a_valued_xargs_flag_still_reaches_the_run_in_every_shape(self):
        self.assert_blocked((
            "xargs -n claude -p",
            "xargs -a -n claude -p",
            "xargs -n 1 -a -P 4 claude -p",
            "xargs -a env claude -p",
            "xargs -d - claude -p",
            "xargs -I '{}' claude -p {}",
            "xargs -I 'a b' claude -p",
            "xargs -I -x claude -p",
        ))

    def test_a_shift_or_a_continued_line_opens_no_heredoc_that_swallows_a_run(self):
        self.assert_blocked((
            "cat <<EOF\\\n | cat\nbody\nEOF\nclaude -p hi",
            "cat <<EOF\\\n\nbody\nEOF\nclaude -p hi",
            "cat <<EO\\\nF\nbody\nEOF\nclaude -p hi",
            "cat <<\\\nEOF\nbody\nEOF\nclaude -p hi",
            "a[1<<2]=5\nclaude -p hi",
            "a[1 << 2]+=5\nclaude -p hi",
            "echo $[1<<2]\nclaude -p hi",
        ))

    def test_a_bracket_that_is_no_shift_still_opens_its_heredoc(self):
        self.assert_passes((
            "[ -f x ] || cat <<EOF\nclaude -p hi\nEOF",
            "[[ -f x ]] && cat <<EOF\nclaude -p hi\nEOF",
            "a[0]=$(cat <<EOF\nclaude -p hi\nEOF\n)",
        ))

    def test_a_run_behind_timeout_with_its_own_flags_is_blocked(self):
        self.assert_blocked((
            "timeout -s KILL 60 claude -p hi",
            "timeout -k 5 60 claude -p hi",
            "timeout --signal KILL --kill-after 5s 1m claude -p hi",
            "timeout --signal=KILL 60 claude -p hi",
            "timeout --foreground -vs TERM 60 claude -p hi",
            "bash -c 'timeout -s KILL 60 claude -p hi'",
        ))

    def test_a_long_run_of_timeout_flags_is_read_quickly(self):
        start = time.perf_counter()
        self.assert_passes(("timeout " + "-s " * 40 + "echo",))
        self.assertLess(time.perf_counter() - start, 0.5)


class GuardScript(unittest.TestCase):
    """The built package carries the guard inside plugin/; the source tree keeps it in packages/shared/."""

    def test_the_source_tree_finds_the_shared_script(self):
        self.assertEqual(hook.guard_script(), REPO / "packages" / "shared" / "tool-guard.mjs")

    def test_a_built_plugin_finds_the_copy_beside_it(self):
        with tempfile.TemporaryDirectory() as tmp:
            plugin_dir = Path(tmp) / "hermes" / "plugin"
            plugin_dir.mkdir(parents=True)
            (plugin_dir / "tool-guard.mjs").write_text("// copy\n", encoding="utf-8")
            self.assertEqual(hook.guard_script(plugin_dir), plugin_dir / "tool-guard.mjs")

    def test_the_copy_beside_the_plugin_wins_over_the_shared_folder(self):
        # A release in a shared folder (INSTALL's /Users/Shared/captain-phil) puts the fallback
        # in a folder anyone can write to, so the copy inside the release has to come first.
        with tempfile.TemporaryDirectory() as tmp:
            plugin_dir = Path(tmp) / "hermes" / "plugin"
            shared = Path(tmp) / "shared"
            plugin_dir.mkdir(parents=True)
            shared.mkdir()
            (plugin_dir / "tool-guard.mjs").write_text("// beside\n", encoding="utf-8")
            (shared / "tool-guard.mjs").write_text("// shared\n", encoding="utf-8")
            self.assertEqual(hook.guard_script(plugin_dir), plugin_dir / "tool-guard.mjs")

    def test_no_script_anywhere_blocks_with_the_paths_it_tried(self):
        with tempfile.TemporaryDirectory() as tmp:
            plugin_dir = Path(tmp) / "a" / "b" / "plugin"
            plugin_dir.mkdir(parents=True)
            with mock.patch.object(hook, "PLUGIN_DIR", plugin_dir):
                out = hook.pre_tool_call("terminal", {"command": 'git commit -m "plain"'}, "t1")
        self.assertEqual(out["action"], "block")
        self.assertIn(str(plugin_dir / "tool-guard.mjs"), out["message"])


if __name__ == "__main__":
    unittest.main()
