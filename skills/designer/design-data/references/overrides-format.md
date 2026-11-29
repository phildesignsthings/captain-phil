---
house_style: true
read_when:
  - "A taste piece loads, and the designer's overrides file has to be laid on its rules"
  - "A skill writes a taste call into the overrides file the `taste` slot names"
  - "Somebody asks how an override names the default rule it changes"
---

# The taste overrides file

The default taste is one index, `design-process`, and seven pieces, each a skill holding the rules for some of its headings. The designer's overrides file holds only where their taste differs from the default. The `taste` slot of `captain.json` names it, and `taste-grill` writes it. Nothing reads it when a session opens: each piece lays the entries under its own headings on its rules when the piece loads, and `design-process` takes the entries under a heading no piece holds. Entries under the clarity heading or a motion heading change nothing, as [Laying the overrides on a piece](#laying-the-overrides-on-a-piece) sets out.

## How an entry names its rule

A default rule has no id. It is named by two things, and the pair is unique across the index and the pieces:

1. **Its heading**, the nearest heading above the rule, such as `Copy` or `Density: the onion`.
2. **Its lead**, the bold text the rule opens with, such as `Voice shows in small doses,`.

An entry sits under a `##` heading that repeats the default's heading word for word, and quotes the lead between double quotes. Match a lead ignoring case and the punctuation at its end, so `"Voice shows in small doses"` names the rule whose lead is `Voice shows in small doses,`. A `Keep all.` or a `Drop all.` quotes no lead, and covers every `[style]` rule under its heading.

## The file

The file opens with one title line, then one `##` heading for each default heading the designer has answered, in the order `design-process` lists them under Where each heading lives. A heading appears only once it holds an entry.

```markdown
# Taste overrides

## Density: the onion

- Keep all.

## Copy

- Change "Voice shows in small doses": a dry line on every screen, never a joke.
- Drop "Name a kind by grouping, a header or an icon, never by an inline prefix"
- Add: every number carries its unit.
```

An empty file, or a file holding only the title, has no overrides yet, and the default applies as shipped.

## The four entries

Each entry is one bullet, in the designer's words, never an elaboration of them.

| Entry | Written as | What the merge does |
|---|---|---|
| Keep | `- Keep all.`, or `- Keep "<lead>"` | Nothing. It records that the designer was asked, so nobody asks again |
| Change | `- Change "<lead>": <the designer's rule>` | The designer's rule replaces the named `[style]` rule |
| Drop | `- Drop all.`, or `- Drop "<lead>"` | `Drop all.` stops every `[style]` rule under the heading, and the quoted form stops the one it names. The heading's `[bar]` rules still apply |
| Add | `- Add: <the designer's rule>` | A new `[style]` rule joins that heading, apart from the clarity heading and motion's, where it is set aside |

A heading holding any entry counts as answered. A later answer about the same rule edits its entry in place, so the file holds one live version of each.

## Laying the overrides on a piece

When a piece loads, read the entries in file order, take each one whose heading is one of the piece's own, and apply it to the rule its heading and lead name. Leave the other entries to the skill that holds their heading.

1. **An entry that names a `[bar]` rule is set aside.** Name the rule in one line, and keep the default. The bar never bends.
2. **Every entry under `The one rule: clarity` is set aside, an `Add` included.** The heading holds only `[bar]` rules and takes no style rules. Name each entry in one line, and never join one as a style rule.
3. **An entry under a heading the `motion` skill holds is set aside.** Motion takes no overrides, so its headings are not overrides headings, and `design-process` lists them to tell them apart. Name the entry in one line. It changes nothing, and never starts a new section.
4. **A `Drop all.` stops each `[style]` rule under its heading,** as if each one had its own Drop. It leaves the heading's `[bar]` rules applying, and an `Add` under the same heading still joins it.
5. **An entry whose lead matches no rule under its heading** gets one line naming it. A Change then applies as an Add, under that heading. A Drop or a Keep does nothing.
6. **An entry under any other heading no piece holds** is applied by `design-process`, which lists every piece's headings. An `Add` there starts a new section of style rules, and a Change applies as an Add. A Drop or a Keep gets one line naming it, and does nothing.
7. **A product's design file sets the values a rule uses** after the merge, such as its spacing, colours and timings. It never changes a rule.

## The pre-flight list

The `Before showing anyone anything` section is the list of checks run before work is shown. The designer's entries under that heading change the checks the same way, so a check they add runs beside the default's.
