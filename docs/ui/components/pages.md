# Per-page component map

Original sections: §3. Section numbers (§) keep the original numbering. The legend and the compatibility rule are in `SKILL.md`.

## 3. Pages

### 3.1 Auth & onboarding
| Need | Source |
|---|---|
| Clerk sign-in / sign-up | `@clerk/react` prebuilt components (themed via appearance vars) |
| No-auth user picker | S `item` + `avatar` |
| Create workspace / first project wizard | D `stepper` + S `field` |
| Onboarding checklist (connect GitHub, invite, install agent) | Dr `onboarding-checklist` |
| Product tour (optional) | D `tour` |
| Invite accept | S `card` + `button` |

### 3.2 Inbox
| Need | Source |
|---|---|
| Split layout (list + detail) | S `resizable` |
| Notification list, grouped by day, read state | Dr `notification-inbox` (as list body, not bell popover) |
| Attention / Other tabs | S `tabs` |
| Snooze picker | S `dropdown-menu` + `calendar` |
| Inline elicitation answer | AI `confirmation` / S `toggle-group` options + `textarea` |
| Agent session summary in detail pane | AI `task` / S `trace` |
| Keyboard nav J/K | ★ (command registry) |

### 3.3 My issues · Project issues (list) · Saved views
| Need | Source |
|---|---|
| Virtualized grouped list with sticky group headers | T `data-table` (TanStack Table + Virtual) with rows themed through CSS variables. Grouping rows ★ on top |
| Filter chips (field / operator / value, AND/OR, URL-synced) | **R `filters`** (Linear-style chips) or T filter builder. **Pick: R `filters`**; T's URL sync pattern is borrowed into TanStack Router search params |
| Display options popover (group, sub-group, order, properties) | ★ build from S `popover`, `select`, `switch`, `toggle-group` |
| Multi-select + floating bulk bar (`X`, Esc clears) | D `action-bar` (alt Dr `bulk-action-bar`). **Pick: D** |
| Saved views switcher (create, rename, duplicate) | Dr `saved-views` |
| View tabs (Active / Backlog / All) | S `tabs` |

### 3.4 Board
| Need | Source |
|---|---|
| Columns, drag cards across groups, swimlanes | **D `kanban`** (Base build, dnd-kit). K `kanban` is primitive-free but D is chosen |
| Card | ★ issue card from S `card` + issue-row parts |

### 3.5 Issue: create modal · full page · peek
| Need | Source |
|---|---|
| Create modal with property chips, "create more" | S `dialog` + ★ property chips |
| Peek panel | S `sheet` (side) |
| Title inline edit | D `editable` |
| Description editor | ★ Tiptap editor (see §3.9) |
| Properties sidebar | S `item` rows + ★ property chips |
| Sub-issues list (sortable) | D `sortable` |
| Relations list | S `item` + `combobox` |
| Activity feed (events + comments + git + agent cards) | D `timeline` (alt R `timeline`). **Pick: D** |
| Comments (threads, reactions, edit) | Dr `comment-thread` as reference; body uses ★ Tiptap (mentions) |
| Reactions | R `emoji-picker` + S `toggle` |
| PR / CI attachment cards | ★ from S `item` + `badge` + D `avatar-group` |
| Environment reach row (`internal ✓ · nightly ✓ · prod ◷`) | ★ |
| Agent session card | **AI `plan`, `task`, `tool`, `queue`, `chain-of-thought`, `confirmation`** on S `trace` / `marker`; stop button S `button` |
| Delegate vs assignee fields | ★ (two property chips) |
| Todo / acceptance / input-needed **item rows** (`docs/ui/design/interaction-patterns.md` §8.7) | S `item` rows + D `sortable` (reorder) + ★ indicator icons |
| Indicator click → state menu | S `dropdown-menu` (same component as the status menu) |
| Row click → anchored editor popover (text, assignee, evidence list, verify/reject/waive with inline note step) | S `popover` + D `editable` + S `combobox` + S `textarea` |
| Criterion peek (evidence + history) | S `sheet` + D `timeline` |
| Input-needed answer controls | S `toggle-group` (options), S `button-group` (approve/reject), S `textarea`; AI `confirmation` as reference |
| Agent thread (collapsed summary → expanded) | S `collapsible` + AI parts above; reply box S `textarea` |

### 3.6 Epics list · Epic page
| Need | Source |
|---|---|
| Epics list with progress | T `data-table` + S `progress` |
| Epic header stats | D `stat` |
| Timeline of epics by dates (optional view) | R `gantt` |
| Breakdown by status category | S `chart` (bar) |

