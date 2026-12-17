"""`hermes captain-phil lock-check`: proves a hand bot is locked, and exits non-zero on any miss.

Each check prints one line, ok or MISS, with what it found. The checks come from the
plan's gate 1 list, plus the ones the bots' macOS user and the one host gateway make
possible: the profile's own skills/ folder is empty, read-only and the admin's while the
lock record inside it stays the bot's, the release folder is read-only, the host
gateway serves the bot and dispatches its cards, and the crew's tmux session is open with
Claude Code logged in, so the bot's claude_code runs have a login and the connectors.

Every Hermes key and command used here is in the Hermes 1.0 docs; the page is named
beside each one.
"""

from __future__ import annotations

import getpass
import hashlib
import os
import plistlib
import pwd
import re
import shutil
import stat
import subprocess
from dataclasses import dataclass
from pathlib import Path

from . import claude_run, setup_bot
from .setup_bot import (
    HERMES_OWNS_IN_SKILLS, LOCK_RECORD, LOCK_RECORD_OPTIONAL, SHARED_KEYS, default_home, dispatch_list, flatten,
    get_leaf, load_yaml, skills_under,
)

# The checks, in the order they print. Tests plant one miss per check.
CHECKS = [
    "config_keys",
    "skills_hash",
    "local_skills_empty",
    "local_skills_readonly",
    "local_skills_owner",
    "lock_record",
    "release_readonly",
    "suite_locked",
    "external_dirs_exist",
    "auto_load_resolves",
    "managed_dir",
    "launcher",
    "served_by_host",
    "dispatcher",
    "crew_session",
]


@dataclass
class Result:
    check: str
    ok: bool
    detail: str


@dataclass
class Bot:
    home: Path
    release: Path
    managed_dir: Path
    launcher: Path
    hand: str | None = None
    user: str | None = None
    default_home: Path | None = None


def writable(path: Path) -> bool:
    return os.access(path, os.W_OK)


def owner_uid(path: Path) -> int:
    """Who owns path itself; a link is not followed."""
    return os.lstat(path).st_uid


def uid_of(user: str) -> int | None:
    try:
        return pwd.getpwnam(user).pw_uid
    except KeyError:
        return None


def skill_files_below(root: Path) -> list[str]:
    """Every SKILL.md below root, dot folders and linked folders included, as Hermes finds them.

    A folder this user can't read is listed too, since a skill could hide in it."""
    found, seen = [], set()

    def unreadable(error: OSError) -> None:
        found.append(f"{Path(error.filename).relative_to(root).as_posix()} (unreadable)")

    for dirpath, dirs, files in os.walk(root, followlinks=True, onerror=unreadable):
        real = os.path.realpath(dirpath)
        if real in seen:
            dirs[:] = []
            continue
        seen.add(real)
        if "SKILL.md" in files:
            found.append(Path(dirpath).relative_to(root).as_posix())
    return sorted(found)


def overlay(base: dict, top: dict) -> dict:
    """The managed layer over the profile's config, leaf by leaf (docs: user-guide/managed-scope, "Precedence")."""
    out = {}
    for key in set(base) | set(top):
        b, t = base.get(key), top.get(key)
        if key in top and isinstance(t, dict) and isinstance(b, dict):
            out[key] = overlay(b, t)
        elif key in top:
            out[key] = t
        else:
            out[key] = b
    return out


def hand_from(config: dict) -> str | None:
    for name in get_leaf(config, "skills.auto_load", []) or []:
        if isinstance(name, str) and name.endswith("-mode") and name != setup_bot.INDEX_SKILL:
            return name[: -len("-mode")]
    return None


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def release_hashes(release: Path) -> dict[str, str]:
    root = release / "skills"
    out = {}
    for dirpath, _, files in os.walk(root):
        for name in files:
            if name == ".DS_Store":
                continue
            p = Path(dirpath) / name
            out[p.relative_to(release).as_posix()] = sha256(p)
    return out


def read_manifest(path: Path) -> dict[str, str]:
    out = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        m = re.match(r"^([0-9a-f]{64}) [ *](.+)$", line)
        if m:
            out[m.group(2).removeprefix("./")] = m.group(1)
    return out


