"""setup-bot's config output, read against the plan's table ("The config setup-bot writes")."""

from __future__ import annotations

import fnmatch
import io
import plistlib
import subprocess
import tempfile
import unittest
from argparse import Namespace
from contextlib import redirect_stdout
from pathlib import Path

from support import REPO, lock_check, setup_bot, write_skill  # first: it puts hermes_yaml on the path

from hermes_yaml import safe_load  # noqa: E402


class RealDriver(unittest.TestCase):
    """The reviewer's real driver in this repo."""

    def setUp(self):
        self.cfg = setup_bot.expected_config(REPO, "reviewer")
        self.flat = setup_bot.flatten(self.cfg)

    def test_lanes_are_all_hands_its_hand_and_the_borrowed_hand(self):
        self.assertEqual(
            self.cfg["skills"]["external_dirs"],
            [str(REPO / "skills" / h) for h in ("all-hands", "reviewer", "designer")],
        )

    def test_every_unborrowed_skill_in_the_borrowed_folder_is_disabled(self):
        designer = setup_bot.skills_in(REPO / "skills" / "designer")
        borrows = setup_bot.read_driver(REPO, "reviewer")["borrows"]
        self.assertEqual(self.cfg["skills"]["disabled"], sorted(set(designer) - set(borrows)))
        self.assertIn("motion", self.cfg["skills"]["disabled"])
        for name in borrows:
            self.assertNotIn(name, self.cfg["skills"]["disabled"])

    def test_borrows_are_design_process_and_its_pieces(self):
        self.assertEqual(
            setup_bot.read_driver(REPO, "reviewer")["borrows"],
            ["design-process", "design-start", "design-data", "design-delight", "design-systems", "design-copy", "design-practice"],
        )

    def test_auto_load_is_the_index_and_the_driver(self):
        self.assertEqual(self.cfg["skills"]["auto_load"], ["captain-phil-mode", "reviewer-mode"])

    def test_the_plans_table(self):
        want = {
            "skills.write_approval": True,
            "skills.guard_agent_created": True,
            "skills.project_discovery": False,
            "skills.creation_nudge_interval": 0,
            "memory.write_approval": True,
            "memory.nudge_interval": 0,
            "auxiliary.background_review.enabled": False,
            "curator.enabled": False,
            "agent.disabled_toolsets": ["cronjob", "a2a"],
            "kanban.dispatch_in_gateway": True,
            "kanban.review_dispatch": True,
            "plugins.enabled": ["captain-phil"],
            "compression.threshold_tokens": 400000,
            "command_allowlist": ["git force push (rewrites remote history)"],
            "approvals.deny": setup_bot.FORCE_PUSH_DENY,
        }
        for key, value in want.items():
            with self.subTest(key=key):
                self.assertEqual(self.flat[key], value)

    def test_code_execution_stays_on(self):
        self.assertNotIn("code_execution", self.flat["agent.disabled_toolsets"])

    def test_the_review_lane_skill_loads_for_the_reviewer_only(self):
        # Hermes force-loads `sdlc-review` on every review-lane run, and a worker whose card
        # skills all fail to load refuses to start, so the reviewer's lane must carry it.
        self.assertTrue((REPO / "skills" / "reviewer" / "sdlc-review" / "SKILL.md").is_file())
        self.assertIn(str(REPO / "skills" / "reviewer"), self.cfg["skills"]["external_dirs"])
        self.assertNotIn("sdlc-review", self.cfg["skills"]["disabled"])
        for hand in ("builder", "designer", "scribe", "first-mate", "navigator"):
            with self.subTest(hand=hand):
                cfg = setup_bot.expected_config(REPO, hand)
                lane = cfg["skills"]["external_dirs"]
                if str(REPO / "skills" / "reviewer") in lane:
                    self.assertIn("sdlc-review", cfg["skills"]["disabled"])

    def test_strong_tier_maps_to_a_model(self):
        tiers = setup_bot.load_tiers()
        self.assertEqual(self.flat["model.default"], tiers["strong"])
        self.assertEqual(self.flat["model.provider"], tiers["provider"])

    def test_paper_tools_load_up_front_for_the_hands_that_draw(self):
        for hand in ("designer", "reviewer"):
            with self.subTest(hand=hand):
                flat = setup_bot.flatten(setup_bot.expected_config(REPO, hand))
                self.assertEqual(flat["tools.tool_search.enabled"], "off")
        for hand in ("builder", "scribe", "first-mate", "navigator"):
            with self.subTest(hand=hand):
                self.assertNotIn("tools", setup_bot.expected_config(REPO, hand))

    def test_every_bot_expects_the_one_host_dispatcher(self):
        # One gateway per host runs the dispatcher, so no bot owns one and none turns it off.
        self.assertIs(self.cfg["kanban"]["dispatch_in_gateway"], True)
        self.assertNotIn("owns_dispatcher", setup_bot.expected_config.__code__.co_varnames)

    def test_every_hand_drives_a_config(self):
        tiers = setup_bot.load_tiers()
        want = {"first-mate": "strong", "navigator": "strong", "designer": "fast", "builder": "fast", "reviewer": "strong", "scribe": "fast"}
        for hand, tier in want.items():
            with self.subTest(hand=hand):
                cfg = setup_bot.expected_config(REPO, hand)
                self.assertEqual(cfg["model"]["default"], tiers[tier])
                self.assertEqual(cfg["skills"]["auto_load"], ["captain-phil-mode", f"{hand}-mode"])

    def test_paper_is_never_disabled(self):
        # Every hand draws plans and flows in Paper, so paper sits in all-hands and no bot disables it.
        self.assertEqual(setup_bot.skill_hands(REPO)["paper"], "all-hands")
        for hand in ("first-mate", "navigator", "designer", "builder", "reviewer", "scribe"):
            with self.subTest(hand=hand):
                cfg = setup_bot.expected_config(REPO, hand)
                self.assertNotIn("paper", cfg["skills"]["disabled"])
                self.assertIn(str(REPO / "skills" / "all-hands"), cfg["skills"]["external_dirs"])


