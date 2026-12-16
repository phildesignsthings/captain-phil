---
house_style: true
---

# Review a build in Claude Code

How Claude Code keeps the build out of the reviewer's files, and how it starts the reviewer. The skill itself stays harness-free; this file, `claude-code-permission-rule.md` and `reviewer-frontmatter.txt` beside it hold the Claude Code specifics.

In Claude Code the build and the review usually run on one person's machine, in sessions that load the same settings. Two things give the review its independence there: a permission rule in the person's own `~/.claude/settings.json` that stops every build session from editing the reviewer's files, and a sub-agent that reads the diff with none of the session's context.

## Step 2: the permission rule

1. Fill in `assets/reviewer-permissions.json` as `claude-code-permission-rule.md` § Filling it in says.
2. Ask before reading, in one line that names the files and the reason, such as: "May I read ~/.claude/settings.json and ~/.claude/agents/reviewer.md, to check the rule that keeps the build out of your test plan is in place?"
3. Where the designer declines, skip the rest of this section: read nothing in `~/.claude`, offer nothing, and write `permission rule: unchecked (you declined the read)` under Didn't test when the report is first written. Step 5 then starts a general-purpose sub-agent, as it does where no agent is installed.
4. After a yes, read `~/.claude/settings.json`. Where its `permissions.deny` holds all three filled rules, go to step 3 of the skill. Each product repo installs its own `review-build` folder, so the first run from a second repo finds that one rule missing and adds it alone.
5. Where any rule is missing, follow `claude-code-permission-rule.md`:
   1. Where `~/.claude/agents/reviewer.md` is missing or differs from its source (the check in § Installing the agent), offer to install the agent first. Where the agent's own rule is among the missing ones, the install goes through. Where that rule is already in place, as on a second repo's first run after a suite update, the install is refused, and `claude-code-permission-rule.md` § The reviewer's own writes prints it for the designer to run.
   2. Show the designer the missing rules, and merge them in after a yes. A no is final for the session: say in one line that the build can edit the reviewer's files, and carry on.

## Installing the agent

The reviewer is a Claude Code agent file at `~/.claude/agents/reviewer.md`, never in the product repo. It is `reviewer-frontmatter.txt` followed by `assets/reviewer.md`, byte for byte. The frontmatter's `tools` line leaves out Edit and Write, so the agent can't change a file through them; the brief's own rule covers Bash.

Install it with two commands, each run on its own, with `<skill dir>` the absolute path of the folder holding the skill's `SKILL.md`:

```bash
mkdir -p ~/.claude/agents
cat <skill dir>/references/harness/reviewer-frontmatter.txt <skill dir>/assets/reviewer.md > ~/.claude/agents/reviewer.md
```

Check an installed agent against its source with `cat <skill dir>/references/harness/reviewer-frontmatter.txt <skill dir>/assets/reviewer.md | cmp -s - ~/.claude/agents/reviewer.md`. Exit 0 means it matches. Exit 1 means it differs, as it does after a suite update changes the brief, and exit 2 means no agent is installed.

The rule covers that file, so an install with the rule in place goes through `claude-code-permission-rule.md` § The reviewer's own writes: try it once, and where it is refused, print the commands for the designer to run.

## Step 5: starting the reviewer

Call the Agent tool with `subagent_type: reviewer` and a `prompt` holding the SHA, the worktree path, the base, the test plan's path and the triggered checklist items. Set `run_in_background: false`, so the call returns only when the reviewer has finished, and its return is the tool result. Left unset, Claude Code 2.1.341 ran a sub-agent in the background.

Where no `reviewer` agent is installed, or the installed one differs from its source after a suite update, offer the install above. Until it is installed, or where the designer declined the read in step 2, call the Agent tool with `subagent_type: general-purpose` instead, and put the body of `assets/reviewer.md` at the top of its `prompt`. Offer no install in that case.

For one reviewer per area, send one Agent call per area, every one in the same message, so they run side by side.
