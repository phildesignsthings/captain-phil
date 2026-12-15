"""`hermes captain-phil setup-bot <hand>`: writes one hand bot's config from its driver.

The driver is the release's skills/<hand>/<hand>-mode/SKILL.md. Its `metadata.borrows`
names the other hands' skills the bot may load, and its `metadata.model` names a tier.
From those two fields this module works out every key in the plan's table ("The config
setup-bot writes") and writes them into the profile's own config.yaml.

It never writes the managed-scope file or the LaunchDaemon. Both belong to the admin
user, so the bots' user couldn't write them, and a bot that could would unlock itself.
It prints them for the admin to install.

Every Hermes key and command used here is in the Hermes 1.0 docs; the page is named
beside each one.
"""

from __future__ import annotations

import getpass
import json
import os
import plistlib
from pathlib import Path

from hermes_yaml import safe_dump, safe_load  # Hermes' own YAML reader and writer (docs: developer-guide/plugins); Hermes ships no PyYAML.

DEFAULT_RELEASE = "/Users/Shared/captain-phil"
DEFAULT_MANAGED_DIR = "/Users/Shared/captain-phil-policy"
PLUGIN_NAME = "captain-phil"
ALL_HANDS = "all-hands"
INDEX_SKILL = "captain-phil-mode"
COMPRESSION_THRESHOLD_TOKENS = 400000  # Phil, Dec 14: Anthropic's suggested ceiling for 1M models.

# The one home of the release manifest command. The admin runs it in the release folder after
# each install; lock-check reads the file it writes. Tests run this exact string.
MANIFEST_NAME = "skills.sha256"
MANIFEST_COMMAND = (
    "find skills -type f ! -name .DS_Store -print0 | LC_ALL=C sort -z "
    f"| xargs -0 shasum -a 256 > {MANIFEST_NAME}"
)

TIERS_PATH = Path(__file__).resolve().parent / "tiers.json"


class SetupError(Exception):
    """A driver or release problem that stops setup before anything is written."""


# -- Reading the release --------------------------------------------------------------------


def read_frontmatter(path: Path) -> dict:
    text = path.read_text(encoding="utf-8")
    if not text.startswith("---\n"):
        raise SetupError(f"{path} has no frontmatter block")
    end = text.find("\n---\n", 3)
    if end == -1:
        raise SetupError(f"{path} has an unclosed frontmatter block")
    data = safe_load(text[4:end])
    if not isinstance(data, dict):
        raise SetupError(f"{path} frontmatter is not a mapping")
    return data


def skills_root(release: Path) -> Path:
    return Path(release) / "skills"


def hand_dir(release: Path, hand: str) -> Path:
    return skills_root(release) / hand


def skill_hands(release: Path) -> dict[str, str]:
    """Every skill in the release, mapped to the hand folder that holds it."""
    root = skills_root(release)
    if not root.is_dir():
        raise SetupError(f"{root} is not a folder; is {release} a Captain Phil release?")
    found: dict[str, str] = {}
    for hand in sorted(p for p in root.iterdir() if p.is_dir()):
        for skill in sorted(p for p in hand.iterdir() if p.is_dir()):
            if (skill / "SKILL.md").is_file():
                found[skill.name] = hand.name
    return found


def skills_in(folder: Path) -> list[str]:
    folder = Path(folder)
    if not folder.is_dir():
        return []
    return sorted(p.name for p in folder.iterdir() if p.is_dir() and (p / "SKILL.md").is_file())


def read_driver(release: Path, hand: str) -> dict:
    """The driver's borrows and model tier, checked against the release."""
    path = hand_dir(release, hand) / f"{hand}-mode" / "SKILL.md"
    if not path.is_file():
        raise SetupError(f"no driver for the {hand} hand: {path} does not exist")
    meta = read_frontmatter(path).get("metadata") or {}
    borrows = meta.get("borrows") or []
    model = meta.get("model")
    if not isinstance(borrows, list) or not all(isinstance(b, str) for b in borrows):
        raise SetupError(f"{path}: metadata.borrows must be a list of skill names")
    if model not in ("strong", "fast"):
        raise SetupError(f"{path}: metadata.model must be strong or fast, found {model!r}")
    owner = skill_hands(release)
    missing = [b for b in borrows if b not in owner]
    if missing:
        raise SetupError(f"{path} borrows skills the release doesn't have: {', '.join(missing)}")
    return {"path": path, "borrows": borrows, "model": model}


def load_tiers() -> dict:
    return json.loads(TIERS_PATH.read_text(encoding="utf-8"))


# -- The config -----------------------------------------------------------------------------


