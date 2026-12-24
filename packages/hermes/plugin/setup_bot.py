"""`hermes captain-phil setup-bot <hand>`: writes one hand bot's config from its driver.

The driver is the release's skills/<hand>/<hand>-mode/SKILL.md. Its `metadata.borrows`
names the other hands' skills the bot may load, and its `metadata.model` names a tier.
From those two fields this module works out every key in the plan's table ("The config
setup-bot writes") and writes them into the profile's own config.yaml.

It never writes the managed-scope file, the LaunchDaemon or the default profile's config.
The first two belong to the admin user, so the bots' user couldn't write them, and a bot
that could would unlock itself. The third holds the host gateway's dispatcher keys, shared
by every bot on the host. It prints all three, in order, for the admin to install, and then
Paper's MCP server entry for the bots' user to add to the profile.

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
# Where the admin moves any skill Hermes seeded into a bot's own skills/ folder.
SEEDED_DIR = "/Users/Shared/captain-phil-seeded"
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

# The rule key Hermes names when it stops a `git push --force-with-lease` (or `--force`, or a
# `+branch` refspec). A hand rebases its own work branch and has to push it back, and kanban workers
# run unattended, so nobody is there to approve it (docs: user-guide/security, "Permanent Allowlist":
# a rule key in command_allowlist is honored on unattended surfaces too). The short `-f` flag has its
# own key and stays gated. On an unattended turn, pushes to main or master, merges and `gh api` writes
# are separate rule keys that the remote-write guard checks one by one (docs: user-guide/security,
# "Remote repository writes with nobody present"). That guard skips a turn a person started, and a
# rule key can't tell one branch from another, so on its own this entry would let a forced push to
# any branch through without a prompt there. FORCE_PUSH_DENY closes that.
FORCE_PUSH_RULE = "git force push (rewrites remote history)"

# Branches no hand rewrites, whoever started the turn.
PROTECTED_BRANCHES = ("main", "master", "staging")


def force_push_deny_rules(branches=PROTECTED_BRANCHES) -> list[str]:
    """approvals.deny globs that refuse a forced push to a protected branch in every session.

    Deny rules run before the allowlist and before any prompt, attended or not (docs:
    user-guide/security, "User-Defined Deny Rules"). The globs cover each spelling the allowlisted
    key opens: `--force*` before or after the branch, a `+` refspec, and `--all` or `--mirror`. The
    branch has to stand alone, after a space, `:`, `+`, `/` or `=` and before a space, `:`, the end,
    or a redirect glued to it (`<`, `>`, `&`, as in `main>/dev/null`), so a work branch whose name
    only contains one (main-nav) still pushes. Hermes splits a command at `;`, `&&`, `|` and
    newlines before matching, but a glued redirect stays in the word. A glob reads the whole
    command, so a compound command that mentions a protected branch anywhere after a forced push
    is refused too, and so is a work branch whose last segment is protected (fix/main) or a push
    option that names one (-o target=main): both err toward refusing. A forced push that names no
    branch, from a checkout of a protected one, isn't caught; the push checklist in
    captain-phil-mode covers it.
    """
    start, end = "[ :+/=]", "[ :<>&]"
    rules = []
    for branch in branches:
        rules += [
            f"git*push*--forc*{start}{branch}",
            f"git*push*--forc*{start}{branch}{end}*",
            f"git*push*{start}{branch}{end}*--forc*",
            f"git*push* +{branch}",
            f"git*push* +{branch}{end}*",
            f"git*push* +*[:/]{branch}",
            f"git*push* +*[:/]{branch}{end}*",
        ]
    for every in ("--all", "--mirror"):
        rules += [f"git*push*--forc*{every}*", f"git*push*{every}*--forc*"]
    return rules


FORCE_PUSH_DENY = force_push_deny_rules()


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


def skills_under(dirs) -> dict[str, Path]:
    """Every skill below the given folders, by name, as Hermes lists external skills."""
    found: dict[str, Path] = {}
    for d in dirs:
        p = Path(os.path.expanduser(os.path.expandvars(str(d))))
        if not p.is_dir():
            continue
        for skill_md in sorted(p.rglob("SKILL.md")):
            found.setdefault(skill_md.parent.name, skill_md.parent)
    return found


# What Hermes itself writes into a profile's skills/ folder. The docs name six
# (user-guide/features/skills, user-guide/features/curator); .usage.json.lock,
# .curator_state and .locks are on every profile Hermes 1.0.3 makes.
HERMES_OWNS_IN_SKILLS = frozenset({
    ".usage.json", ".usage.json.lock", ".bundled_manifest", ".curator_ledger.jsonl",
    ".curator_state", ".hub", ".locks", ".archive", ".curator_backups",
})

# The lock record. `hermes curator lock` writes skills/.usage.json (docs: user-guide/features/curator,
# "Locking a skill") and takes .usage.json.lock around each write. The docs don't name the lock file;
# Hermes' source does (1.0.3, tools/skill_usage.py:99-101, _usage_file_lock). skills/.hub holds hub
# state when there is any (docs: user-guide/features/curator). All three stay with the bots' user, or
# the bot reads no locks. A lock makes the first two; .hub may be missing.
LOCK_RECORD = (".usage.json", ".usage.json.lock", ".hub")
LOCK_RECORD_OPTIONAL = frozenset({".hub"})


def default_home(home: Path) -> Path:
    """The default profile's home: the folder that holds profiles/ (docs: user-guide/profiles)."""
    home = Path(home)
    return home.parent.parent if home.parent.name == "profiles" else home


