"""The review lane's self-test: one planted card, run through Hermes' own board code.

  hermes captain-phil review-lane-selftest

It makes a throwaway board, plants one card for a builder, and walks it the way the crew's
cards go (docs: user-guide/features/kanban, the `kanban_request_review` and
`kanban_request_changes` tools, "kanban.review_dispatch"):

  builder -> request_review -> reviewer -> request_changes -> builder -> request_review
  -> reviewer -> complete

Each hop is a real call into Hermes' kanban code: the dispatcher's own tick claims the card and
picks who runs it, with the spawn swapped for a stub that records what it was handed. No model
runs and no worker starts. The assignees are made-up names no profile has, so a live gateway
ticking the same board leaves the card alone. The board is archived at the end. It never touches
another board: it refuses a board that already exists.
"""

from __future__ import annotations

import os
import time
from dataclasses import dataclass

REVIEW_SKILL = "sdlc-review"
BUILDER = "selftest-builder"
REVIEWER = "selftest-reviewer"
REASON = "test_reason_marker: tests/selftest.py:1 the planted check fails"


@dataclass
class Step:
    check: str
    ok: bool
    detail: str


class _Lane:
    def __init__(self, board: str):
        # Hermes' kanban modules, imported only here: this file is loaded by the plugin inside
        # Hermes, and the unit tests never import it.
        from hermes_cli import kanban_db as kb
        from hermes_cli import kanban_db_boards as boards
        from hermes_cli import kanban_db_connect as kbc
        from hermes_cli import kanban_db_dispatch as kbd

        self.kb, self.boards, self.kbd, self.kbc = kb, boards, kbd, kbc
        self.board = board
        self.spawns: list[tuple[str, str, list[str]]] = []
        self.steps: list[Step] = []

    def add(self, check: str, ok: bool, detail: str) -> bool:
        self.steps.append(Step(check, bool(ok), detail))
        return bool(ok)

    def task(self, conn, task_id):
        return self.kb.get_task(conn, task_id)

    def tick(self, conn, want: str) -> tuple[str, list[str]] | None:
        """One dispatcher tick on this board, with the spawn stubbed; returns (assignee, skills)."""
        before = len(self.spawns)

        def stub(task, workspace, *, board=None):
            self.spawns.append((task.id, task.assignee or "", list(task.skills or [])))
            return None

        real = self.kbd._profile_exists_fn
        self.kbd._profile_exists_fn = lambda: (lambda name: name in (BUILDER, REVIEWER))
        try:
            for _ in range(20):
                result = self.kbd.dispatch_once(conn, spawn_fn=stub, board=self.board, reconcile_orphans=False)
                if not getattr(result, "skipped_locked", False):
                    break
                time.sleep(0.5)  # a live gateway is ticking this board; its tick holds the lock
        finally:
            self.kbd._profile_exists_fn = real
        got = self.spawns[before:]
        if len(got) != 1:
            self.add(f"dispatch to {want}", False, f"the tick spawned {len(got)} workers, want 1: {got!r}")
            return None
        return got[0][1], got[0][2]


# A kanban worker's environment pins its own board's paths, and every one of these wins over
# HERMES_KANBAN_BOARD (Hermes 1.0.5, hermes_cli/kanban_db.py kanban_db_path and its siblings), so
# the self-test drops them for its own process before it opens anything.
PINNED_PATHS = ("HERMES_KANBAN_DB", "HERMES_KANBAN_WORKSPACES_ROOT", "HERMES_KANBAN_ATTACHMENTS_ROOT")
REAL_BOARDS = ("default",)  # board_exists() refuses every other board already on the host


def run_selftest(board: str | None = None, kanban_home: str | None = None) -> list[Step]:
    slug = board or f"cp-review-lane-{int(time.time())}"
    saved = {k: os.environ.get(k) for k in (*PINNED_PATHS, "HERMES_KANBAN_BOARD", "HERMES_KANBAN_HOME")}
    for key in PINNED_PATHS:
        os.environ.pop(key, None)
    if kanban_home:
        os.environ["HERMES_KANBAN_HOME"] = kanban_home
    os.environ["HERMES_KANBAN_BOARD"] = slug
    try:
        return _on_throwaway_board(slug)
    finally:
        for key, value in saved.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value


