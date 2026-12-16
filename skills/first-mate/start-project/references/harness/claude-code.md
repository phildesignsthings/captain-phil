---
house_style: true
---

# Start a project in Claude Code

How Claude Code answers step 4's Impeccable check. The skill itself stays harness-free; this file holds the Claude Code specifics.

## Is Impeccable installed?

Impeccable is a Claude Code plugin, so one call answers it:

```bash
ls ~/.claude/plugins/*/impeccable* 2>/dev/null
```

Any output means it's installed, and the route hands off to `/impeccable init`. No output means it isn't, and the manual route is the one to offer.
