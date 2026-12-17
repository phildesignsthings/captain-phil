---
house_style: true
---

# Review a build in Hermes

How the reviewer bot keeps the build out of its files, and how it starts the fresh reviewer. The skill itself stays harness-free; this file holds the Hermes specifics. The Hermes docs pages are named in brackets.

## Step 2: the lane and the lock

In Hermes, `review-build` runs in the reviewer bot, the `reviewer` agent. Its lane and its lock give the independence that the permission rule and the agent file give in Claude Code, so step 2 sets nothing up and reads no settings:

- **The lane.** The skill is in the reviewer's lane only, through `skills.external_dirs`. A build runs in the builder bot, another agent with its own config, sessions and lane, which doesn't hold `review-build`. [user-guide/profiles, "What are agents?"] How `setup-bot` writes the lane is in the `reviewer-mode` skill's `references/harness/hermes.md`.
- **The lock.** The release folder that holds every suite skill, this one and its brief included, belongs to an admin user and is read-only to the bots' macOS user, so no tool in any bot can write to it, `execute_code` included. Each suite skill is also locked with `hermes curator lock`, so `skill_manage`, `write_file`, `patch` and `terminal` refuse a write to it with a message the bot understands, and the agent can't unlock it. [user-guide/features/curator, "Locking a skill"]
- **The check.** `hermes -p reviewer captain-phil lock-check` exits 0 only where the lane and the lock are as `setup-bot` wrote them.

What they don't cover: the brain. The test plans and the checklist in `<plans>/tests/` sit outside the release, so they are only as safe as that folder's own file permissions. Step 4's check of that folder for changes nobody committed is what catches a build that edited one.

## Step 5: starting the reviewer

Call `delegate_task` once. The `goal` is the body of `assets/reviewer.md`, read from the installed skill and sent word for word. The `context` holds the SHA, the worktree path, the base, the test plan's path and the triggered checklist items. The child starts with a fresh conversation that knows nothing of this one, the context and the goal are its first message, and only its final answer comes back. [user-guide/features/delegation, "Single Task" and "How Subagent Context Works"]

`delegate_task` refuses a goal that holds a placeholder of more than one word in angle or curly brackets, such as `<test plan path>`. The check is in Hermes's `tools/delegate_tool_tasks.py` and the docs don't mention it. The brief writes each of its placeholders in square brackets or as one word, so it goes through as written. Where the call is refused anyway, stop and say so rather than rewording the brief to get past the check: a reworded brief isn't the one the skill ships.

The child gets the parent's toolsets, and a `delegate_task` call can neither widen nor narrow them: the model can't grant a child a tool the parent lacks. So the child has the file tools and the terminal, and the brief's own rule is what keeps it from editing a file in the repo, where Claude Code's agent file also takes the edit tools away. It can't write memory, ask the person a question or send a message, and it can't write to a suite skill, because of the lock above. [user-guide/features/delegation, "Inherited Tool Access"]

When the parent has a workspace folder, the child's system prompt also carries that folder's project files, such as `AGENTS.md`. Run the review from a workspace that isn't a checkout of the branch under review, so the change's own `AGENTS.md` doesn't reach the reviewer. A kanban card's worker runs in the card's own workspace, a fresh folder by default. [user-guide/features/delegation, "How Subagent Context Works"; user-guide/features/kanban, "Core concepts"]

In the review lane the reviewer runs in the workspace of the hand that did the work, which holds the hand's clone. The hands keep their clone in a subfolder, never at the workspace's top, so the folder the reviewer starts in carries no project files of the change. Where the top of the workspace is a checkout anyway, say so in the report under Didn't test: the reviewer agent saw the change's own project files.

Hermes's `/review` command is a different reviewer: it starts from the session's last ten messages and the skills the session loaded, so it doesn't read the change cold. Step 5 doesn't use it. [user-guide/features/delegation, "The `/review` Command"]

For one reviewer per area, make one `delegate_task` call with a `tasks` list, one entry per area, each with the brief as its `goal` and its area in its `context`. Up to `delegation.max_concurrent_children` run at once, ten by default. [user-guide/features/delegation, "Parallel Batch"; user-guide/configuration, "Delegation"]

## Waiting for it

A review card's worker, in the review lane or not, is a `hermes -p reviewer chat -q` run, and in such a run `delegate_task` waits for the reviewer and returns its answer in the same call. In a chat session the reviewer runs in the background, and its answer arrives later as a new message: end the turn after the call, and start step 6 when it is in. [developer-guide/plugins/index, "Hook reference"; user-guide/features/delegation, the opening section and "Finite chat runs"]

A `hermes chat -q` run may start at most `delegation.oneshot_max_children` sub-agents in total, two by default. On a card, start two reviewers at most: give the rest of the areas to one of them. [user-guide/configuration, "Delegation"; user-guide/features/delegation, "Depth Limit and Nested Orchestration"]

## What the child loads

The child doesn't load the skills that the reviewer bot's own sessions auto-load, such as `reviewer-mode`, and it doesn't need them, because the brief carries the whole method. Hermes builds every `delegate_task` child with `skip_context_files=True` (`agent/subagents/spawn.py`, line 318 in Hermes v1.0.4), and `_auto_load_parts` adds nothing to the system prompt of an agent built that way (`agent/system_prompt.py`, line 340). The docs don't say so; they say only that the child's system prompt carries nothing task-specific. [user-guide/features/delegation, "How Subagent Context Works"] The reviewer bot's smoke run on v1.0.4 matched the source: the parent followed its auto-loaded skills, and the child made no `skill_view` call and followed none of them.