def curator_status(home: Path) -> str:
    """`hermes curator status` for this profile; it lists the locked skills (docs: user-guide/features/curator, "Locking a skill")."""
    hermes = shutil.which("hermes") or "hermes"
    env = dict(os.environ, HERMES_HOME=str(home))
    done = subprocess.run([hermes, "curator", "status"], env=env, capture_output=True, text=True, timeout=120)
    return done.stdout + done.stderr


def locked_from_status(text: str) -> set[str]:
    m = re.search(r"^locked \(\d+\): (.+?)(?:\s+\(|$)", text, re.M)
    if not m:
        return set()
    return {s.strip() for s in m.group(1).split(",") if s.strip()}


def short(items, n: int = 5) -> str:
    items = list(items)
    more = f" and {len(items) - n} more" if len(items) > n else ""
    return ", ".join(str(i) for i in items[:n]) + more


# -- The checks -----------------------------------------------------------------------------


def crew_status() -> tuple[bool, str]:
    """The crew tmux session is open and its Claude Code is logged in; else the fix, in one line."""
    return claude_run.crew_login()


def run_checks(bot: Bot, status=None, owner=None, crew=None) -> list[Result]:
    status = status or curator_status
    owner = owner or owner_uid
    crew = crew or crew_status
    home, release = Path(bot.home), Path(bot.release)
    managed_dir, launcher = Path(bot.managed_dir), Path(bot.launcher)
    root = Path(bot.default_home) if bot.default_home else default_home(home)
    user = bot.user or getpass.getuser()
    bot_uid = uid_of(user)
    results: list[Result] = []
    add = lambda check, ok, detail: results.append(Result(check, ok, detail))  # noqa: E731

    profile = load_yaml(home / "config.yaml")
    try:
        managed = load_yaml(managed_dir / "config.yaml")
    except Exception as error:  # a malformed managed file is ignored by Hermes, so it's a miss here
        managed = {}
        managed_error = str(error)
    else:
        managed_error = None
    effective = overlay(profile, managed)
    hand = bot.hand or hand_from(effective)

    expected = None
    expected_error = None
    if not hand:
        expected_error = "no hand: skills.auto_load names no <hand>-mode driver, and --hand wasn't given"
    else:
        try:
            expected = setup_bot.expected_config(release, hand)
        except setup_bot.SetupError as error:
            expected_error = str(error)

    # 1. The effective config holds every key setup-bot writes, with its value.
    if expected is None:
        add("config_keys", False, expected_error)
    else:
        wrong = []
        for dotted, want in flatten(expected).items():
            have = get_leaf(effective, dotted, "<unset>")
            if have != want:
                wrong.append(f"{dotted} is {have!r}, want {want!r}")
        add("config_keys", not wrong, "every key matches" if not wrong else short(wrong, 4))

    # 2. The skills folder matches the release manifest, file for file.
    manifest = release / setup_bot.MANIFEST_NAME
    if not manifest.is_file():
        add("skills_hash", False, f"no manifest at {manifest}")
    else:
        want, have = read_manifest(manifest), release_hashes(release)
        changed = sorted(k for k in want.keys() & have.keys() if want[k] != have[k])
        missing = sorted(want.keys() - have.keys())
        extra = sorted(have.keys() - want.keys())
        problems = [f"changed: {short(changed)}" if changed else "", f"missing: {short(missing)}" if missing else "",
                    f"not in manifest: {short(extra)}" if extra else ""]
        problems = [p for p in problems if p]
        add("skills_hash", not problems and bool(want),
            f"{len(have)} files match {manifest.name}" if not problems and want else "; ".join(problems) or "empty manifest")

    # 3. The profile's own skills/ folder holds no skill, so nothing local shadows the suite.
    #    Hermes loads a SKILL.md from any folder below skills/, dot folders included, so
    #    every SKILL.md fails, even one inside a folder Hermes owns. Beside that, the only
    #    entries allowed are the ones Hermes writes there itself (.usage.json holds the locks).
    local = home / "skills"
    if not local.is_dir():
        add("local_skills_empty", False, f"{local} doesn't exist; Hermes would make a writable one")
    else:
        try:
            entries = sorted(p.name for p in local.iterdir() if p.name not in HERMES_OWNS_IN_SKILLS)
        except OSError as error:  # a folder this user can't list could hide a skill
            entries = [f"{local.name} (unreadable: {error.strerror})"]
        skills = skill_files_below(local)
        problems = [f"holds {short(entries)}" if entries else "",
                    f"SKILL.md in {short(skills)}" if skills else ""]
        problems = [p for p in problems if p]
        add("local_skills_empty", not problems, "; ".join(problems) or "empty")

    # 4. ...and the running user can't write to it.
    if not local.is_dir():
        add("local_skills_readonly", False, f"{local} doesn't exist")
    else:
        add("local_skills_readonly", not writable(local),
            "read-only to this user" if not writable(local) else f"{local} is writable by this user")

    # 5. The folder itself belongs to someone else, with no group or other write, so the bot can't
    #    chmod it back and no new skill folder can appear in it. Only the folder: Hermes keeps the
    #    lock record inside it, and that stays with the bots' user (check 6).
    problems = []
    mode = None
    if not local.is_dir():
        problems.append(f"{local} doesn't exist")
    else:
        mode = stat.S_IMODE(os.lstat(local).st_mode)
        if bot_uid is None:
            problems.append(f"no user {user!r} on this host")
        elif owner(local) == bot_uid:
            problems.append(f"{local} is owned by {user}, want the admin")
        if mode & (stat.S_IWGRP | stat.S_IWOTH):
            problems.append(f"{local} is mode {mode:o}, want 755")
        if not os.access(local, os.R_OK | os.X_OK):
            problems.append(f"{local} can't be listed by this user, so Hermes reads no locks through it")
    add("local_skills_owner", not problems,
        f"{local} is the admin's, mode {mode:o}" if not problems else "; ".join(problems))

    # 6. The lock record stays with the bots' user. `hermes curator lock` writes skills/.usage.json
    #    (docs: user-guide/features/curator, "Locking a skill"), and Hermes opens .usage.json.lock to
    #    write around every change to it. An admin-owned copy is unreadable to the bot, and every
    #    skill then reads as unlocked.
    problems = []
    present = []
    for name in LOCK_RECORD:
        p = local / name
        if not os.path.lexists(p):
            if name not in LOCK_RECORD_OPTIONAL:
                problems.append(f"no {name}")
            continue
        present.append(name)
        if bot_uid is not None and owner(p) != bot_uid:
            problems.append(f"{name} isn't owned by {user}")
        if not os.access(p, os.R_OK | (os.X_OK if p.is_dir() else 0)):
            problems.append(f"{name} is unreadable to this user")
        if name == ".usage.json.lock" and not writable(p):
            problems.append(f"{name} won't open for writing")
    add("lock_record", not problems,
        f"{', '.join(present)} belong to {user}" if not problems else "; ".join(problems))

    # 7. The release folder is read-only to the running user, all the way down.
    if not release.is_dir():
        add("release_readonly", False, f"{release} doesn't exist")
    else:
        open_paths = [str(release)] if writable(release) else []
        for dirpath, dirs, files in os.walk(release):
            for name in dirs + files:
                p = Path(dirpath) / name
                if not p.is_symlink() and writable(p):
                    open_paths.append(str(p.relative_to(release)))
        add("release_readonly", not open_paths,
            "read-only to this user" if not open_paths else f"{len(open_paths)} writable: {short(open_paths, 3)}")

    # 8. Every suite skill in the bot's lanes is locked.
    if expected is None:
        add("suite_locked", False, expected_error)
    else:
        suite = sorted(skills_under(get_leaf(expected, "skills.external_dirs", [])))
        try:
            locked = locked_from_status(status(home))
        except Exception as error:
            add("suite_locked", False, f"`hermes curator status` failed: {error}")
        else:
            unlocked = [s for s in suite if s not in locked]
            add("suite_locked", bool(suite) and not unlocked,
                f"{len(suite)} skills locked" if suite and not unlocked else f"unlocked: {short(unlocked)}" if unlocked else "no suite skills found")

    # 9. Every external_dirs path exists and holds skills. Hermes skips a missing path without a
    #     word, so a typo empties a lane (docs: user-guide/features/skills, "External Skill Directories").
    dirs = get_leaf(effective, "skills.external_dirs", []) or []
    bad = []
    for d in dirs:
        p = Path(os.path.expanduser(os.path.expandvars(str(d))))
        if not p.is_dir():
            bad.append(f"{d} doesn't exist")
        elif not any(p.rglob("SKILL.md")):
            bad.append(f"{d} holds no skills")
    add("external_dirs_exist", bool(dirs) and not bad,
        f"{len(dirs)} folders, each with skills" if dirs and not bad else short(bad, 3) if bad else "skills.external_dirs is empty")

    # 10. Both auto_load skills resolve and aren't disabled. Hermes skips a missing or disabled one
    #     with only a warning (docs: getting-started/nix-setup, "Auto-loading skills every session").
    auto = get_leaf(effective, "skills.auto_load", []) or []
    disabled = set(get_leaf(effective, "skills.disabled", []) or [])
    visible = skills_under(dirs)
    misses = [f"{a} not found" for a in auto if a not in visible] + [f"{a} is disabled" for a in auto if a in disabled]
    want_auto = 2
    add("auto_load_resolves", len(auto) == want_auto and not misses,
        f"{', '.join(auto)} resolve" if len(auto) == want_auto and not misses
        else short(misses, 3) if misses else f"skills.auto_load holds {len(auto)} skills, want {want_auto}")

    # 11. The managed dir resolved: it exists, it's read-only to this user, it parses, and it pins
    #     every shared lock key with setup-bot's value (docs: user-guide/managed-scope).
    mfile = managed_dir / "config.yaml"
    problems = []
    if not managed_dir.is_dir():
        problems.append(f"{managed_dir} doesn't exist")
    else:
        if writable(managed_dir):
            problems.append(f"{managed_dir} is writable by this user")
        if not mfile.is_file():
            problems.append(f"no {mfile}")
        elif writable(mfile):
            problems.append(f"{mfile} is writable by this user")
        if managed_error:
            problems.append(f"{mfile} doesn't parse: {managed_error}")
        elif expected is not None and mfile.is_file():
            exp = flatten(expected)
            unpinned = [k for k in SHARED_KEYS if get_leaf(managed, k, "<unset>") != exp[k]]
            if unpinned:
                problems.append(f"not pinned: {short(unpinned, 4)}")
    add("managed_dir", not problems, f"{managed_dir} pins the lock keys" if not problems else "; ".join(problems))

    # 12. The launcher is admin-owned, runs the one host gateway as this user, and sets the managed
    #     dir. One gateway per host, run from the default profile, serves every agent, and Hermes
    #     refuses `hermes -p <hand> gateway run` (docs: user-guide/multi-profile-gateways, "No new
    #     per-agent gateways"), so the launcher passes no -p. HERMES_MANAGED_DIR must come from the
    #     launcher (docs: user-guide/managed-scope, "Relocating the directory").
    problems = []
    plist = {}
    if not launcher.is_file():
        problems.append(f"no {launcher}")
    else:
        if writable(launcher) or writable(launcher.parent):
            problems.append(f"{launcher} is writable by this user")
        try:
            plist = plistlib.loads(launcher.read_bytes())
        except Exception as error:
            problems.append(f"{launcher} doesn't parse: {error}")
            plist = {}
        env = plist.get("EnvironmentVariables") or {}
        if env.get("HERMES_MANAGED_DIR") != str(managed_dir):
            problems.append(f"HERMES_MANAGED_DIR is {env.get('HERMES_MANAGED_DIR')!r}, want {str(managed_dir)!r}")
        if plist and plist.get("UserName") != user:
            problems.append(f"UserName is {plist.get('UserName')!r}, want {user!r}")
        args = plist.get("ProgramArguments") or []
        if plist and (not args or Path(str(args[0])).name != "hermes" or args[1:] != ["gateway", "run"]):
            problems.append(f"runs {' '.join(map(str, args))!r}, want hermes gateway run")
    add("launcher", not problems, f"{launcher} runs the host gateway and sets the managed dir" if not problems else "; ".join(problems))

    # 13. The host gateway serves this bot: the bot hasn't opted out with gateway.standalone, which
    #     takes it off the host gateway the launcher starts (docs: user-guide/multi-profile-gateways,
    #     "Temporary: gateway.standalone: true").
    standalone = get_leaf(effective, "gateway.standalone", False)
    add("served_by_host", standalone is not True,
        "the host gateway serves this bot" if standalone is not True else "gateway.standalone is true, so the host gateway doesn't serve this bot")

    # 14. The host gateway's dispatcher runs and may claim this bot's cards. The gateway runs from
    #     the default profile, so its dispatcher reads that profile's kanban keys, under the same
    #     managed scope (docs: user-guide/features/kanban-multi-gateway, "Configuration";
    #     user-guide/features/kanban, "Shared boards across homes"; reference/environment-variables,
    #     HERMES_KANBAN_DISPATCH_IN_GATEWAY).
    problems = []
    dfile = root / "config.yaml"
    try:
        default_cfg = load_yaml(dfile) if dfile.is_file() else None
    except Exception as error:
        default_cfg = None
        problems.append(f"{dfile} doesn't parse: {error}")
    if default_cfg is None and not problems:
        problems.append(f"no {dfile}")
    if default_cfg is not None:
        host = overlay(default_cfg, managed)
        if get_leaf(host, "kanban.dispatch_in_gateway", "<unset>") is not True:
            problems.append(f"kanban.dispatch_in_gateway is {get_leaf(host, 'kanban.dispatch_in_gateway', '<unset>')!r} in {dfile}, want True")
        if get_leaf(host, "kanban.review_dispatch", "<unset>") is not True:
            problems.append(f"kanban.review_dispatch is {get_leaf(host, 'kanban.review_dispatch', '<unset>')!r} for the host, want True")
        names = dispatch_list(get_leaf(host, "kanban.dispatch_profiles"))
        if not hand or hand not in names:
            problems.append(f"kanban.dispatch_profiles is {names!r} in {dfile}, want it to name {hand!r}")
    env = (plist.get("EnvironmentVariables") or {}) if plist else {}
    flag = str(env.get("HERMES_KANBAN_DISPATCH_IN_GATEWAY", "")).strip().lower()
    if flag in {"0", "false", "no", "off"}:
        problems.append(f"the launcher sets HERMES_KANBAN_DISPATCH_IN_GATEWAY={flag}, which turns the dispatcher off")
    add("dispatcher", not problems,
        f"the host gateway dispatches, and may claim {hand}'s cards" if not problems else "; ".join(problems))

    # 15. The crew's tmux session is open in the bots' logged-in macOS account, and Claude Code in it
    #     is logged in to claude.ai. A hand runs Claude Code only through the claude_code tool, which
    #     runs it there: a `claude -p` from the bot's own terminal runs under the LaunchDaemon, can't
    #     read the keychain and isn't logged in, and the token in .env doesn't reach it.
    try:
        ok, detail = crew()
    except Exception as error:
        ok, detail = False, f"the crew session check failed: {error}"
    add("crew_session", ok, detail)

    return results


