# Interaction patterns (incl. item rows)

Original design sections: §8. Section numbers (§) keep the original numbering; see the map in `SKILL.md`.

## 8. Interaction patterns

### 8.1 Keyboard-first [L]
- Every action reachable by keyboard; the mouse is the fallback.
- **Single keys** act on the focused *or hovered* item: `C` create, `A` assign, `L` label, `P` priority, `S` status, `I` assign to me, `E` edit, `X` select, `Space` peek, `H` snooze/remind, `⌘⇧.` copy branch name.
- **Sequences** for navigation: `G I` inbox, `G M` my issues, `G T` triage, `O P` open project.
- **List navigation**: `J`/`K` or arrows, `Enter` open, `Esc` back, `Shift`+click / `Shift`+`J/K` range select.
- **`⌘K` command menu**: every command, fuzzy search, context-aware (lists actions for the current selection first). Shows each command's shortcut.
- **`?`** opens the full shortcut sheet, searchable.
- **[ours]** Shortcuts are defined once in a command registry (`id, title, keys, when, run`). The command menu, context menus, tooltips, and the `?` sheet all read from it, so a shortcut can't be shown in one place and not work in another.

### 8.2 Context menus [L]
- Right-click any row gives the same actions as the command menu, each **showing its shortcut**. This is how mouse users learn the keyboard.
- **Submenu safe triangle**: the pointer may move diagonally toward an open submenu without closing it (an invisible clip-path triangle between cursor and submenu). Radix/shadcn menus provide pointer grace; verify it and add the triangle if it falls short.

### 8.3 Views, filters, display [L]
- `F` filter. Filters render as editable chips (`Status is In progress, In review`), combined with AND/OR.
- `Shift V` display options: layout (`⌘B` list ↔ board), grouping, sub-grouping (board swimlanes), ordering (with reverse), show sub-issues, show empty groups, display properties.
- Display changes are **personal by default**. *Set as default* applies them to the workspace; *Reset to default* reverts.
- Manual ordering is **global**: dragging changes the order for everyone.
- Drag between groups sets the target group's property.

### 8.4 Inbox [L]
- Split layout: list left, the notification's entity right, with actions inline.
- Notifications group by entity and lead with the teammate's (or agent's) avatar and the notification type.
- `J/K`, `U` read/unread, `H` snooze (returns at a time or on new activity), `Backspace` delete, `⇧S` unsubscribe.

### 8.5 Feedback and state [ours, following L's speed stance]
- **Optimistic everything**: mutations apply instantly. If the server fails, roll back and show a toast with the reason.
- **Undo** (`⌘Z`) for destructive or bulk actions via toast. Prefer undo over confirmation dialogs; confirm only for irreversible actions (delete label, delete pipeline).
- **No spinners for < 300 ms**. Use skeletons only on first load of a view, sized to final content so nothing shifts.
- Empty states: one line of text, one primary action, and its shortcut. No illustrations in work views.
- Issue composer and inputs never change height unexpectedly [L, a Quality Wednesdays fix].

### 8.6 Cursor and pointer
- [L] The desktop-native feel uses the default arrow cursor, even over links and buttons. Pointer-on-links is a **preference**, not the default.

### 8.7 Item rows: todos, acceptance, input requests [ours, Linear patterns]
Structured issue parts use the **sidebar property-row style**, never form controls or cards. Each interaction reuses an existing Linear pattern:

```
 Todos 3/5                                                    +
 ☑  Write migration                                  ◆ Codex  2h
 ☑  Add Okta provider config                         A        1d
 ◐  Backfill old rows                                ◆ Codex working
 ○  Update runbook

 Acceptance  1 verified · 1 claimed · 1 pending               +
 ✓  Login works with SP-initiated flow               CI ✓   verified
 ◔  Existing sessions stay valid                     ⧉ 2    claimed · Verify
 ○  Audit log records SSO logins                            pending
 ◌  Rate-limit SSO callback                          ◆      proposed
```

| Pattern | Linear analog | Use |
|---|---|---|
| **Indicator click → state menu** | status icon on an issue row | todo state; criterion verify/reject (humans) |
| **Row click → anchored popover** | property chip pickers, milestone edit | edit text, assignee, evidence list, actions |
| **`Space` → peek sheet** | issue peek | criterion history: claims, rejections, CI runs, linked session |
| **Inline step inside the popover** (popover grows a textarea + confirm) | inline confirmations | reject note, waive reason. No separate modal |
| **Dialog** | create issue | only multi-item creation (paste a list → N todos) |

- Row: 32 px, 14 px indicator, `text-ui` text, meta in `text-meta` / `text-fg-tertiary`. Same hover tint and fade as every list row (§7).
- Indicators: todo `○ open · ◐ in progress · ☑ done · ⊘ canceled`; criterion `◌ proposed (dashed) · ○ pending · ◔ claimed (warning) · ✓ verified (success) · ✕ failed (error) · – waived (quaternary)`. Shape differs per state, not just color (§11).
- Agent-originated items show the agent avatar with its badge; proposed criteria render the text in `text-tertiary` until accepted.
- Keyboard, with the row focused (`J/K` move within and across sections): `Enter` popover, `S` state menu (same letter as status everywhere), `Space` peek (criteria), `⌘↑/⌘↓` reorder, `Backspace` delete (with undo toast). Adding: `+` in the section header, or ⌘K "Add todo / Add acceptance criterion"; the new row is an inline input where `Enter` adds another and `Esc` ends.
- **Input needed** is the same row style, pinned first, with a warning indicator. The answer controls (options, approve/reject, reply box) open in the row's popover; the open request also shows as a pill on issue rows and in the right sidebar.