def expected_config(release, hand: str, owns_dispatcher: bool | None = None, tiers: dict | None = None) -> dict:
    """The plan's table for one bot, as a nested config mapping."""
    release = Path(release)
    driver = read_driver(release, hand)
    owner = skill_hands(release)
    tiers = tiers or load_tiers()
    if owns_dispatcher is None:
        owns_dispatcher = hand == "first-mate"

    borrowed_hands: list[str] = []
    for name in driver["borrows"]:
        h = owner[name]
        if h not in (hand, ALL_HANDS) and h not in borrowed_hands:
            borrowed_hands.append(h)
    lanes = [ALL_HANDS, hand, *borrowed_hands]
    disabled = sorted(
        name
        for h in borrowed_hands
        for name in skills_in(hand_dir(release, h))
        if name not in driver["borrows"]
    )
    model_name = tiers.get(driver["model"])
    if not model_name:
        raise SetupError(f"tiers.json maps no model to the {driver['model']} tier")

    return {
        "model": {
            # docs: user-guide/managed-scope ("model.default"); user-guide/configuring-models
            "provider": tiers["provider"],
            "default": model_name,
        },
        "skills": {
            # docs: user-guide/features/skills, "External Skill Directories"
            "external_dirs": [str(hand_dir(release, h)) for h in lanes],
            # docs: user-guide/features/curator, "How it runs" (skill_view refuses these)
            "disabled": disabled,
            # docs: getting-started/nix-setup, "Auto-loading skills every session"
            "auto_load": [INDEX_SKILL, f"{hand}-mode"],
            # docs: user-guide/features/skills, "Gating agent skill writes"
            "write_approval": True,
            # docs: user-guide/features/skills ("skills.guard_agent_created")
            "guard_agent_created": True,
            # docs: user-guide/features/skills, "Project-Local Skills"
            "project_discovery": False,
            # docs: user-guide/features/hooks, review_signals (0 = off)
            "creation_nudge_interval": 0,
        },
        "memory": {
            # docs: user-guide/features/memory, "Controlling memory writes"
            "write_approval": True,
            # docs: user-guide/features/hooks, review_signals (0 = off)
            "nudge_interval": 0,
        },
        # docs: user-guide/features/hooks, review_signals ("auxiliary.background_review.enabled")
        "auxiliary": {"background_review": {"enabled": False}},
        # docs: user-guide/features/curator, "Configuration"
        "curator": {"enabled": False},
        # docs: reference/toolsets-reference; reference/cli-commands ("agent.disabled_toolsets").
        # code_execution stays on (Phil, Dec 14): only cronjob and a2a are off.
        "agent": {"disabled_toolsets": ["cronjob", "a2a"]},
        "kanban": {
            # docs: user-guide/features/kanban-multi-gateway, "Single-dispatcher posture"
            "dispatch_in_gateway": bool(owns_dispatcher),
            # docs: user-guide/features/kanban-worker-lanes ("kanban.review_dispatch")
            "review_dispatch": False,
        },
        # docs: user-guide/features/plugins ("plugins.enabled")
        "plugins": {"enabled": [PLUGIN_NAME]},
        # docs: developer-guide/context-compression-and-caching ("compression.threshold_tokens")
        "compression": {"threshold_tokens": COMPRESSION_THRESHOLD_TOKENS},
    }


# Keys whose value is the same for every bot. They go in the managed-scope file too, so a
# bot can't change them: Hermes refuses `hermes config set` on a pinned key and the file is
# admin-owned (docs: user-guide/managed-scope, "Precedence", "Seeing what's managed").
SHARED_KEYS = [
    "skills.write_approval",
    "skills.guard_agent_created",
    "skills.project_discovery",
    "skills.creation_nudge_interval",
    "memory.write_approval",
    "memory.nudge_interval",
    "auxiliary.background_review.enabled",
    "curator.enabled",
    "agent.disabled_toolsets",
    "kanban.review_dispatch",
    "plugins.enabled",
    "compression.threshold_tokens",
]


def flatten(tree: dict, prefix: str = "") -> dict:
    """Dotted leaf keys of a nested mapping. Lists are leaves, as the managed scope merges them."""
    out: dict = {}
    for key, value in tree.items():
        dotted = f"{prefix}{key}"
        if isinstance(value, dict) and value:
            out.update(flatten(value, f"{dotted}."))
        else:
            out[dotted] = value
    return out


def get_leaf(tree: dict, dotted: str, default=None):
    node = tree
    for part in dotted.split("."):
        if not isinstance(node, dict) or part not in node:
            return default
        node = node[part]
    return node


def set_leaf(tree: dict, dotted: str, value) -> None:
    parts = dotted.split(".")
    node = tree
    for part in parts[:-1]:
        if not isinstance(node.get(part), dict):
            node[part] = {}
        node = node[part]
    node[parts[-1]] = value


def nest(flat: dict) -> dict:
    tree: dict = {}
    for dotted, value in flat.items():
        set_leaf(tree, dotted, value)
    return tree


def managed_scope(expected: dict) -> dict:
    flat = flatten(expected)
    return nest({k: flat[k] for k in SHARED_KEYS})


def load_yaml(path: Path) -> dict:
    path = Path(path)
    if not path.exists():
        return {}
    data = safe_load(path.read_text(encoding="utf-8")) or {}
    if not isinstance(data, dict):
        raise SetupError(f"{path} is not a YAML mapping")
    return data


