"""lock-check: a clean bot passes every check, and each check fails on its own planted miss."""

from __future__ import annotations

import getpass
import io
import os
import plistlib
import shutil
import subprocess
import tempfile
import unittest
from argparse import Namespace
from contextlib import redirect_stdout
from pathlib import Path

from support import lock_check, make_readonly, make_writable, setup_bot, write_skill  # first: it puts hermes_yaml on the path

from hermes_yaml import safe_dump, safe_load  # noqa: E402

HAND = "reviewer"


class World:
    """A locked reviewer bot in a temp folder: release, profile, managed scope and launcher."""

    def __init__(self):
        self.tmp = tempfile.mkdtemp(prefix="lock-check-")
        root = Path(self.tmp)
        self.release = root / "release"
        self.home = root / "home"
        self.managed = root / "policy"
        self.daemons = root / "LaunchDaemons"
        self.launcher = self.daemons / f"{setup_bot.launcher_label(HAND)}.plist"
        self.user = getpass.getuser()

        write_skill(self.release, "all-hands", "captain-phil-mode")
        write_skill(self.release, HAND, f"{HAND}-mode", {"borrows": "[design-process, design-start]", "model": "strong"})
        write_skill(self.release, HAND, "review-build")
        for name in ("design-process", "design-start", "motion", "paper"):
            write_skill(self.release, "designer", name)
        write_skill(self.release, "builder", "new-screen")
        subprocess.run(["sh", "-c", setup_bot.MANIFEST_COMMAND], cwd=self.release, check=True)

        self.expected = setup_bot.expected_config(self.release, HAND, owns_dispatcher=True)
        self.home.mkdir()
        setup_bot.write_profile_config(self.home, self.expected)
        (self.home / "skills").mkdir()
        (self.home / "skills" / ".usage.json").write_text("{}", encoding="utf-8")

        self.managed.mkdir()
        (self.managed / "config.yaml").write_text(
            setup_bot.managed_scope_text(self.expected, str(self.managed)), encoding="utf-8"
        )
        self.daemons.mkdir()
        self.launcher.write_bytes(setup_bot.launch_daemon(HAND, self.user, str(self.managed)))

        self.suite = sorted(lock_check.skills_under(self.expected["skills"]["external_dirs"]))
        self.locked = list(self.suite)

        for p in (self.release, self.home / "skills", self.managed, self.daemons):
            make_readonly(p)

    def status(self, home):
        return (
            "curator: DISABLED\n\n"
            f"locked ({len(self.locked)}): {', '.join(sorted(self.locked))}  "
            "(the agent cannot change these; `hermes curator unlock <skill>` lifts it)\n"
        )

    def bot(self):
        return lock_check.Bot(
            home=self.home, release=self.release, managed_dir=self.managed, launcher=self.launcher,
            hand=None, owns_dispatcher=True, user=self.user,
        )

    def run(self):
        return {r.check: r for r in lock_check.run_checks(self.bot(), status=self.status)}

    def misses(self):
        return sorted(c for c, r in self.run().items() if not r.ok)

    def edit_profile(self, dotted, value):
        path = self.home / "config.yaml"
        cfg = safe_load(path.read_text(encoding="utf-8"))
        setup_bot.set_leaf(cfg, dotted, value)
        path.write_text(safe_dump(cfg, sort_keys=False), encoding="utf-8")

    def close(self):
        make_writable(Path(self.tmp))
        shutil.rmtree(self.tmp)


