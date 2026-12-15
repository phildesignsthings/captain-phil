"""setup-bot's config output, read against the plan's table ("The config setup-bot writes")."""

from __future__ import annotations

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
            "kanban.dispatch_in_gateway": False,
            "kanban.review_dispatch": False,
            "plugins.enabled": ["captain-phil"],
            "compression.threshold_tokens": 400000,
        }
        for key, value in want.items():
            with self.subTest(key=key):
                self.assertEqual(self.flat[key], value)

    def test_code_execution_stays_on(self):
        self.assertNotIn("code_execution", self.flat["agent.disabled_toolsets"])

    def test_strong_tier_maps_to_a_model(self):
        tiers = setup_bot.load_tiers()
        self.assertEqual(self.flat["model.default"], tiers["strong"])
        self.assertEqual(self.flat["model.provider"], tiers["provider"])

    def test_only_the_dispatch_owner_dispatches(self):
        owner = setup_bot.expected_config(REPO, "reviewer", owns_dispatcher=True)
        self.assertTrue(owner["kanban"]["dispatch_in_gateway"])

    def test_no_driver_is_an_error(self):
        with self.assertRaises(setup_bot.SetupError):
            setup_bot.expected_config(REPO, "first-mate")


class DriverErrors(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        write_skill(self.root, "all-hands", "captain-phil-mode")
        write_skill(self.root, "designer", "design-process")

    def tearDown(self):
        self.tmp.cleanup()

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
        self.home = Path(self.tmp.name) / "home"
        self.home.mkdir()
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

    def test_launch_daemon(self):
        plist = plistlib.loads(setup_bot.launch_daemon("reviewer", "cpbots", "/Users/Shared/captain-phil-policy"))
        self.assertEqual(plist["UserName"], "cpbots")
        self.assertEqual(plist["EnvironmentVariables"]["HERMES_MANAGED_DIR"], "/Users/Shared/captain-phil-policy")
        self.assertEqual(plist["ProgramArguments"], ["/Users/cpbots/.local/bin/hermes", "-p", "reviewer", "gateway", "run"])
        self.assertEqual(plist["Label"], "com.captain-phil.reviewer-gateway")

    def test_run_writes_the_profile_and_only_prints_the_admin_files(self):
        args = Namespace(
            hand="reviewer", release=str(REPO), managed_dir=str(self.managed), bots_user="cpbots",
            owns_dispatcher=True, dry_run=False,
        )
        out = io.StringIO()
        with redirect_stdout(out):
            code = setup_bot.run(args, self.home)
        self.assertEqual(code, 0)
        self.assertTrue((self.home / "config.yaml").is_file())
        self.assertFalse(self.managed.exists(), "setup-bot wrote the managed scope")
        printed = out.getvalue()
        self.assertIn(f"{self.managed}/config.yaml", printed)
        self.assertIn("<key>HERMES_MANAGED_DIR</key>", printed)
        self.assertIn(setup_bot.MANIFEST_COMMAND, printed)
        self.assertEqual(sorted(p.name for p in self.home.iterdir()), ["config.yaml"])

    def test_dry_run_writes_nothing(self):
        args = Namespace(
            hand="reviewer", release=str(REPO), managed_dir=str(self.managed), bots_user="cpbots",
            owns_dispatcher=False, dry_run=True,
        )
        with redirect_stdout(io.StringIO()):
            setup_bot.run(args, self.home)
        self.assertEqual(list(self.home.iterdir()), [])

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
