"""Captain Phil's Hermes plugin for the hand bots.

It adds five terminal commands, three tools and one hook (docs: user-guide/features/plugins,
"What plugins can do"; developer-guide/plugins, "Register CLI commands"):

  hermes captain-phil setup-bot <hand>   write a hand bot's config from its driver
  hermes captain-phil lock-check         prove the bot is locked and the crew session logged in;
                                         non-zero on any miss
  hermes captain-phil review-lane-selftest
                                         walk one planted card through the review lane on a
                                         throwaway board; non-zero on any miss
  hermes captain-phil crew-report        the crew's usage per hand and day, and with --sample,
                                         one fuel and lanes sample for the day's report
  hermes captain-phil fuel-watch         take a fresh fuel reading in the crew's tmux session, and
                                         print one 🚧 line when the reading is over an hour old
  fuel_left                              a tool: how much of the seat is left, from the fuel meter
  fuel_read                              a tool: a fresh fuel reading, taken in the crew's tmux
                                         session, then what fuel_left returns
  claude_code                            a tool: a headless Claude Code run, in the crew's tmux
                                         session where there is one, so the connectors load

and a pre_tool_call hook that blocks pirate words in commit and pull request text, and blocks a
`claude -p` from the terminal, since a hand runs Claude Code only through claude_code.

The commands exist only under plugins.isolation: in_process, the default; Hermes skips
register_cli_command under `host` (docs: user-guide/features/plugins). A plugin toolset is on
for every platform until the user saves a choice in `hermes tools` (docs: developer-guide/plugins,
"Step 5: Write the registration"), so no tool needs config.
"""

from __future__ import annotations

import sys

from . import claude_run, crew_report, fuel, fuel_watch, hook, lock_check, review_lane, setup_bot


def _hermes_home():
    # The active profile's home (docs: user-guide/profiles, "How it works").
    from hermes_constants import get_hermes_home

    return get_hermes_home()


def _setup_argparse(subparser) -> None:
    subs = subparser.add_subparsers(dest="captain_phil_command")
    setup_bot.add_arguments(subs.add_parser("setup-bot", help="write a hand bot's config from its driver"))
    lock_check.add_arguments(subs.add_parser("lock-check", help="check the bot is locked; exits non-zero on any miss"))
    review_lane.add_arguments(subs.add_parser(
        "review-lane-selftest", help="walk one planted card through the review lane on a throwaway board"))
    crew_report.add_arguments(subs.add_parser("crew-report", help="the crew's usage per hand and day"))
    fuel_watch.add_arguments(subs.add_parser(
        "fuel-watch", help="take a fresh fuel reading, and print one line when the reading is stale"))
    subparser.set_defaults(func=_run)


def _run(args) -> None:
    command = getattr(args, "captain_phil_command", None)
    if command == "setup-bot":
        sys.exit(setup_bot.run(args, _hermes_home()))
    if command == "lock-check":
        sys.exit(lock_check.run(args, _hermes_home()))
    if command == "review-lane-selftest":
        sys.exit(review_lane.run(args))
    if command == "crew-report":
        sys.exit(crew_report.run(args))
    if command == "fuel-watch":
        sys.exit(fuel_watch.run(args))
    print("usage: hermes captain-phil <setup-bot <hand> | lock-check | review-lane-selftest | crew-report | fuel-watch>")
    sys.exit(2)


def register(ctx) -> None:
    ctx.register_cli_command(
        name="captain-phil",
        help="Set up and check Captain Phil hand bots",
        setup_fn=_setup_argparse,
        handler_fn=_run,
    )
    ctx.register_hook("pre_tool_call", hook.pre_tool_call)
    ctx.register_tool(name="fuel_left", toolset="captain-phil", schema=fuel.SCHEMA, handler=fuel.handle)
    ctx.register_tool(name="fuel_read", toolset="captain-phil", schema=fuel_watch.SCHEMA, handler=fuel_watch.handle)
    ctx.register_tool(name="claude_code", toolset="captain-phil", schema=claude_run.SCHEMA, handler=claude_run.handle)