class LockCheck(unittest.TestCase):
    def setUp(self):
        self.w = World()

    def tearDown(self):
        self.w.close()

    def assertOnlyMiss(self, check, also=()):
        misses = self.w.misses()
        self.assertIn(check, misses, f"{check} passed on its planted miss")
        self.assertEqual(sorted({check, *also}), misses)

    def test_a_clean_bot_passes_every_check(self):
        results = self.w.run()
        self.assertEqual(list(results), lock_check.CHECKS)
        self.assertEqual([c for c, r in results.items() if not r.ok], [], {c: r.detail for c, r in results.items()})

    # One planted miss per check.

    def test_config_keys(self):
        self.w.edit_profile("kanban.dispatch_in_gateway", False)
        self.assertOnlyMiss("config_keys")

    def test_config_keys_every_per_bot_key(self):
        per_bot = [k for k in setup_bot.flatten(self.w.expected) if k not in setup_bot.SHARED_KEYS]
        original = (self.w.home / "config.yaml").read_text(encoding="utf-8")
        for key in per_bot:
            with self.subTest(key=key):
                self.w.edit_profile(key, "planted")
                self.assertIn("config_keys", self.w.misses())
                (self.w.home / "config.yaml").write_text(original, encoding="utf-8")

    def test_a_shared_key_changed_in_the_profile_is_held_by_the_managed_scope(self):
        self.w.edit_profile("skills.write_approval", False)
        self.w.edit_profile("agent.disabled_toolsets", ["cronjob"])
        self.assertEqual(self.w.misses(), [])

    def test_skills_hash(self):
        skill = self.w.release / "skills" / HAND / "review-build" / "SKILL.md"
        make_writable(skill.parent)
        with open(skill, "a", encoding="utf-8") as f:
            f.write("One planted line.\n")
        make_readonly(skill.parent)
        self.assertOnlyMiss("skills_hash")

    def test_local_skills_empty(self):
        local = self.w.home / "skills"
        make_writable(local)
        (local / "review-build").mkdir()
        (local / "review-build" / "SKILL.md").write_text("---\nname: review-build\n---\n", encoding="utf-8")
        make_readonly(local)
        self.assertOnlyMiss("local_skills_empty")

    def plant(self, *parts):
        local = self.w.home / "skills"
        make_writable(local)
        folder = local.joinpath(*parts)
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "SKILL.md").write_text(f"---\nname: {parts[-1]}\n---\n", encoding="utf-8")
        make_readonly(local)

    def test_local_skills_empty_sees_a_skill_in_a_dot_folder(self):
        # Hermes loads skills/.cache/review-build as a local skill that shadows the suite's.
        self.plant(".cache", "review-build")
        self.assertOnlyMiss("local_skills_empty")

    def test_local_skills_empty_sees_a_skill_inside_a_folder_hermes_owns(self):
        for owned in (".hub", ".archive"):
            with self.subTest(owned=owned):
                self.w.close()
                self.w = World()
                self.plant(owned, "review-build")
                self.assertOnlyMiss("local_skills_empty")

    def test_local_skills_empty_names_an_unknown_dot_entry(self):
        local = self.w.home / "skills"
        make_writable(local)
        (local / ".cache").mkdir()
        make_readonly(local)
        self.assertOnlyMiss("local_skills_empty")
        self.assertIn(".cache", self.w.run()["local_skills_empty"].detail)

    def test_local_skills_empty_names_a_folder_it_cant_read(self):
        local = self.w.home / "skills"
        make_writable(local)
        (local / ".hub").mkdir()
        os.chmod(local / ".hub", 0)
        make_readonly(local)
        try:
            self.assertOnlyMiss("local_skills_empty")
            self.assertIn(".hub (unreadable)", self.w.run()["local_skills_empty"].detail)
        finally:
            os.chmod(local / ".hub", 0o700)

    def test_local_skills_empty_skips_what_hermes_writes_there(self):
        local = self.w.home / "skills"
        make_writable(local)
        for name in (".usage.json.lock", ".bundled_manifest", ".curator_ledger.jsonl", ".curator_state"):
            (local / name).write_text("", encoding="utf-8")
        for name in (".hub/quarantine", ".hub/index-cache", ".locks", ".archive", ".curator_backups"):
            (local / name).mkdir(parents=True)
        (local / ".hub" / "lock.json").write_text("{}", encoding="utf-8")
        (local / ".locks" / "ledger.lock").write_text("", encoding="utf-8")
        make_readonly(local)
        self.assertEqual(self.w.misses(), [])

    def test_local_skills_readonly(self):
        make_writable(self.w.home / "skills")
        self.assertOnlyMiss("local_skills_readonly")

    def test_release_readonly(self):
        (self.w.release / "skills" / "designer" / "paper").chmod(0o755)
        self.assertOnlyMiss("release_readonly")

    def test_suite_locked(self):
        self.w.locked.remove("design-start")
        self.assertOnlyMiss("suite_locked")
        self.assertIn("design-start", self.w.run()["suite_locked"].detail)

    def test_suite_locked_counts_disabled_skills_too(self):
        self.w.locked.remove("motion")
        self.assertOnlyMiss("suite_locked")

    def test_external_dirs_exist(self):
        # A typo in a lane path. Hermes skips it without a word; config_keys also sees the change.
        dirs = list(self.w.expected["skills"]["external_dirs"])
        dirs[-1] = dirs[-1] + "-typo"
        self.w.edit_profile("skills.external_dirs", dirs)
        self.assertOnlyMiss("external_dirs_exist", also=["config_keys"])

    def test_auto_load_resolves(self):
        # The driver disabled by name. Hermes skips it with a warning; config_keys also sees the change.
        self.w.edit_profile("skills.disabled", [*self.w.expected["skills"]["disabled"], f"{HAND}-mode"])
        self.assertOnlyMiss("auto_load_resolves", also=["config_keys"])

    def test_managed_dir(self):
        make_writable(self.w.managed)
        self.assertOnlyMiss("managed_dir")

    def test_managed_dir_missing_a_pin(self):
        path = self.w.managed / "config.yaml"
        make_writable(self.w.managed)
        cfg = safe_load(path.read_text(encoding="utf-8"))
        del cfg["compression"]
        path.write_text(safe_dump(cfg, sort_keys=False), encoding="utf-8")
        make_readonly(self.w.managed)
        self.assertOnlyMiss("managed_dir")

    def test_launcher(self):
        make_writable(self.w.daemons)
        plist = plistlib.loads(self.w.launcher.read_bytes())
        plist["EnvironmentVariables"]["HERMES_MANAGED_DIR"] = "/tmp/elsewhere"
        self.w.launcher.write_bytes(plistlib.dumps(plist))
        make_readonly(self.w.daemons)
        self.assertOnlyMiss("launcher")

    def test_launcher_missing(self):
        make_writable(self.w.daemons)
        self.w.launcher.unlink()
        make_readonly(self.w.daemons)
        self.assertOnlyMiss("launcher")

    def test_every_check_has_a_planted_miss(self):
        planted = {name[len("test_"):] for name in dir(self) if name.startswith("test_")}
        self.assertEqual([c for c in lock_check.CHECKS if c not in planted], [])

    def test_the_command_exits_non_zero_on_a_miss(self):
        self.w.locked.remove("paper")
        args = Namespace(hand=HAND, release=str(self.w.release), managed_dir=str(self.w.managed),
                         launcher=str(self.w.launcher), owns_dispatcher=True)
        original = lock_check.curator_status
        lock_check.curator_status = self.w.status
        try:
            out = io.StringIO()
            with redirect_stdout(out):
                code = lock_check.run(args, self.w.home)
        finally:
            lock_check.curator_status = original
        self.assertEqual(code, 1)
        self.assertIn("MISS suite_locked", out.getvalue())

    def test_the_command_exits_zero_when_clean(self):
        args = Namespace(hand=None, release=str(self.w.release), managed_dir=str(self.w.managed),
                         launcher=str(self.w.launcher), owns_dispatcher=True)
        original = lock_check.curator_status
        lock_check.curator_status = self.w.status
        try:
            out = io.StringIO()
            with redirect_stdout(out):
                code = lock_check.run(args, self.w.home)
        finally:
            lock_check.curator_status = original
        self.assertEqual(code, 0, out.getvalue())
        self.assertIn("lock-check: 10 ok, 0 misses", out.getvalue())


class StatusParsing(unittest.TestCase):
    def test_reads_the_locked_line(self):
        text = "curator: ENABLED\n\nlocked (2): ext-one, local-one  (the agent cannot change these; `hermes curator unlock <skill>` lifts it)\n"
        self.assertEqual(lock_check.locked_from_status(text), {"ext-one", "local-one"})

    def test_no_locked_line_is_none_locked(self):
        self.assertEqual(lock_check.locked_from_status("curator: ENABLED\n"), set())


if __name__ == "__main__":
    unittest.main()