def write_profile_config(home: Path, expected: dict) -> Path:
    """Merge the expected keys into the profile's config.yaml, leaf by leaf, and write it."""
    path = Path(home) / "config.yaml"
    config = load_yaml(path)
    for dotted, value in flatten(expected).items():
        set_leaf(config, dotted, value)
    tmp = path.with_name(path.name + ".captain-phil.tmp")
    tmp.write_text(safe_dump(config, sort_keys=False, default_flow_style=False), encoding="utf-8")
    os.replace(tmp, path)
    return path


# -- What the admin installs ----------------------------------------------------------------


def managed_scope_text(expected: dict, managed_dir: str) -> str:
    body = safe_dump(managed_scope(expected), sort_keys=False, default_flow_style=False)
    return (
        f"# {managed_dir}/config.yaml, the hand bots' managed scope.\n"
        "# Install as the admin user; the bots' user must only read it.\n"
        "# docs: user-guide/managed-scope\n" + body
    )


def launcher_label(hand: str) -> str:
    return f"com.captain-phil.{hand}-gateway"


def launcher_path(hand: str) -> str:
    return f"/Library/LaunchDaemons/{launcher_label(hand)}.plist"


def launch_daemon(hand: str, user: str, managed_dir: str, hermes_bin: str | None = None) -> bytes:
    """A LaunchDaemon that runs the hand's gateway as the bots' user, with the managed dir set.

    HERMES_MANAGED_DIR must come from the launcher, never from .env (docs:
    user-guide/managed-scope, "Relocating the directory"). `hermes -p <hand> gateway run`
    runs one agent's gateway in the foreground (docs: user-guide/multi-profile-gateways).
    The hermes path is the installer's wrapper (docs: getting-started/installation,
    "Install layout").
    """
    home = f"/Users/{user}"
    hermes_bin = hermes_bin or f"{home}/.local/bin/hermes"
    plist = {
        "Label": launcher_label(hand),
        "UserName": user,
        "ProgramArguments": [hermes_bin, "-p", hand, "gateway", "run"],
        "EnvironmentVariables": {
            "HERMES_MANAGED_DIR": managed_dir,
            "HOME": home,
            "PATH": f"{home}/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
        },
        "WorkingDirectory": home,
        "RunAtLoad": True,
        "KeepAlive": True,
        "StandardOutPath": f"{home}/Library/Logs/captain-phil-{hand}-gateway.log",
        "StandardErrorPath": f"{home}/Library/Logs/captain-phil-{hand}-gateway.log",
    }
    return plistlib.dumps(plist)


def admin_sheet(hand: str, user: str, release: str, managed_dir: str, expected: dict) -> str:
    """Everything the admin user installs by hand, as one printable sheet."""
    plist_path = launcher_path(hand)
    return "\n".join(
        [
            "=" * 72,
            "For the admin user to install. setup-bot never writes these itself.",
            "=" * 72,
            "",
            f"1. The release manifest. In {release}, as the admin user:",
            f"   cd {release} && {MANIFEST_COMMAND}",
            "",
            f"2. The managed scope. Save this as {managed_dir}/config.yaml, then",
            f"   chmod -R go-w {managed_dir}",
            "",
            managed_scope_text(expected, managed_dir),
            f"3. The launcher. Save this as {plist_path} (owner root:wheel, mode 644),",
            f"   then: sudo launchctl bootstrap system {plist_path}",
            "",
            launch_daemon(hand, user, managed_dir).decode("utf-8"),
        ]
    )


# -- The command ----------------------------------------------------------------------------


def add_arguments(parser) -> None:
    parser.add_argument("hand", help="the hand whose driver to read, such as reviewer")
    parser.add_argument("--release", default=DEFAULT_RELEASE, help=f"release folder (default {DEFAULT_RELEASE})")
    parser.add_argument(
        "--managed-dir", default=DEFAULT_MANAGED_DIR, help=f"managed-scope folder (default {DEFAULT_MANAGED_DIR})"
    )
    parser.add_argument("--bots-user", default=None, help="the bots' macOS user (default: the running user)")
    parser.add_argument(
        "--owns-dispatcher",
        action="store_true",
        help="this bot's gateway owns the kanban dispatcher (the first mate always does)",
    )
    parser.add_argument("--dry-run", action="store_true", help="print the config without writing it")


def run(args, home: Path) -> int:
    hand = args.hand
    owns = True if args.owns_dispatcher else None
    try:
        expected = expected_config(args.release, hand, owns_dispatcher=owns)
    except SetupError as error:
        print(f"setup-bot: {error}")
        return 1
    user = args.bots_user or getpass.getuser()
    print(f"setup-bot: {hand}, from {Path(args.release) / 'skills' / hand / (hand + '-mode') / 'SKILL.md'}")
    for dotted, value in flatten(expected).items():
        print(f"  {dotted} = {json.dumps(value)}")
    if args.dry_run:
        print("setup-bot: dry run, nothing written")
    else:
        path = write_profile_config(home, expected)
        print(f"setup-bot: wrote {path}")
    print()
    print(admin_sheet(hand, user, args.release, args.managed_dir, expected))
    return 0
