---
house_style: true
read_when:
  - "A consuming repo is being wired to the suite for the first time"
  - "A skill reports a slot as unanswered and offers to write the answer"
  - "A slot has to be added, renamed or retired"
  - "A skill's `compatibility` line has to be written"
---

# The host file

A portable skill never names a host repo's paths. Each consuming repo answers a fixed questionnaire once, in a host file kept in the designer's brain repo, and every skill reads its answers by slot.

## Where it lives

The file sits in the designer's brain, at the path the repo's `products` entry in `captain.json` gives as its `host`, such as `hosts/<repo>.json`. A skill finds it through [the lookup](../captain/lookup.md): it finds the brain, picks the entry whose `path` holds the working directory, and reads the file that entry's `host` names. A skill invoked from a subfolder matches the same entry, so it reads the same answers as one invoked from the root. A monorepo carries one entry at its root and answers `dev.cwd` and `checks.cwd` with the package that runs.

A host file kept in the repo at `.agents/host.json` still works as a fallback. The fallback will be removed in a future release; see the roadmap: https://github.com/phildesignsthings/captain-phil/projects. A skill walks up from the working directory to the repo's git root for it, and prints a warning naming `captain.json`. [Migrating from the in-repo host file](../captain/README.md#migrating-from-the-in-repo-host-file) moves it into the brain.

Fill it by fetching a template into the brain and editing it. The templates live beside the skills in captain-phil rather than inside them, so an install does not put them in the consuming repo. Run this from the brain's root, with `NAME` set to the product repo's name. It downloads to a temporary file and moves it into place only when the fetch succeeds, so a failed or interrupted fetch leaves no file behind, and it refuses to overwrite an existing host file:

```bash
(set -o pipefail; f="hosts/${NAME:?set NAME to the repo name}.json"; t="$f.$$"; trap 'rm -f "$t"' EXIT INT TERM; mkdir -p hosts && gh api "repos/phildesignsthings/captain-phil/contents/host/templates/minimal.json" \
  --jq .content | base64 -d > "$t" && [ -s "$t" ] && ln "$t" "$f")
```

`host/templates/` carries three filled starting points: `minimal`, `react-web` and `react-native-expo`. Each one declares the template it came from in its `template` field, so a suite update can tell what a repo started from.

`minimal` leaves every `checks` leaf absent on purpose. It is the template for a repo that matches none of the others, so any command it named would be a guess, and a guessed command is worse than an absent one. Absent sends the skill to its fallback and makes it offer to write the real answer, where a wrong `cmd` fails the run. The other two name commands that hold for their stack.

`react-native-expo` leaves `dev.url` absent for the same reason. On native the slot is the app's deep-link base, and every Expo app declares its own scheme, so any value the template shipped would be a placeholder that opens nothing. Absent sends `verify-ui` to the app's config for the real scheme, and it offers to record what it finds. A `null` there would say the app takes no deep links.

## The three-state rule

Every slot has three states, and the difference between the second and the third is the whole point of the file.

| State | What it means | What the skill does |
|---|---|---|
| Present, carrying a value | The repo answered | Use it. Never guess over an answer. |
| Present, set to `null` | The repo has none of that thing | Skip the step, say so in one line, and never ask. |
| Absent, or no host file at all | Nobody answered | Run the skill's `compatibility` fallback, then offer to write the answer into the host file in the brain. |

A `null` is an answer. A skill that asks about a `null` slot is broken, because the repo already said it has none — and being asked the same question every session is how a suite gets uninstalled.

## The schema

`host/host.schema.json` is JSON Schema draft-07, and every slot's meaning is its `description` field. Read the schema for the definition of a slot; read the table under *The groups* for who consumes it.

Three rules the schema enforces:

- Every group sets `additionalProperties: false`, so a misspelled slot fails validation rather than reading as absent.
- Every leaf accepts `null` alongside its type, so a repo can answer "we have none".
- Every group is optional, so a repo answers what it knows and leaves the rest absent.

**The schema does not travel with the host file, and a skill that writes a slot back has to carry the shape itself.** A template's `$schema` is a relative path valid inside this repo and nowhere else: a designer copies the template into the brain, the path resolves to nothing, and nothing tells an editor or an agent what a value has to look like. Two slots hold structured values rather than strings — `records.design` and every entry under `checks` — so a skill that appends to one prints the shape in its own body. Driven without that, an agent wrote `records.design` as a list of paths, which the schema types as objects, and nothing in the consuming repo said otherwise.

The file is JSON rather than YAML or markdown for two reasons. Scripts parse it with the standard library and no dependency — `wrap-gate/scripts/check-baseline.mjs` reads `checks` and writes baselines back under `--record`. A guard validates it against a schema.

## The groups

Every slot below names the skills that read it. A slot no skill reads is a slot to delete.