def dispatch_list(value) -> list[str]:
    """kanban.dispatch_profiles as names; the docs allow a list or a comma-separated string."""
    if isinstance(value, str):
        value = value.split(",")
    if not isinstance(value, list):
        return []
    return [str(v).strip() for v in value if str(v).strip()]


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


# The hands that draw in Paper all day: the designer makes boards, and the reviewer audits them.
PAPER_HANDS = ("designer", "reviewer")


# -- The config -----------------------------------------------------------------------------


def expected_config(release, hand: str, tiers: dict | None = None) -> dict:
    """The plan's table for one bot, as a nested config mapping."""
    release = Path(release)
    driver = read_driver(release, hand)
    owner = skill_hands(release)
    tiers = tiers or load_tiers()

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

    extra: dict = {}
    if hand in PAPER_HANDS:
        # Paper's tools load up front, not behind the tool_search bridge: on a hand that draws,
        # the bridge doubled every Paper call into a tool_call wrapper step (docs:
        # user-guide/features/tool-search, "Configuration": `off` disables it, so every schema
        # loads eagerly).
        extra["tools"] = {"tool_search": {"enabled": "off"}}

    return {
        **extra,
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
            # One gateway per host serves every agent (docs: user-guide/multi-profile-gateways,
            # "No new per-agent gateways"), and its dispatcher reads the default profile's kanban
            # keys, which the admin sheet sets. True here says the same thing to `hermes kanban`
            # run as this bot (docs: user-guide/features/kanban-multi-gateway, "Configuration").
            "dispatch_in_gateway": True,
            # On: a hand ends a card that needs review with kanban_request_review(reviewer=...),
            # and the dispatcher spawns the reviewer on that same card, so nobody has to file a
            # review card. The reviewer's lane carries the suite's own sdlc-review, which the
            # dispatcher force-loads on every review run (docs: user-guide/features/kanban,
            # "kanban.review_dispatch"; Hermes 1.0.5 hermes_cli/kanban_db_dispatch.py:1966).
            "review_dispatch": True,
        },
        # docs: user-guide/features/plugins ("plugins.enabled")
        "plugins": {"enabled": [PLUGIN_NAME]},
        # docs: developer-guide/context-compression-and-caching ("compression.threshold_tokens")
        "compression": {"threshold_tokens": COMPRESSION_THRESHOLD_TOKENS},
        # docs: user-guide/security, "Permanent Allowlist". The managed layer merges leaf by leaf
        # (docs: user-guide/managed-scope, "Precedence") and a list is one leaf, so the managed
        # scope's list replaces the profile's own and no "always" answer can add to it (Hermes
        # hermes_cli/config.py, _deep_merge: a list value replaces, only dicts recurse).
        "command_allowlist": [FORCE_PUSH_RULE],
        # docs: user-guide/security, "User-Defined Deny Rules". The same merge holds this list.
        "approvals": {"deny": FORCE_PUSH_DENY},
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
    "command_allowlist",
    "approvals.deny",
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


HOST_LAUNCHER_LABEL = "com.captain-phil.gateway"


def launcher_label() -> str:
    return HOST_LAUNCHER_LABEL


def launcher_path() -> str:
    return f"/Library/LaunchDaemons/{launcher_label()}.plist"


