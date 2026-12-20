# Issues, epics, statuses, labels and views

Original spec sections: §4.3, §4.4, §4.5. Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`.

Workflow statuses (categories, default workflow) and labels (scope, groups, archive, merge) are defined in `domain-model.md` §3 (Key rules) and per-project settings §4.2; Linear's reference behaviour is in `linear-research.md` §1.2.

### 4.3 Issues — P0
- Fields: title, **type** (required: `bug` or `task`; labels cover every other classification), description (markdown/Tiptap), status, priority (fixed 5-level enum), assignee (human), **delegate** (agent), labels, due date, epic, parent, apps (affected, any number), release (at most one per issue, `releases.md`) + derived environment reach (later, `releases.md`), relations (blocks/blocked-by/related/duplicate; planning warnings are later, `releases.md`), subscribers, attachments, git links.
- A future move of an issue to another project clears its release and apps (`releases.md`, Issues in a release).
- Create: `C` anywhere, modal with property chips, "create more" (`⌘⇧↵`), templates per project.
- Issue view: full page and **peek** (side panel, `Space`). Activity feed interleaves comments, property changes, git events, agent session cards.
- Comments: one level of replies, markdown, @mentions of users/agents/issues/pages, reactions. @mention of an agent opens an agent session (§4.9).
- Bulk: multi-select (`X`, `Shift`-click), bulk edit via context menu / `⌘K`.
- Duplicate merge: moves subscribers + git links to canonical issue; source → `duplicate`.
- Archive/restore; soft-delete with 30-day trash.
- **Agent spend** (sessions and `usage` rules in `agents-and-delegation.md`). One fact, one place each:
  - Aside, in Properties: one row, `Agent spend`, showing only the dollar total with a muted `38m · 1.2M tokens` right-aligned. Click opens and scrolls to the section below. No row while the issue has no session with usage.
  - Main column: collapsible section **Agent usage**, collapsed by default (state remembered like Todos). The header shows the dollar total once. The body is a compact table, one row per agent: avatar and name, sessions, time (`12m`), tokens (`84k / 12k`, exact numbers in a tooltip) and cost (`$1.42`); a final row has only the column totals, no label. A running session shows a live dot and "running" with its time so far. Cost without a price shows "–"; the footnote "Cost unavailable for some sessions" appears only when the total is `partial`. A row opens the agent profile. Under 640 px rows stack: name and cost on one line, sessions, time and tokens below.
  - Lists and board: optional display property **Spend** (off by default) shows the dollar total as a small pill, hidden for issues without sessions; **Spend** is also an ordering (most spent first, unknown last).
  - Formats (`lib/format`): `formatUsd` `$0.42`, `$12.30`, `$1.2k`; `formatTokens` `842`, `12.4k`, `1.2M`; `formatDuration` `45s`, `12m`, `2h 5m`.

### 4.4 Epics — P0
- Project-scoped container: title, description, lead, start/target date, color.
- **State is derived from its issues**, never set by hand. Canceled and duplicate issues do not count. `planned`: no counted issue has started or completed (also an epic with no issues). `in_progress`: a counted issue has started or completed, and a counted issue is still open. `done`: the epic has issues and none is open (every issue is completed, canceled or duplicate).
- Progress: completed issues of the counted issues (canceled and duplicate excluded). The epic page shows a bar; an epics list row shows a ring, the percent and the counted issue count as plain text.
- Epic page shows issues (list/board), linked pages, activity. Epics have no release field in version 1 (`releases.md`).
- Epics take comments, flat: no replies, reactions, files, mentions or links. Any member comments; the author or a manager deletes.
- Can be delegated to an agent for **breakdown** ("split this epic into issues") — agent session on the epic, output = created issues.
- **Break down into issues** (P1) on epics and pages (spec → issues): opens the Assistant issue breakdown card (issues with acceptance criteria and `blockedBy`), created only on Apply (`assistant.md` §4.17).
- The epic page shows its **critical path** (longest blocking chain by issue count) and **earliest release** (later, `releases.md`).

### 4.5 Views, navigation, keyboard — P0
- Views: list (grouped by status default), board (drag across statuses), with grouping/sub-grouping, ordering, display properties, filters (any field, AND/OR).
- Built-in: **My issues** (assigned / created / subscribed / *delegated by me*), project Active/Backlog/All, Triage, Epics, Releases.
- Saved custom views (personal or shared), across projects in a workspace.
- `⌘K` command palette for every action; shortcuts mirroring Linear (`G I` inbox, `G M` my issues, `C` create, `A` assign, `L` label, `P` priority, `S` status, `J/K`, `X` select, `⌘⇧.` copy branch name).
- Search: full-text over issues, pages, comments.
- Virtualized lists (10k+ rows) and optimistic mutations.