| Slot | Read by |
|---|---|
| `dev.cwd`, `dev.start`, `dev.url` | `verify-ui`, `decision-request`, `wrap-gate`, `add-primitive`, `new-surface`, `receive-prototype` |
| `dev.platform` | `verify-ui`, `wrap-gate`, `decision-request`, `new-screen`, `new-surface`, `receive-prototype`, `record-design`, `add-primitive`, `open-pr`, `ingest-theme`, `paper` |
| `checks.cwd`, `checks.typecheck`, `checks.lint`, `checks.test` | `wrap-gate`, `clean-done`, `open-pr` |
| `checks.format` | `wrap-gate`, `clean-done`, `open-pr`, `tidy-comments` |
| `checks.guard` | `wrap-gate`, `write-doc`, `freeze-memory`, `ingest-theme` |
| `git.trunk`, `git.release` | `open-pr`, `start-project` |
| `git.doc` | `open-pr`, `start-project` |
| `docs.root` | `write-doc`, `drift-check` |
| `docs.index` | `write-doc` |
| `docs.glossary` | `write-doc` |
| `docs.gotchas` | `new-screen`, `record-design`, `audit-design` |
| `docs.local` | `paper`, `write-doc`, `workflow-reflection` |
| `docs.retired` | `write-doc`, `freeze-memory` |
| `records.product` | `audit-design`, `ingest-theme`, `start-project` |
| `records.scope` | `drift-check` |
| `records.productTemplate` | `start-project` |
| `records.design` | `record-design`, `paper`, `receive-prototype` |
| `records.designDoc` | `record-design` |
| `records.driftWatch` | `record-design` |
| `memory.root`, `memory.archive`, `memory.doc` | `write-doc`, `freeze-memory` |
| `memory.gloss` | `write-doc` |
| `memory.connectors` | `new-surface`, `start-project`, `drift-check` |
| `issues.tracker` | `start-project`, `plan-it`, `freeze-memory` |
| `issues.ladder` | `open-pr`, `new-surface`, `start-project` |
| `issues.retired` | `new-surface`, `start-project` |
| `issues.ask` | None. It stays so a host file that sets it still validates. The slot will be removed in a future release; see the roadmap: https://github.com/phildesignsthings/captain-phil/projects |
| `issues.doc` | `open-pr`, `new-surface`, `start-project` |
| `verify.mcp` | `verify-ui`, `wrap-gate`, `decision-request`, `add-primitive` |
| `verify.probes`, `verify.agent` | `verify-ui`, `record-design` |
| `verify.doc` | `verify-ui`, `open-pr` |
| `theme.dir`, `theme.registry`, `theme.contract`, `theme.generator` | `ingest-theme`, `new-surface` |
| `theme.doc` | `ingest-theme`, `record-design`, `paper` |
| `components.dir`, `components.install` | `add-primitive`, `new-screen` |
| `components.registry` | `add-primitive`, `paper` |
| `components.showcase` | `add-primitive`, `ingest-theme`, `paper` |
| `components.doc` | `add-primitive`, `paper` |
| `surfaces.root` | `new-surface`, `new-screen`, `record-design`, `drift-check` |
| `surfaces.unit`, `surfaces.route` | `new-surface`, `new-screen`, `record-design` |
| `surfaces.doc` | `new-surface`, `record-design` |
| `surfaces.compositionDoc` | `new-screen` |
| `surfaces.limits` | `new-screen`, `new-surface` |
| `surfaces.harnessMarkers` | `receive-prototype`, `new-surface`, `drift-check` |
| `surfaces.seam`, `surfaces.receiveDoc` | `receive-prototype`, `new-surface` |

## How a skill declares what it reads

A skill that reads any slot carries two frontmatter fields. `compatibility` states the fallback in prose a human reads; `metadata.host` lists the slots a machine can check.

```yaml
compatibility: >-
  Reads dev.start, dev.url, verify.mcp and verify.probes from the host file found through
  captain.json (references/captain-lookup.md), falling back to .agents/host.json. Without
  verify.probes, every number is reported as looked at rather than measured.
metadata:
  suite: captain-phil
  host: [dev.start, dev.url, verify.mcp, verify.probes]
  captain: [products]
```

The guard ties the three together: every `` `group.slot` `` written in a skill's body must exist in the schema and appear in that skill's `metadata.host`, and a skill declaring any slot must carry a `compatibility` line. A skill whose body reads a slot its frontmatter does not declare is a skill whose fallback nobody wrote.

## Adding a slot

1. Add the leaf to `host/host.schema.json` under its group, accepting `null` alongside its type.
2. Write its `description` as the definition a reader arrives wanting, rather than a restatement of its name.
3. Add its row to *The groups*, naming every skill that reads it.
4. Add the slot to each of those skills' `metadata.host`, and state the fallback in `compatibility`.
5. Fill the slot in all three templates, using `null` where the template's repo kind has none.
6. Run `npm run guard`, which fails on a slot the schema does not know and on a template that does not validate.

Adding a group follows the same six steps and one more: set `additionalProperties: false` on it, so the next misspelling fails loudly.

## The generic-versus-host test

Apply this to every sentence in a portable skill: would the rule hold in a repo that shares none of this one's files?

- **Yes** — bundle it in the skill's own `references/` folder, and the skill reads it off disk.
- **No** — cite the host file by slot, and state what happens when the slot is `null` or absent.

The test decides where a rule lives, and the guard enforces the consequence: a skill body outside `references/` that names a specific repo's path fails `checkNoHostPaths`.