def launch_daemon(user: str, managed_dir: str, hermes_bin: str | None = None) -> bytes:
    """A LaunchDaemon that runs the one host gateway as the bots' user, with the managed dir set.

    Exactly one gateway per host is the inbound process for every profile: it runs from the
    default profile, and Hermes refuses `hermes -p <hand> gateway run` (docs:
    user-guide/multi-profile-gateways, "No new per-agent gateways"). So there is one launcher
    per host, not one per bot, and it passes no -p. HERMES_MANAGED_DIR must come from the
    launcher, never from .env (docs: user-guide/managed-scope, "Relocating the directory").
    The hermes path is the installer's wrapper (docs: getting-started/installation,
    "Install layout").
    """
    home = f"/Users/{user}"
    hermes_bin = hermes_bin or f"{home}/.local/bin/hermes"
    plist = {
        "Label": launcher_label(),
        "UserName": user,
        "ProgramArguments": [hermes_bin, "gateway", "run"],
        "EnvironmentVariables": {
            "HERMES_MANAGED_DIR": managed_dir,
            "HOME": home,
            "PATH": f"{home}/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
        },
        "WorkingDirectory": home,
        "RunAtLoad": True,
        "KeepAlive": True,
        "StandardOutPath": f"{home}/Library/Logs/captain-phil-gateway.log",
        "StandardErrorPath": f"{home}/Library/Logs/captain-phil-gateway.log",
    }
    return plistlib.dumps(plist)


def dispatch_profiles_with(home: Path, hand: str) -> list[str]:
    """The default profile's kanban.dispatch_profiles with this hand added, order kept."""
    try:
        current = get_leaf(load_yaml(default_home(home) / "config.yaml"), "kanban.dispatch_profiles")
    except SetupError:
        current = None
    names = dispatch_list(current)
    return names if hand in names else [*names, hand]


def seeded_entries(home: Path) -> list[str]:
    """What sits in the profile's skills/ folder that Hermes doesn't write there itself."""
    local = Path(home) / "skills"
    if not local.is_dir():
        return []
    return sorted(p.name for p in local.iterdir() if p.name not in HERMES_OWNS_IN_SKILLS)


def skills_folder_steps(hand: str, user: str, home: Path, expected: dict) -> list[str]:
    local = Path(home) / "skills"
    seeded = seeded_entries(home)
    lines = [
        f"4. The profile's skills folder, {local}, in this order.",
        "   a. Move out what Hermes seeded. `hermes profile create --no-skills` still seeds",
        "      autonomous-ai-agents/hermes-agent. As the admin user:",
    ]
    if seeded:
        lines.append(f"        sudo mkdir -p {SEEDED_DIR}/{hand}")
        lines += [f"        sudo mv {local}/{name} {SEEDED_DIR}/{hand}/" for name in seeded]
    else:
        lines.append(f"        nothing to move: {local} holds nothing Hermes doesn't write there itself")
    lines += [
        "   b. Lock every suite skill, as the bots' user, while the folder is still theirs. The",
        f"      first lock creates {local}/.usage.json and its lock file, and the bots' user can't",
        "      create files in the folder once the admin owns it (docs: user-guide/features/curator,",
        "      \"Locking a skill\"):",
    ]
    lines += [f"        hermes -p {hand} curator lock {name}" for name in sorted(skills_under(get_leaf(expected, "skills.external_dirs", [])))]
    lines += [
        "   c. Give the folder itself to the admin, so no new skill folder can appear in it.",
        "      The folder only, never -R:",
        f"        sudo chown root:wheel {local}",
        f"        sudo chmod 755 {local}",
        "   d. Keep the lock record with the bots' user, so Hermes can read the locks and open",
        "      its lock file (drop .hub from the line if the folder has none):",
        f"        sudo chown -R {user} " + " ".join(f"{local}/{name}" for name in LOCK_RECORD),
        "   e. Check the bot, as the bots' user:",
        f"        hermes -p {hand} captain-phil lock-check",
        "   When a release adds a skill: give the folder back to the bots' user",
        f"   (sudo chown {user} {local}), lock the new skill, then repeat c and d.",
    ]
    return lines


# Paper's MCP server, for every hand (docs: user-guide/features/mcp, "Stdio servers"). A bot's
# Claude Code runs already get it from the Claude user config; this entry gives the bot itself
# Paper's tools. Paper Desktop installs the command at ~/.paper/bin/paper.
PAPER_MCP_NAME = "paper"


def paper_mcp_server(user: str) -> dict:
    return {"command": f"/Users/{user}/.paper/bin/paper", "args": ["mcp"]}


def paper_mcp_steps(hand: str, user: str, home: Path) -> list[str]:
    entry = safe_dump({"mcp_servers": {PAPER_MCP_NAME: paper_mcp_server(user)}}, sort_keys=False, default_flow_style=False)
    return [
        "5. Paper's MCP server, for every hand. As the bots' user, add this entry to",
        f"   {Path(home) / 'config.yaml'}, beside the keys setup-bot wrote. setup-bot only prints it.",
        "   Paper Desktop must be installed for the bots' user, and open when a bot draws",
        "   (docs: user-guide/features/mcp, \"Stdio servers\"):",
        "",
        *[f"     {line}" for line in entry.rstrip().splitlines()],
        "",
        "   Then check it, as the bots' user (docs: reference/cli-commands, \"hermes mcp\"):",
        f"     hermes -p {hand} mcp test {PAPER_MCP_NAME}",
    ]