def _on_throwaway_board(slug: str) -> list[Step]:
    lane = _Lane(slug)
    kb, boards, kbd = lane.kb, lane.boards, lane.kbd

    if slug in REAL_BOARDS or kb.board_exists(slug):
        lane.add("board", False, f"board {slug!r} already exists; the self-test only runs on a new throwaway board")
        return lane.steps

    lane.add("review_dispatch", kbd.review_dispatch_enabled(),
             "kanban.review_dispatch is on for this home" if kbd.review_dispatch_enabled()
             else "kanban.review_dispatch is off for this home, so the dispatcher never spawns a reviewer")

    try:
        boards.create_board(slug, name="Captain Phil review-lane self-test")
    except Exception as error:
        lane.add("board", False, f"couldn't make the board {slug!r}: {type(error).__name__}: {error}")
        return lane.steps
    db = kb.kanban_db_path(board=slug)
    lane.add("board", True, f"made the throwaway board {slug!r} at {db}")
    conn = lane.kbc.connect(board=slug)
    try:
        _walk(lane, conn)
    except Exception as error:  # a Hermes API that moved: say where, don't hide it
        lane.add("hermes_api", False, f"{type(error).__name__}: {error}")
    finally:
        conn.close()
        try:
            boards.remove_board(slug, archive=True)
            lane.add("cleanup", True, f"archived the board {slug!r}")
        except Exception as error:
            lane.add("cleanup", False, f"couldn't archive {slug!r}: {error}")
    return lane.steps


def _walk(lane: _Lane, conn) -> None:
    kb = lane.kb
    tid = kb.create_task(conn, title="review-lane self-test", body="A planted card. No work is done on it.",
                         assignee=BUILDER, created_by="captain-phil review-lane-selftest", board=lane.board,
                         initial_status="running")
    t = lane.task(conn, tid)
    if not lane.add("planted", t.status == "ready" and t.assignee == BUILDER,
                    f"card {tid} is {t.status}, assigned to {t.assignee}"):
        return

    def build_round(n: int, reviewer: str | None) -> bool:
        got = lane.tick(conn, BUILDER)
        if got is None:
            return False
        who, skills = got
        if not lane.add(f"build {n}: dispatch", who == BUILDER and REVIEW_SKILL not in skills,
                        f"the dispatcher ran {who} with skills {skills}"):
            return False
        run_id = lane.task(conn, tid).current_run_id
        ok = kb.request_review(conn, tid, summary=f"round {n} handoff", reviewer=reviewer, expected_run_id=run_id)
        t = lane.task(conn, tid)
        return lane.add(f"build {n}: request_review", ok and t.status == "review" and t.assignee == REVIEWER,
                        f"request_review returned {ok}; card is {t.status}, assigned to {t.assignee}"
                        + ("" if reviewer else " (no reviewer named: the last reviewer is remembered)"))

    def review_round(n: int) -> int | None:
        got = lane.tick(conn, REVIEWER)
        if got is None:
            return None
        who, skills = got
        if not lane.add(f"review {n}: dispatch", who == REVIEWER and REVIEW_SKILL in skills,
                        f"the dispatcher ran {who} on the same card with skills {skills}"):
            return None
        return lane.task(conn, tid).current_run_id

    if not build_round(1, REVIEWER):
        return
    run_id = review_round(1)
    if run_id is None:
        return
    ok, back_to = kb.request_changes(conn, tid, reason=REASON, expected_run_id=run_id)
    t = lane.task(conn, tid)
    if not lane.add("review 1: request_changes", ok and back_to == BUILDER and t.status == "ready" and t.assignee == BUILDER,
                    f"request_changes returned ({ok}, {back_to!r}); card is {t.status}, assigned to {t.assignee}"):
        return
    context = kb.build_worker_context(conn, tid)
    lane.add("build 2: sees the findings", "test_reason_marker" in context,
             "the builder's next context carries the reviewer's reason" if "test_reason_marker" in context
             else "the builder's next context doesn't carry the reviewer's reason")
    sent_back = sum(1 for r in kb.list_runs(conn, tid) if (r.outcome or "") == "changes_requested")
    lane.add("round count", sent_back == 1, f"{sent_back} run(s) ended changes_requested, so the next review is round {sent_back + 1}")

    if not build_round(2, None):
        return
    run_id = review_round(2)
    if run_id is None:
        return
    ok = kb.complete_task(conn, tid, summary="PASS: round 2", metadata={"review_outcome": "pass", "round": 2},
                          expected_run_id=run_id)
    t = lane.task(conn, tid)
    lane.add("review 2: complete", ok and t.status == "done", f"complete_task returned {ok}; card is {t.status}")


def report(steps: list[Step]) -> str:
    lines = [f"{'ok  ' if s.ok else 'MISS'} {s.check}: {s.detail}" for s in steps]
    misses = sum(not s.ok for s in steps)
    lines.append(f"review-lane-selftest: {len(steps) - misses} ok, {misses} miss" + ("" if misses == 1 else "es"))
    return "\n".join(lines)


def add_arguments(parser) -> None:
    parser.add_argument("--board", default=None,
                        help="throwaway board slug (default: cp-review-lane-<time>); it must not exist yet")
    parser.add_argument("--kanban-home", default=None,
                        help="a throwaway kanban home (HERMES_KANBAN_HOME) instead of this host's, "
                             "for a run from inside a kanban worker, which may not write the host's boards")


def run(args) -> int:
    steps = run_selftest(getattr(args, "board", None), getattr(args, "kanban_home", None))
    print(report(steps))
    return 0 if steps and all(s.ok for s in steps) else 1
