---
doc: paper
house_style: true
---

# What to trust

[Paper](https://paper.design) is a canvas design app where every element is real HTML and CSS. The `paper` MCP (`mcp__plugin_paper-desktop_paper__*`) lets an agent read and write those files.

The pages in this folder are **quick notes, not the source of truth**, on behaviour the tool schemas leave unsaid. Paper ships fast, so any of it may be stale. A repo that keeps its own Paper notes overrides them, because that file holds the traps already found in that repo.

Highest first:

1. **The tool schemas in your session** decide what you can call. The published reference lags the shipped tools, so a tool missing from the docs may still exist, and the reverse holds too.
2. **`get_guide({ topic: "paper-mcp-instructions" })`** is Paper's own instructions for behaviour. [build](build.md) wins over it, and over the `write_jsx` schema, where either says to write small. Skip the guide, as [session](session.md) says.
3. **Official docs:** [Paper docs](https://paper.design/docs), [MCP reference](https://paper.design/docs/mcp), [tokens](https://paper.design/docs/tokens), [paste](https://paper.design/docs/paste), [vector](https://paper.design/docs/svg). Check them before trusting a workaround here, and **before believing a tool exists**, because a note naming a tool is no evidence it shipped. Where a note here contradicts them, the docs win.
4. **These notes.**

## Keep the notes current

These pages install from the skill suite, so an edit made in a repo that uses them is deleted by the next update. Send a fresh trap to the suite as a change to these pages, written as a general rule, and record it in that repo's own notes meanwhile. When Paper fixes a trap, delete its entry, because a stale workaround makes the next agent work around a problem that's gone.