# The fuel watch, for the first mate's host. The first mate gates every card on the fuel reading,
# and nothing it runs can take one (fuel_watch.py says why), so a no-agent cron job on the default
# profile takes one every 15 minutes in the crew's tmux session and prints one line when the
# reading is stale (docs: user-guide/features/cron, "No-agent mode (script-only jobs)").
FUEL_WATCH_SCRIPT = "captain-phil-fuel-watch.sh"
FUEL_WATCH_EVERY = "every 15m"


def fuel_watch_steps(hand: str, release: str, home: Path) -> list[str]:
    if hand != "first-mate":
        return []
    scripts = default_home(home) / "scripts"
    watch = Path(release) / "packages" / "hermes" / "plugin" / "fuel_watch.py"
    return [
        "",
        "6. The fuel watch, once per host, for the first mate's fuel check. As the bots' user:",
        "   a. The meter's folder, which Claude Code in the crew tmux session must already trust",
        "      (start `claude` there once in that session and accept the trust question):",
        "        mkdir -p ~/fuel",
        f"   b. Save this as {scripts / FUEL_WATCH_SCRIPT}:",
        "        #!/bin/sh",
        f"        exec python3 {watch} watch --feed-file ~/.config/captain-phil/feed.log",
        "   c. Schedule it on the default profile. Its output is the 🚧 line and nothing else, so",
        "      deliver it to the crew's feed where this host has one, or `local` where it doesn't",
        "      (the line also lands in the feed file for a feed that reads it from elsewhere):",
        f"        hermes -p default cron create \"{FUEL_WATCH_EVERY}\" --name captain-phil-fuel-watch \\",
        f"          --no-agent --script {FUEL_WATCH_SCRIPT} --deliver local",
        "   d. Check it once by hand: it takes a reading and prints nothing while the reading is fresh.",
        "        hermes -p default cron run captain-phil-fuel-watch",
    ]


def admin_sheet(hand: str, user: str, release: str, managed_dir: str, expected: dict, home: Path) -> str:
    """Everything the admin user installs by hand, as one printable sheet, in order."""
    plist_path = launcher_path()
    default_config = default_home(home) / "config.yaml"
    return "\n".join(
        [
            "=" * 72,
            "For the admin user to install. setup-bot never writes these itself.",
            f"Each step says who runs it: the admin user, or the bots' user ({user}).",
            "=" * 72,
            "",
            f"1. The release manifest. In {release}, as the admin user:",
            f"   cd {release} && {MANIFEST_COMMAND}",
            "",
            f"2. The managed scope. Save this as {managed_dir}/config.yaml, then",
            f"   chmod -R go-w {managed_dir}",
            "",
            managed_scope_text(expected, managed_dir),
            "3. The host gateway, once per host, not once per bot. One gateway, run from the",
            "   default profile, serves every hand bot, and Hermes refuses a gateway of a bot's own",
            "   (docs: user-guide/multi-profile-gateways, \"No new per-agent gateways\").",
            "   a. Its dispatcher reads the default profile's kanban keys, so set them there,",
            f"      in {default_config}, as the bots' user. dispatch_profiles lists every hand bot",
            "      on this host (docs: user-guide/features/kanban-multi-gateway, \"Configuration\";",
            "      user-guide/features/kanban, \"Shared boards across homes\"):",
            "        hermes -p default config set kanban.dispatch_in_gateway true",
            f"        hermes -p default config set kanban.dispatch_profiles {','.join(dispatch_profiles_with(home, hand))}",
            f"   b. The launcher. Save this as {plist_path} (owner root:wheel, mode 644),",
            f"      then: sudo launchctl bootstrap system {plist_path}",
            "      If another bot's setup already installed it, it is this same file: leave it, and",
            "      restart it so the dispatcher reads the new list:",
            f"        sudo launchctl kickstart -k system/{launcher_label()}",
            "",
            launch_daemon(user, managed_dir).decode("utf-8"),
            *skills_folder_steps(hand, user, home, expected),
            "",
            *paper_mcp_steps(hand, user, home),
            *fuel_watch_steps(hand, release, home),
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
    parser.add_argument("--dry-run", action="store_true", help="print the config without writing it")


def run(args, home: Path) -> int:
    hand = args.hand
    try:
        expected = expected_config(args.release, hand)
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
    print(admin_sheet(hand, user, args.release, args.managed_dir, expected, Path(home)))
    return 0
