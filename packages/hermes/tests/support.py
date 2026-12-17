"""Shared set-up for the plugin's unit tests.

Run from the repo root:
  uv run --no-project --with 'ruamel.yaml==0.18.16' python -m unittest discover -s packages/hermes/tests -v

The plugin reads and writes YAML with Hermes' own `hermes_yaml`, so the tests put the
Hermes checkout on the path (HERMES_AGENT_DIR, default ~/.hermes/hermes-agent).
"""

from __future__ import annotations

import os
import stat
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(REPO / "packages" / "hermes"))
try:
    import hermes_yaml  # noqa: F401
except ImportError:
    sys.path.append(os.path.expanduser(os.environ.get("HERMES_AGENT_DIR", "~/.hermes/hermes-agent")))

from plugin import lock_check, setup_bot  # noqa: E402

__all__ = ["REPO", "lock_check", "setup_bot", "write_skill", "make_writable", "make_readonly"]


def write_skill(root: Path, hand: str, name: str, metadata: dict | None = None) -> Path:
    folder = root / "skills" / hand / name
    folder.mkdir(parents=True, exist_ok=True)
    lines = ["---", f"name: {name}", "description: >-", f"  The {name} skill.", "metadata:", "  suite: captain-phil", f"  hand: {hand}"]
    for key, value in (metadata or {}).items():
        lines.append(f"  {key}: {value}")
    lines += ["---", "", f"# {name}", ""]
    (folder / "SKILL.md").write_text("\n".join(lines), encoding="utf-8")
    return folder


def make_readonly(path: Path) -> None:
    """Strip write bits all the way down, as `chmod -R a-w` would."""
    for dirpath, dirs, files in os.walk(path, topdown=False):
        for name in files:
            p = Path(dirpath) / name
            p.chmod(p.stat().st_mode & ~(stat.S_IWUSR | stat.S_IWGRP | stat.S_IWOTH))
        Path(dirpath).chmod(Path(dirpath).stat().st_mode & ~(stat.S_IWUSR | stat.S_IWGRP | stat.S_IWOTH))


def make_writable(path: Path) -> None:
    for dirpath, dirs, files in os.walk(path):
        Path(dirpath).chmod(Path(dirpath).stat().st_mode | stat.S_IWUSR)
        for name in dirs + files:
            p = Path(dirpath) / name
            if not p.is_symlink():
                p.chmod(p.stat().st_mode | stat.S_IWUSR)
