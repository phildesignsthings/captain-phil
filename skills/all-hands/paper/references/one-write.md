---
house_style: true
---

# A page in one write

A worked example of `SKILL.md` § 4: a review page with a lo-fi phone Settings screen, two sticky notes beside it and a summary, written in one Paper call and checked against Paper Desktop. Built the old way, with an artboard and a small write per group and a screenshot after each, the same kind of page took about forty calls in a test run.

The file is open, from section 1. `get_basic_info` gave the page's `rootNodeId`, here `root_node_Pa1`. The page doesn't have to be the active one: the write lands on an inactive page too, because every frame is absolute with a fixed height. The numbers come from section 5's table.

## 1. Write the page

The `jsx` is a short script: the `const`s first, then ONE JSX fragment as the last statement, as below. Never wrap the fragment in an IIFE (`(() => { … return <>…</>; })()`) or in a `{ … }` expression, because Paper rejects both.

Every top-level frame becomes its own artboard, placed by its own `left` and `top`. Give each one a fixed height: Paper can't measure a `fit-content` frame on a page nobody is viewing, so it moves the frames it can't place to an empty spot and says so in the call's `note`. Set the notes to `fit-content` afterwards, in one `update_styles`, if their text needs it. Rows and notes come from data arrays. Every slot that has to line up across rows gets a fixed width and `flexShrink: 0`, and the label takes `minWidth: 0`, per `references/paper.md` § Gotchas.

```jsx
// write_jsx({ fileId, targetNodeId: "root_node_Pa1", mode: "insert-children", jsx: <the code below> })
const rows = [
  ["Account", "you@example.com"], ["Notifications", "On"], ["Appearance", "Light"],
  ["Language", "English"], ["Privacy", "Standard"], ["Storage", "2.1 GB"],
];
const notes = [
  ["GAP G1", "Values don't line up", "The value column drifts with label length."],
  ["CHANGED C1", "Sign out moved down", "It sits at the foot, away from the rows."],
];
const note = { position: 'absolute', width: 280, height: 160, padding: 16, borderRadius: 8, border: '1px solid #000', display: 'flex', flexDirection: 'column', gap: 6 };
<>
  <div layer-name="Summary" style={{ ...note, left: 0, top: 0, backgroundColor: '#FFFFFF' }}>
    <p style={{ fontSize: 14, fontWeight: 700 }}>1. Ship this layout? a) yes b) fix G1 first</p>
  </div>
  <div layer-name="A1 Settings" style={{ position: 'absolute', left: 0, top: 316, width: 390, height: 844, display: 'flex', flexDirection: 'column', padding: 24, gap: 24, backgroundColor: '#FAFAFA', borderRadius: 24, border: '2px solid #000' }}>
    <p layer-name="Title" style={{ fontSize: 28, lineHeight: '34px', fontWeight: 600 }}>Settings</p>
    <div layer-name="Rows" style={{ display: 'flex', flexDirection: 'column' }}>
      {rows.map(([label, value]) => (
        <div layer-name={'Row · ' + label} style={{ display: 'flex', alignItems: 'center', gap: 12, height: 52, borderBottom: '1px solid #E5E5E5' }}>
          <div layer-name="Icon" style={{ width: 20, height: 20, flexShrink: 0, borderRadius: 4, backgroundColor: '#D4D4D4' }} />
          <p style={{ flexGrow: 1, flexBasis: 0, minWidth: 0, fontSize: 16, lineHeight: '20px' }}>{label}</p>
          <p style={{ width: 140, flexShrink: 0, textAlign: 'right', fontSize: 14, lineHeight: '20px', color: '#737373' }}>{value}</p>
          <p layer-name="Chevron" style={{ width: 12, flexShrink: 0, fontSize: 16, color: '#A3A3A3' }}>›</p>
        </div>
      ))}
    </div>
    <div layer-name="Spacer" style={{ flexGrow: 1 }} />
    <div layer-name="Sign out" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: 48, borderRadius: 12, border: '2px solid #000' }}>
      <p style={{ fontSize: 16, fontWeight: 600 }}>Sign out</p>
    </div>
  </div>
  {notes.map(([id, headline, why], i) => (
    <div layer-name={'Note · ' + id + ' — ' + headline} style={{ ...note, left: 470, top: 316 + i * 200, backgroundColor: id.startsWith('GAP') ? '#FFE4E1' : '#E1F5E4' }}>
      <p style={{ fontSize: 12, fontWeight: 700 }}>{id}</p>
      <p style={{ fontSize: 16, fontWeight: 600 }}>{headline}</p>
      <p style={{ fontSize: 14 }}>{why}</p>
    </div>
  ))}
</>
```

The call returns every node's ID beside its layer name (`A1 Settings`, `Row · Storage`, `Note · GAP G1 — Values don't line up`), so nothing needs reading back.

## 2. Look once, fix once

1. `get_screenshot({ fileId, nodeId: <the ID of A1 Settings> })` at 1x, on the board, never on `root_node_Pa1`: `get_screenshot` refuses a page's root node. Trace a line down the icons and the values: the fixed slots hold them in lanes. The notes and the summary are plain text and need no shot of their own.
2. If something's off, fix all of it in one call. A wrong row is a `write_jsx` in `replace` mode on that row's ID. Spacing on several nodes is one `update_styles` whose list holds every node.
3. `finish_working_on_nodes({ fileId })`.

That's three calls for the page, after the orientation in section 1.