### 3.7 Releases: components · pipelines · release · planner · train · changelog
| Need | Source |
|---|---|
| Components / pipelines list | T `data-table` |
| Continuous pipeline feed (deploys) | D `timeline` |
| Scheduled pipeline stages | D `stepper` (horizontal, read-only) |
| Release detail (issues, notes, links) | T `data-table` + ★ Tiptap notes editor |
| Freeze toggle with confirm | S `switch` + `alert-dialog` |
| **Planner board** (backlog + release columns) | D `kanban` (columns = releases) |
| Releases on a calendar/timeline | R `gantt` (Base build; K `gantt` has Radix refs) |
| Readiness (missing / unplanned / blocked / PRs) | D `stat` + S `chart` + S `progress` + T `data-table` |
| Train view | ★ composed from the above |
| Changelog | ★ markdown render (Tiptap read-only) + S `separator` / `marker` |

### 3.8 Agents
| Need | Source |
|---|---|
| Agents directory | T `data-table` |
| Agent profile: activity heatmap | Dr `activity-heatmap` (alt K `contribution-graph`, primitive-free) |
| Session list | T `data-table` + D `status` |
| Session detail | AI `plan`, `task`, `tool`, `terminal`, `stack-trace`, `test-results` on S `trace` |
| Guidance editor (markdown, versioned) | ★ Tiptap + Dr `diff-viewer` for version history |

### 3.9 Pages wiki (and the shared editor)
| Need | Source |
|---|---|
| Page tree (nest, drag reorder) | **R `tree`** (Base build) (alt Dr `tree-view`). K `tree` excluded (Radix refs) |
| Editor core | ★ Tiptap v3 + `@tiptap/markdown` + MIT extensions (drag-handle, unique-id, file-handler, details, emoji, mathematics) |
| Slash menu | ★ `@tiptap/suggestion` + S `command` |
| Floating format toolbar on selection | D `selection-toolbar` |
| Mentions (`@user`, `KEY-123`, `[[page]]`) popups | ★ suggestion + S `command` (D `mention` is textarea-only) |
| Code blocks / mermaid | S `code-block` (Shiki) + lazy `mermaid` ★ node view |
| Callouts / toggles | ★ node views (S `alert`, `collapsible` styles) |
| Backlinks panel | S `item` list |
| Table of contents | D `scroll-spy` |
| Version history + diff | Dr `diff-viewer` + D `timeline` |
| Image upload | D `file-upload` |

### 3.10 Search
| Need | Source |
|---|---|
| Global search overlay | S `command` (results grouped by entity) |
| Results page | T `data-table` + ★ highlight snippets |

### 3.11 Triage (P1)
| Need | Source |
|---|---|
| Queue + detail split | S `resizable` + issue page parts |
| Accept / decline / duplicate actions | S `button-group` + ★ shortcuts |
| Rules editor (ordered conditions → actions) | R `filters` (conditions) + D `sortable` (order) |

### 3.12 Settings
| Page | Needs → Source |
|---|---|
| Account / Preferences | theme generator ★ (D `color-picker`, S `slider` for contrast); density S `toggle-group` |
| Connected accounts | S `item` list |
| Workspace general | S `field` + TanStack Form |
| Members & roles | T `data-table`; role/scope view Dr `permission-matrix` |
| API tokens | T `data-table`; one-time reveal Dr `secret-field` |
| Labels (groups, merge, archive) | T `data-table` + D `color-swatch` + D `sortable` |
| Project statuses (reorder within category) | D `sortable` |
| Project meta fields | Dr `key-value-editor` (typed fields ★ on top) |
| Components & pipelines (path filters, stages) | D `tags-input` (globs), D `sortable` (stages), Dr `secret-field` (access key) |
| Git automation map | S `select` rows ★ |
| Agents & guidance | see §3.8 |
| Integrations directory | S `card` grid + D `status` |
| App install / OAuth consent | S `card` + `checkbox` (scopes) + `field` |
| Outbound webhooks + delivery log | T `data-table`; payload Dr `json-viewer`; D `status` |
| Inbound webhooks + CEL mapping console | ★ (S `textarea` + Dr `json-viewer` before/after) |
| Trash / archive | T `data-table` |

### 3.13 Dev toolbar (staff/dev)
| Need | Source |
|---|---|
| Floating toolbar | S `popover` + `switch` (flags) |
| Theme tweaker | D `color-picker` + S `slider` ★ |
| TanStack devtools panels | TanStack Devtools |