class DriverErrors(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        write_skill(self.root, "all-hands", "captain-phil-mode")
        write_skill(self.root, "designer", "design-process")

    def tearDown(self):
        self.tmp.cleanup()

    def test_no_driver_is_an_error(self):
        write_skill(self.root, "first-mate", "gate")
        with self.assertRaises(setup_bot.SetupError):
            setup_bot.expected_config(self.root, "first-mate")

    def test_a_borrow_the_release_lacks(self):
        write_skill(self.root, "reviewer", "reviewer-mode", {"borrows": "[design-nope]", "model": "strong"})
        with self.assertRaisesRegex(setup_bot.SetupError, "design-nope"):
            setup_bot.expected_config(self.root, "reviewer")

    def test_a_model_name_instead_of_a_tier(self):
        write_skill(self.root, "reviewer", "reviewer-mode", {"borrows": "[design-process]", "model": "claude-opus-5-5"})
        with self.assertRaisesRegex(setup_bot.SetupError, "strong or fast"):
            setup_bot.expected_config(self.root, "reviewer")

    def test_fast_tier(self):
        write_skill(self.root, "builder", "builder-mode", {"borrows": "[]", "model": "fast"})
        cfg = setup_bot.expected_config(self.root, "builder")
        self.assertEqual(cfg["model"]["default"], setup_bot.load_tiers()["fast"])
        self.assertEqual(cfg["skills"]["external_dirs"], [str(self.root / "skills" / h) for h in ("all-hands", "builder")])
        self.assertEqual(cfg["skills"]["disabled"], [])


class Writing(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name) / "hermes"
        self.home = self.root / "profiles" / "reviewer"
        self.home.mkdir(parents=True)
        self.managed = Path(self.tmp.name) / "policy"

    def tearDown(self):
        self.tmp.cleanup()

    def test_profile_config_merges_leaf_by_leaf(self):
        (self.home / "config.yaml").write_text(
            "plugins:\n  enabled:\n    - other\nskills:\n  external_dirs:\n    - /somewhere\nterminal:\n  cwd: /work\n",
            encoding="utf-8",
        )
        expected = setup_bot.expected_config(REPO, "reviewer")
        setup_bot.write_profile_config(self.home, expected)
        written = safe_load((self.home / "config.yaml").read_text(encoding="utf-8"))
        self.assertEqual(written["terminal"]["cwd"], "/work")
        for key, value in setup_bot.flatten(expected).items():
            with self.subTest(key=key):
                self.assertEqual(setup_bot.get_leaf(written, key), value)

    def test_managed_scope_holds_the_shared_lock_keys_only(self):
        expected = setup_bot.expected_config(REPO, "reviewer")
        text = setup_bot.managed_scope_text(expected, str(self.managed))
        pinned = setup_bot.flatten(safe_load(text))
        self.assertEqual(sorted(pinned), sorted(setup_bot.SHARED_KEYS))
        self.assertEqual(pinned["compression.threshold_tokens"], 400000)
        self.assertEqual(pinned["agent.disabled_toolsets"], ["cronjob", "a2a"])
        self.assertNotIn("skills.external_dirs", pinned)

    def test_launch_daemon_is_the_one_host_gateway(self):
        # Hermes refuses `hermes -p <hand> gateway run`: one gateway per host, run from the
        # default profile, serves every agent (docs: user-guide/multi-profile-gateways).
        plist = plistlib.loads(setup_bot.launch_daemon("cpbots", "/Users/Shared/captain-phil-policy"))
        self.assertEqual(plist["UserName"], "cpbots")
        self.assertEqual(plist["EnvironmentVariables"]["HERMES_MANAGED_DIR"], "/Users/Shared/captain-phil-policy")
        self.assertEqual(plist["ProgramArguments"], ["/Users/cpbots/.local/bin/hermes", "gateway", "run"])
        self.assertEqual(plist["Label"], "com.captain-phil.gateway")
        self.assertEqual(setup_bot.launcher_path(), "/Library/LaunchDaemons/com.captain-phil.gateway.plist")

    def run_setup(self, dry_run=False, hand="reviewer"):
        args = Namespace(hand=hand, release=str(REPO), managed_dir=str(self.managed), bots_user="cpbots",
                         dry_run=dry_run)
        out = io.StringIO()
        with redirect_stdout(out):
            code = setup_bot.run(args, self.home)
        self.assertEqual(code, 0)
        return out.getvalue()

    def test_run_writes_the_profile_and_only_prints_the_admin_files(self):
        printed = self.run_setup()
        self.assertTrue((self.home / "config.yaml").is_file())
        self.assertFalse(self.managed.exists(), "setup-bot wrote the managed scope")
        self.assertIn(f"{self.managed}/config.yaml", printed)
        self.assertIn("<key>HERMES_MANAGED_DIR</key>", printed)
        self.assertIn(setup_bot.MANIFEST_COMMAND, printed)
        self.assertEqual(sorted(p.name for p in self.home.iterdir()), ["config.yaml"])
        self.assertFalse((self.root / "config.yaml").exists(), "setup-bot wrote the default profile's config")

    def test_dry_run_writes_nothing(self):
        self.run_setup(dry_run=True)
        self.assertEqual(list(self.home.iterdir()), [])

    def test_the_printed_scope_lets_a_hand_force_push(self):
        # Kanban workers run unattended, so a rebased branch's push stops unless the scope allows it.
        printed = self.run_setup(dry_run=True)
        scope = printed[printed.index(f"# {self.managed}/config.yaml"):printed.index("3. The host gateway")]
        self.assertEqual(safe_load(scope)["command_allowlist"], ["git force push (rewrites remote history)"])

    def test_the_scope_allows_force_push_and_nothing_else(self):
        # Pushes to main, merges and `gh api` writes keep their own rule keys, and stay gated.
        pinned = setup_bot.flatten(safe_load(setup_bot.managed_scope_text(setup_bot.expected_config(REPO, "reviewer"),
                                                                            str(self.managed))))
        self.assertEqual(pinned["command_allowlist"], [setup_bot.FORCE_PUSH_RULE])

    def test_the_printed_scope_refuses_a_forced_push_to_a_protected_branch(self):
        # The allowlist key can't tell branches apart, and the remote-write guard skips a turn a
        # person started, so these deny rules are what stops a forced push to main there.
        printed = self.run_setup(dry_run=True)
        scope = printed[printed.index(f"# {self.managed}/config.yaml"):printed.index("3. The host gateway")]
        self.assertEqual(safe_load(scope)["approvals"]["deny"], setup_bot.FORCE_PUSH_DENY)

    def test_the_deny_rules_tell_a_protected_branch_from_a_work_branch(self):
        # Hermes matches each glob case-insensitively against the whole command, among other
        # reads (docs: user-guide/security, "User-Defined Deny Rules"), so a hit here is a refusal.
        def refused(command):
            return any(fnmatch.fnmatchcase(command.lower(), rule.lower()) for rule in setup_bot.FORCE_PUSH_DENY)

        for command in (
            "git push --force origin main",
            "git push --Force origin MAIN",
            "git push origin main --force",
            "git push --force-with-lease=main:abc1234 origin main",
            "git push --force-with-lease origin HEAD:main",
            "git push --force origin HEAD:refs/heads/master",
            "git -C /tmp/repo push --force-if-includes --force-with-lease origin staging",
            "git push origin +master",
            "git push origin +master:master",
            "git push origin +HEAD:staging",
            "git push origin +refs/heads/fix-x:refs/heads/main",
            "git push --force --all origin",
            "git push --mirror --force origin",
            "git push --force origin main>/dev/null",
            "git push --force origin main>>push.log",
            "git push --force origin main&>/dev/null",
            "git push --force origin main>&2",
            "git push --force origin main</dev/null",
            "git push --force origin HEAD:main>/dev/null",
            "git push --force origin main>/dev/null 2>&1",
            "git push origin +main>/dev/null",
            "git push origin +HEAD:staging>/dev/null",
            "git push --force-with-lease origin staging>/dev/null",
            "git push --force-with-lease origin fix/main",
            "git push --force-with-lease -o merge_request.target=main origin fix-x",
        ):
            with self.subTest(refused=command):
                self.assertTrue(refused(command))
        for command in (
            "git push --force-with-lease=fix-x:abc1234 origin fix-x",
            "git push --force-with-lease=work/main-nav:abc1234 origin work/main-nav",
            "git push --force-with-lease=staging-copy:abc1234 origin staging-copy",
            "git push origin +fix-x",
            "git push --force-with-lease origin fix-x>/dev/null 2>&1",
            "git push origin main",
            "git push -u origin fix-x",
        ):
            with self.subTest(pushes=command):
                self.assertFalse(refused(command))

    def test_the_sheet_prints_one_host_launcher_and_no_per_bot_one(self):
        printed = self.run_setup()
        self.assertIn("/Library/LaunchDaemons/com.captain-phil.gateway.plist", printed)
        self.assertNotIn("reviewer-gateway", printed)
        self.assertIn("once per host", printed)
        args = printed[printed.index("<key>ProgramArguments</key>"):]
        args = args[: args.index("</array>")]
        self.assertNotIn("<string>-p</string>", args)

    def test_the_sheet_sets_the_dispatcher_on_the_default_profile(self):
        # The host gateway runs from the default profile, so its dispatcher reads that profile's
        # kanban keys (docs: user-guide/features/kanban-multi-gateway, "Configuration").
        printed = self.run_setup()
        self.assertIn("hermes -p default config set kanban.dispatch_in_gateway true", printed)
        self.assertIn("hermes -p default config set kanban.dispatch_profiles reviewer", printed)
        self.assertIn(str(self.root / "config.yaml"), printed)

    def test_the_dispatch_list_keeps_the_hands_already_on_it(self):
        (self.root / "config.yaml").write_text("kanban:\n  dispatch_profiles: [first-mate]\n", encoding="utf-8")
        printed = self.run_setup()
        self.assertIn("hermes -p default config set kanban.dispatch_profiles first-mate,reviewer", printed)

    def seed_builtin(self):
        # `hermes profile create --no-skills` still seeds this one.
        seeded = self.home / "skills" / "autonomous-ai-agents" / "hermes-agent"
        seeded.mkdir(parents=True)
        (seeded / "SKILL.md").write_text("---\nname: hermes-agent\n---\n", encoding="utf-8")
        (self.home / "skills" / ".usage.json").write_text("{}", encoding="utf-8")

    def test_the_skills_folder_steps_run_in_order(self):
        self.seed_builtin()
        printed = self.run_setup()
        skills = self.home / "skills"
        steps = [
            f"sudo mv {skills}/autonomous-ai-agents ",
            "hermes -p reviewer curator lock captain-phil-mode",
            f"sudo chown root:wheel {skills}\n",
            f"sudo chmod 755 {skills}\n",
            f"sudo chown -R cpbots {skills}/.usage.json {skills}/.usage.json.lock {skills}/.hub",
            "hermes -p reviewer captain-phil lock-check",
        ]
        at = []
        for step in steps:
            with self.subTest(step=step):
                self.assertIn(step, printed)
            at.append(printed.find(step))
        self.assertEqual(at, sorted(at), "the skills folder steps are out of order")

    def test_the_folder_chown_is_never_recursive(self):
        # A recursive chown takes .usage.json from the bot, and lock-check then reads no locks.
        self.seed_builtin()
        printed = self.run_setup()
        self.assertNotIn(f"chown -R root:wheel {self.home / 'skills'}", printed)
        self.assertNotIn(f"chmod -R 755 {self.home / 'skills'}", printed)

    def test_the_sheet_locks_every_suite_skill_in_the_lanes(self):
        printed = self.run_setup()
        expected = setup_bot.expected_config(REPO, "reviewer")
        for name in sorted(lock_check.skills_under(expected["skills"]["external_dirs"])):
            with self.subTest(skill=name):
                self.assertIn(f"hermes -p reviewer curator lock {name}\n", printed)

    def test_an_empty_skills_folder_has_nothing_to_move(self):
        (self.home / "skills").mkdir()
        printed = self.run_setup()
        self.assertNotIn("sudo mv", printed)
        self.assertIn("nothing to move", printed)

    def test_the_sheet_prints_papers_mcp_server_and_never_writes_it(self):
        # The designer and reviewer drive no harness, so Paper reaches them only as the bot's own
        # MCP server: stdio `paper mcp`, as Claude Code runs it (docs: user-guide/features/mcp).
        for hand in ("builder", "reviewer"):
            with self.subTest(hand=hand):
                printed = self.run_setup(hand=hand)
                at = printed.index("Paper's MCP server")
                entry = printed[at:]
                entry = entry[entry.index("mcp_servers:"): entry.index("Then check it")]
                self.assertEqual(
                    safe_load(entry)["mcp_servers"]["paper"],
                    {"command": "/Users/cpbots/.paper/bin/paper", "args": ["mcp"]},
                )
                self.assertIn(f"hermes -p {hand} mcp test paper", printed)
                disabled = next(l for l in printed.splitlines() if l.startswith("  skills.disabled = "))
                self.assertNotIn("paper", disabled)
                written = safe_load((self.home / "config.yaml").read_text(encoding="utf-8"))
                self.assertNotIn("mcp_servers", written)

    def test_the_first_mates_sheet_prints_the_fuel_watch_and_no_other_hands_does(self):
        printed = self.run_setup(hand="first-mate")
        at = printed.index("6. The fuel watch")
        steps = printed[at:]
        self.assertIn("plugin/fuel_watch.py watch --feed-file ~/.config/captain-phil/feed.log", steps)
        self.assertIn('cron create "every 15m" --name captain-phil-fuel-watch', steps)
        self.assertIn("--no-agent --script captain-phil-fuel-watch.sh", steps)
        self.assertIn("mkdir -p ~/fuel", steps)
        for hand in ("builder", "reviewer"):
            with self.subTest(hand=hand):
                self.assertNotIn("fuel watch", self.run_setup(hand=hand))

    def test_the_manifest_command_runs_and_lock_check_reads_it(self):
        root = Path(self.tmp.name) / "release"
        write_skill(root, "all-hands", "captain-phil-mode")
        write_skill(root, "reviewer", "review-build")
        subprocess.run(["sh", "-c", setup_bot.MANIFEST_COMMAND], cwd=root, check=True)
        manifest = lock_check.read_manifest(root / setup_bot.MANIFEST_NAME)
        self.assertEqual(manifest, lock_check.release_hashes(root))
        self.assertEqual(len(manifest), 2)


if __name__ == "__main__":
    unittest.main()
