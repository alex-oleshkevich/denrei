# Layout

Original design sections: §2. Section numbers (§) keep the original numbering; see the map in `SKILL.md`.

## 2. Layout

### 2.1 App shell: the inverted L
[L] The global chrome is an inverted L: the sidebar plus the top bar, framing a main view they control.

```
┌──────────────┬──────────────────────────────────────────────────────────┐
│ Workspace ▾  │  Breadcrumb / view title          [view tabs]   actions ⋯ │ ← view header (level 1)
│ ⌕ Search  ✎  ├──────────────────────────────────────────────────────────┤
│              │  Filter ▾   chips…                      Display ▾        │ ← filter/display bar (level 2)
│ Inbox     3  ├──────────────────────────────────────────────────────────┤
│ My issues    │                                                ┌────────┤
│              │   main content: list / board / doc / inbox    │ side   │
│ Projects     │                                                │ panel  │
│  ▸ MOB       │                                                │ (props)│
│    Issues    │                                                │        │
│    Epics     │                                                │        │
│    Releases  │                                                └────────┤
│    Pages     │                                                          │
│ Agents       │                                                          │
└──────────────┴──────────────────────────────────────────────────────────┘
  dimmer surface      primary surface (content wins)
```

- **Sidebar** [ours, following L]: 248–276 px (`w-sidebar`), resizable and collapsible (`[`). It uses a darker/dimmer tonal level than content, 32 px item height, 14–16 px icons, and a count badge only where it matters (Inbox).
- **View header**: title/breadcrumb on the left, view tabs (Active / Backlog / All / saved views) in the middle, actions on the right **in a fixed order** [ours]: favorite · subscribe · copy link · overflow `⋯`.
- **Filter/display bar**: filter chips on the left, `Display` button on the right. Shown only on views that support them.
- **Side panel**: issue/epic/page/loop/session properties on the right, 308–344 px, no divider, collapsible (`SplitView`).
- **Layouts** [L]: list, board, split (list + detail, used by Inbox), full page. **Peek** (`Space`) opens an issue over the list without navigating away.
- Navigation controls (back/forward, tabs) must work identically in a browser and a desktop shell [L]. Never depend on native window chrome.

### 2.2 Density
- Rows are single-line: `ID · status icon · title ……… labels · component · release · assignee/agent · date`. Properties hidden by Display options take no space.
- Group headers are sticky [L] and show a count; click toggles count ↔ estimate sum.
- Every list row has a divider below it (`ListRow`); rows inside a document (relations, sub-issues) use the `inset` variant instead.
- No card shadows inside lists. Boards use tonal cards with a 1 px soft border.
