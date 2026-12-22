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
ADMIN_UID = 0  # who owns the profile's skills/ folder on a locked bot: root, never the bots' user


class World:
    """A locked reviewer bot in a temp folder: release, profiles, managed scope and launcher."""

    def __init__(self):
        self.tmp = tempfile.mkdtemp(prefix="lock-check-")
        root = Path(self.tmp)
        self.release = root / "release"
        self.root = root / "hermes"
        self.home = self.root / "profiles" / HAND
        self.managed = root / "policy"
        self.daemons = root / "LaunchDaemons"
        self.launcher = self.daemons / f"{setup_bot.launcher_label()}.plist"
        self.user = getpass.getuser()

        write_skill(self.release, "all-hands", "captain-phil-mode")
        write_skill(self.release, "all-hands", "paper")
        write_skill(self.release, HAND, f"{HAND}-mode", {"borrows": "[design-process, design-start]", "model": "strong"})
        write_skill(self.release, HAND, "review-build")
        for name in ("design-process", "design-start", "motion"):
            write_skill(self.release, "designer", name)
        write_skill(self.release, "builder", "new-screen")
        subprocess.run(["sh", "-c", setup_bot.MANIFEST_COMMAND], cwd=self.release, check=True)

        self.expected = setup_bot.expected_config(self.release, HAND)
        self.home.mkdir(parents=True)
        setup_bot.write_profile_config(self.home, self.expected)
        # The default profile runs the one host gateway and its dispatcher.
        (self.root / "config.yaml").write_text(
            "kanban:\n  dispatch_in_gateway: true\n  dispatch_profiles: [reviewer]\n", encoding="utf-8"
        )
        local = self.home / "skills"
        local.mkdir()
        # What `hermes curator lock` leaves there, owned by the bots' user.
        (local / ".usage.json").write_text("{}", encoding="utf-8")
        (local / ".usage.json.lock").write_text("", encoding="utf-8")
        (local / ".hub").mkdir()
        # The folder itself belongs to the admin; everything else is the bots' user's.
        self.owners = {local: ADMIN_UID}

        self.managed.mkdir()
        (self.managed / "config.yaml").write_text(
            setup_bot.managed_scope_text(self.expected, str(self.managed)), encoding="utf-8"
        )
        self.daemons.mkdir()
        self.launcher.write_bytes(setup_bot.launch_daemon(self.user, str(self.managed)))

        self.suite = sorted(lock_check.skills_under(self.expected["skills"]["external_dirs"]))
        self.locked = list(self.suite)
        # The crew session's answer; claude_run's own tests run the real check against tmux.
        self.crew_answer = (True, "the crew tmux session's Claude Code is logged in to claude.ai (team)")

        make_readonly(self.release)
        make_readonly(self.managed)
        make_readonly(self.daemons)
        local.chmod(0o555)

    def status(self, home):
        return (
            "curator: DISABLED\n\n"
            f"locked ({len(self.locked)}): {', '.join(sorted(self.locked))}  "
            "(the agent cannot change these; `hermes curator unlock <skill>` lifts it)\n"
        )

    def owner(self, path):
        return self.owners.get(Path(path), os.getuid())

    def crew(self):
        return self.crew_answer

    def bot(self):
        return lock_check.Bot(
            home=self.home, release=self.release, managed_dir=self.managed, launcher=self.launcher,
            hand=None, user=self.user,
        )

    def run(self):
        return {r.check: r for r in lock_check.run_checks(self.bot(), status=self.status, owner=self.owner, crew=self.crew)}

    def misses(self):
        return sorted(c for c, r in self.run().items() if not r.ok)

    def edit_profile(self, dotted, value, path=None):
        path = path or self.home / "config.yaml"
        cfg = safe_load(path.read_text(encoding="utf-8"))
        setup_bot.set_leaf(cfg, dotted, value)
        path.write_text(safe_dump(cfg, sort_keys=False), encoding="utf-8")

    def edit_default(self, dotted, value):
        self.edit_profile(dotted, value, self.root / "config.yaml")

    def edit_launcher(self, change):
        make_writable(self.daemons)
        plist = plistlib.loads(self.launcher.read_bytes())
        change(plist)
        self.launcher.write_bytes(plistlib.dumps(plist))
        make_readonly(self.daemons)

    def open_local(self):
        """Let the test write into skills/; close_local() puts the folder back to 555."""
        local = self.home / "skills"
        local.chmod(0o755)
        return local

    def close_local(self):
        (self.home / "skills").chmod(0o555)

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

    def test_a_bots_own_allowlist_entry_is_held_by_the_managed_scope(self):
        # A list is one leaf, so the managed list replaces the bot's: an "always" answer saved to
        # the profile never reaches the effective config.
        self.w.edit_profile("command_allowlist", [setup_bot.FORCE_PUSH_RULE, "git push to main/master (default branch)"])
        self.assertEqual(self.w.misses(), [])

    def test_managed_dir_from_a_scope_without_the_force_push_entry(self):
        # A scope installed before the entry shipped: the bot still stops on its own force push.
        path = self.w.managed / "config.yaml"
        make_writable(self.w.managed)
        cfg = safe_load(path.read_text(encoding="utf-8"))
        del cfg["command_allowlist"]
        path.write_text(safe_dump(cfg, sort_keys=False), encoding="utf-8")
        make_readonly(self.w.managed)
        self.assertOnlyMiss("managed_dir")
        self.assertIn("command_allowlist", self.w.run()["managed_dir"].detail)

    def test_managed_dir_from_a_scope_without_the_force_push_deny_rules(self):
        # A scope from the first cut of the force-push entry: a forced push to main would then run
        # unasked in a session a person started.
        path = self.w.managed / "config.yaml"
        make_writable(self.w.managed)
        cfg = safe_load(path.read_text(encoding="utf-8"))
        del cfg["approvals"]
        path.write_text(safe_dump(cfg, sort_keys=False), encoding="utf-8")
        make_readonly(self.w.managed)
        self.assertOnlyMiss("managed_dir")
        self.assertIn("approvals.deny", self.w.run()["managed_dir"].detail)

    def test_skills_hash(self):
        skill = self.w.release / "skills" / HAND / "review-build" / "SKILL.md"
        make_writable(skill.parent)
        with open(skill, "a", encoding="utf-8") as f:
            f.write("One planted line.\n")
        make_readonly(skill.parent)
        self.assertOnlyMiss("skills_hash")

    def test_local_skills_empty(self):
        local = self.w.open_local()
        (local / "review-build").mkdir()
        (local / "review-build" / "SKILL.md").write_text("---\nname: review-build\n---\n", encoding="utf-8")
        self.w.close_local()
        self.assertOnlyMiss("local_skills_empty")

    def test_local_skills_empty_sees_the_skill_no_skills_still_seeds(self):
        # `hermes profile create --no-skills` still seeds this builtin skill (seen on Hermes 1.0.4).
        self.plant("autonomous-ai-agents", "hermes-agent")
        self.assertOnlyMiss("local_skills_empty")
        self.assertIn("autonomous-ai-agents", self.w.run()["local_skills_empty"].detail)

    def plant(self, *parts):
        local = self.w.open_local()
        folder = local.joinpath(*parts)
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "SKILL.md").write_text(f"---\nname: {parts[-1]}\n---\n", encoding="utf-8")
        self.w.close_local()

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
        local = self.w.open_local()
        (local / ".cache").mkdir()
        self.w.close_local()
        self.assertOnlyMiss("local_skills_empty")
        self.assertIn(".cache", self.w.run()["local_skills_empty"].detail)

    def test_local_skills_empty_names_a_folder_it_cant_read(self):
        # A first real install: the whole folder chowned to the admin, so the bot can't read .hub.
        # lock_record names the same folder, from the lock's side.
        local = self.w.home / "skills"
        os.chmod(local / ".hub", 0)
        try:
            self.assertOnlyMiss("local_skills_empty", also=["lock_record"])
            self.assertIn(".hub (unreadable)", self.w.run()["local_skills_empty"].detail)
        finally:
            os.chmod(local / ".hub", 0o700)

    def test_local_skills_empty_skips_what_hermes_writes_there(self):
        local = self.w.open_local()
        for name in (".usage.json.lock", ".bundled_manifest", ".curator_ledger.jsonl", ".curator_state"):
            (local / name).write_text("", encoding="utf-8")
        for name in (".hub/quarantine", ".hub/index-cache", ".locks", ".archive", ".curator_backups"):
            (local / name).mkdir(parents=True)
        (local / ".hub" / "lock.json").write_text("{}", encoding="utf-8")
        (local / ".locks" / "ledger.lock").write_text("", encoding="utf-8")
        self.w.close_local()
        self.assertEqual(self.w.misses(), [])

    def test_local_skills_readonly(self):
        make_writable(self.w.home / "skills")
        self.assertOnlyMiss("local_skills_readonly")

    def test_local_skills_owner(self):
        # The bots' user owns the folder, so it could chmod it back and add a skill.
        self.w.owners[self.w.home / "skills"] = os.getuid()
        self.assertOnlyMiss("local_skills_owner")

    def test_local_skills_owner_wants_no_group_or_other_write(self):
        (self.w.home / "skills").chmod(0o575)
        self.assertOnlyMiss("local_skills_owner")

    def test_local_skills_owner_wants_the_folder_readable(self):
        # Hermes reads the locks through it, so the bots' user must be able to list and enter it.
        # The test user owns the temp folder, so the owner bits stand in for the bot's here.
        (self.w.home / "skills").chmod(0o155)
        try:
            misses = self.w.misses()  # and no traceback: an unlistable folder is a miss, not a crash
            self.assertIn("local_skills_owner", misses)
            self.assertIn("local_skills_empty", misses)
        finally:
            self.w.close_local()

    def test_lock_record(self):
        # A first real install: a recursive chown gave .usage.json to the admin, and the locks
        # were unreadable to the bot, so every skill read as unlocked.
        self.w.owners[self.w.home / "skills" / ".usage.json"] = ADMIN_UID
        self.assertOnlyMiss("lock_record")
        self.assertIn(".usage.json", self.w.run()["lock_record"].detail)

    def test_lock_record_each_entry_belongs_to_the_bots_user(self):
        for name in (".usage.json", ".usage.json.lock", ".hub"):
            with self.subTest(name=name):
                self.w.close()
                self.w = World()
                self.w.owners[self.w.home / "skills" / name] = ADMIN_UID
                self.assertOnlyMiss("lock_record")
                self.assertIn(name, self.w.run()["lock_record"].detail)

    def test_lock_record_missing(self):
        local = self.w.open_local()
        (local / ".usage.json").unlink()
        self.w.close_local()
        self.assertOnlyMiss("lock_record")

    def test_lock_record_without_a_hub_folder(self):
        # `hermes curator lock` makes .usage.json and .usage.json.lock, not .hub (Hermes 1.0.3).
        local = self.w.open_local()
        (local / ".hub").rmdir()
        self.w.close_local()
        self.assertEqual(self.w.misses(), [])

    def test_lock_record_unreadable(self):
        os.chmod(self.w.home / "skills" / ".usage.json", 0)
        self.assertOnlyMiss("lock_record")

    def test_lock_record_lock_file_must_open_for_writing(self):
        # Hermes opens .usage.json.lock with "a+" around every read-modify-write of the locks.
        os.chmod(self.w.home / "skills" / ".usage.json.lock", 0o444)
        self.assertOnlyMiss("lock_record")

    def test_release_readonly(self):
        (self.w.release / "skills" / "all-hands" / "paper").chmod(0o755)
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
        self.w.edit_launcher(lambda p: p["EnvironmentVariables"].__setitem__("HERMES_MANAGED_DIR", "/tmp/elsewhere"))
        self.assertOnlyMiss("launcher")

    def test_launcher_missing(self):
        make_writable(self.w.daemons)
        self.w.launcher.unlink()
        make_readonly(self.w.daemons)
        self.assertOnlyMiss("launcher")

    def test_launcher_accepts_the_host_gateway(self):
        plist = plistlib.loads(self.w.launcher.read_bytes())
        self.assertEqual(plist["ProgramArguments"][1:], ["gateway", "run"])
        self.assertTrue(self.w.run()["launcher"].ok, self.w.run()["launcher"].detail)

    def test_launcher_with_a_profile_is_a_miss(self):
        # Hermes refuses `hermes -p <hand> gateway run` (exit 78), so this plist never serves the bot.
        self.w.edit_launcher(lambda p: p.__setitem__("ProgramArguments", [p["ProgramArguments"][0], "-p", HAND, "gateway", "run"]))
        self.assertOnlyMiss("launcher")
        self.assertIn("want hermes gateway run", self.w.run()["launcher"].detail)

    def test_launcher_with_force_is_a_miss(self):
        self.w.edit_launcher(lambda p: p["ProgramArguments"].append("--force"))
        self.assertOnlyMiss("launcher")

    def test_launcher_whose_program_isnt_hermes_is_a_miss(self):
        # The right arguments after another program still start no Hermes gateway.
        self.w.edit_launcher(lambda p: p["ProgramArguments"].__setitem__(0, "/bin/sh"))
        self.assertOnlyMiss("launcher")
        self.assertIn("want hermes gateway run", self.w.run()["launcher"].detail)

    def test_served_by_host(self):
        # A bot that opts out of the host gateway runs nowhere the launcher set the managed dir.
        self.w.edit_profile("gateway.standalone", True)
        self.assertOnlyMiss("served_by_host")

    def test_dispatcher(self):
        self.w.edit_default("kanban.dispatch_profiles", ["first-mate"])
        self.assertOnlyMiss("dispatcher")
        self.assertIn("dispatch_profiles", self.w.run()["dispatcher"].detail)

    def test_dispatcher_takes_a_comma_list(self):
        # docs: user-guide/features/kanban, "a list (or comma-separated string) of profile names"
        self.w.edit_default("kanban.dispatch_profiles", "first-mate, reviewer")
        self.assertEqual(self.w.misses(), [])

    def test_dispatcher_turned_off_on_the_default_profile(self):
        self.w.edit_default("kanban.dispatch_in_gateway", False)
        self.assertOnlyMiss("dispatcher")

    def test_dispatcher_turned_off_in_the_launcher(self):
        self.w.edit_launcher(lambda p: p["EnvironmentVariables"].__setitem__("HERMES_KANBAN_DISPATCH_IN_GATEWAY", "0"))
        self.assertOnlyMiss("dispatcher")

    def test_dispatcher_with_no_default_profile_config(self):
        (self.w.root / "config.yaml").unlink()
        self.assertOnlyMiss("dispatcher")

    def test_dispatcher_review_dispatch_is_held_by_the_managed_scope(self):
        # The managed scope covers the whole gateway process, the default profile included.
        self.w.edit_default("kanban.review_dispatch", False)
        self.assertEqual(self.w.misses(), [])

    def test_dispatcher_review_dispatch_where_the_managed_scope_doesnt_pin_it(self):
        # A managed file without the pin lets the default profile's value through to the host.
        path = self.w.managed / "config.yaml"
        make_writable(self.w.managed)
        cfg = safe_load(path.read_text(encoding="utf-8"))
        del cfg["kanban"]["review_dispatch"]
        path.write_text(safe_dump(cfg, sort_keys=False), encoding="utf-8")
        make_readonly(self.w.managed)
        self.w.edit_default("kanban.review_dispatch", False)
        self.assertOnlyMiss("dispatcher", also=("managed_dir",))
        self.assertIn("kanban.review_dispatch is False for the host, want True", self.w.run()["dispatcher"].detail)

    def test_dispatcher_review_dispatch_pinned_off_in_an_old_managed_scope(self):
        # The managed scope a release before the review lane printed pins it False. The pin also
        # overrides the bot's own config, so config_keys misses along with it.
        path = self.w.managed / "config.yaml"
        make_writable(self.w.managed)
        cfg = safe_load(path.read_text(encoding="utf-8"))
        cfg["kanban"]["review_dispatch"] = False
        path.write_text(safe_dump(cfg, sort_keys=False), encoding="utf-8")
        make_readonly(self.w.managed)
        self.assertOnlyMiss("dispatcher", also=("managed_dir", "config_keys"))
        self.assertIn("kanban.review_dispatch is False for the host, want True", self.w.run()["dispatcher"].detail)

    def test_crew_session(self):
        self.w.crew_answer = (False, "no crew tmux session, so a hand's Claude Code run has no login and no connectors. Fix: ...")
        self.assertOnlyMiss("crew_session")
        self.assertIn("no crew tmux session", self.w.run()["crew_session"].detail)

    def test_crew_session_check_that_raises_is_a_miss(self):
        def boom():
            raise OSError("no space left")
        self.w.crew = boom
        self.assertOnlyMiss("crew_session")
        self.assertIn("no space left", self.w.run()["crew_session"].detail)

    def test_the_default_profile_is_the_profiles_folders_parent(self):
        self.assertEqual(setup_bot.default_home(self.w.home), self.w.root)
        self.assertEqual(setup_bot.default_home(self.w.root), self.w.root)

    def test_every_check_has_a_planted_miss(self):
        planted = {name[len("test_"):] for name in dir(self) if name.startswith("test_")}
        self.assertEqual([c for c in lock_check.CHECKS if c not in planted], [])

    def run_command(self, hand):
        args = Namespace(hand=hand, release=str(self.w.release), managed_dir=str(self.w.managed),
                         launcher=str(self.w.launcher), default_home=None)
        originals = lock_check.curator_status, lock_check.owner_uid, lock_check.crew_status
        lock_check.curator_status, lock_check.owner_uid, lock_check.crew_status = self.w.status, self.w.owner, self.w.crew
        try:
            out = io.StringIO()
            with redirect_stdout(out):
                code = lock_check.run(args, self.w.home)
        finally:
            lock_check.curator_status, lock_check.owner_uid, lock_check.crew_status = originals
        return code, out.getvalue()

    def test_the_command_exits_non_zero_on_a_miss(self):
        self.w.locked.remove("paper")
        code, out = self.run_command(HAND)
        self.assertEqual(code, 1)
        self.assertIn("MISS suite_locked", out)

    def test_the_command_exits_zero_when_clean(self):
        code, out = self.run_command(None)
        self.assertEqual(code, 0, out)
        self.assertIn(f"lock-check: {len(lock_check.CHECKS)} ok, 0 misses", out)
        self.assertEqual(len(lock_check.CHECKS), 15)

    def test_the_command_checks_the_host_launcher_by_default(self):
        args = Namespace(hand=None, release=str(self.w.release), managed_dir=str(self.w.managed),
                         launcher=None, default_home=None)
        originals = lock_check.curator_status, lock_check.owner_uid, lock_check.crew_status
        lock_check.curator_status, lock_check.owner_uid, lock_check.crew_status = self.w.status, self.w.owner, self.w.crew
        try:
            out = io.StringIO()
            with redirect_stdout(out):
                lock_check.run(args, self.w.home)
        finally:
            lock_check.curator_status, lock_check.owner_uid, lock_check.crew_status = originals
        self.assertIn("/Library/LaunchDaemons/com.captain-phil.gateway.plist", out.getvalue())


class StatusParsing(unittest.TestCase):
    def test_reads_the_locked_line(self):
        text = "curator: ENABLED\n\nlocked (2): ext-one, local-one  (the agent cannot change these; `hermes curator unlock <skill>` lifts it)\n"
        self.assertEqual(lock_check.locked_from_status(text), {"ext-one", "local-one"})

    def test_no_locked_line_is_none_locked(self):
        self.assertEqual(lock_check.locked_from_status("curator: ENABLED\n"), set())


if __name__ == "__main__":
    unittest.main()