def report(results: list[Result]) -> str:
    lines = [f"{'ok  ' if r.ok else 'MISS'} {r.check}: {r.detail}" for r in results]
    misses = sum(not r.ok for r in results)
    lines.append(f"lock-check: {len(results) - misses} ok, {misses} miss" + ("" if misses == 1 else "es"))
    return "\n".join(lines)


# -- The command ----------------------------------------------------------------------------


def add_arguments(parser) -> None:
    parser.add_argument("--hand", default=None, help="the hand to check (default: read from skills.auto_load)")
    parser.add_argument("--release", default=setup_bot.DEFAULT_RELEASE, help="release folder")
    parser.add_argument("--managed-dir", default=None,
                        help=f"managed-scope folder (default: $HERMES_MANAGED_DIR, else {setup_bot.DEFAULT_MANAGED_DIR})")
    parser.add_argument("--launcher", default=None, help="LaunchDaemon plist (default: the one setup-bot prints)")
    parser.add_argument("--default-home", default=None,
                        help="the default profile's home, where the host gateway's dispatcher keys live "
                             "(default: the folder that holds profiles/)")


def run(args, home: Path) -> int:
    managed_dir = args.managed_dir or os.environ.get("HERMES_MANAGED_DIR") or setup_bot.DEFAULT_MANAGED_DIR
    profile = load_yaml(Path(home) / "config.yaml")
    hand = args.hand or hand_from(profile)
    launcher = args.launcher or setup_bot.launcher_path()
    bot = Bot(
        home=Path(home),
        release=Path(args.release),
        managed_dir=Path(managed_dir),
        launcher=Path(launcher),
        hand=hand,
        default_home=Path(args.default_home) if getattr(args, "default_home", None) else None,
    )
    results = run_checks(bot, status=curator_status, owner=owner_uid, crew=crew_status)
    print(report(results))
    return 0 if all(r.ok for r in results) else 1
