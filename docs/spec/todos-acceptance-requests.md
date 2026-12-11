# Todos, acceptance criteria, agent threads, input requests

Original spec sections: §4.15. Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`.

### 4.15 Todos, acceptance criteria, agent threads, input requests — P0
Structured parts of an issue that humans and agents both update, with provenance. They are **separate records**, not checkboxes inside the description: one record per item means no edit conflicts with the description, every change is attributed (actor, on-behalf-of, session), and items can have state, and criteria and todos link to **evidence** (below).

**Todos** (`issue_todos`)
- Fields: text (inline markdown), state `open | in_progress | done | canceled`, optional assignee (human/agent), position, optional section heading, `done_by`, `done_at`, `session_id`, linked evidence ids (`evidence_ids`, derived from `Evidence.links`).
- Humans and agents: add, edit, reorder, change state. Promote to sub-issue.
- Distinct from the **session plan** (agent's ephemeral run steps, Linear protocol). A plan step may carry `todoId`; completing the step completes the todo.

**Acceptance criteria** (`acceptance_criteria`)
- Fields: text (one line, at most 500 characters), status `open | passed | failed`, position in the issue's list.
- People and agents add, edit, reorder and delete criteria and set their status. An agent sets `passed` or `failed` when it checks its work on a running app. Nothing blocks on a criterion.
- **Definition of Done**: project-level default criteria, for all issues or per label; issue templates can carry criteria.

**Evidence** (`evidence`, `evidence_links`) — first-class record: the results of work published by an agent, CI or a human. Attaches to an issue and optionally to its session; links to any number of todos and criteria of that issue (many-to-many). Replaces any inline evidence field on criteria.
- Record: `Evidence { id, issueKey, sessionId?, author: {kind: agent|human|ci, id}, kind, title, payload, links: {todos: id[], criteria: id[]}, captured: {commitSha?, env?, url?, viewport?}, createdAt }`. Immutable once published; linking can be added later.
- Kinds and rendering:

| kind | payload | render |
|---|---|---|
| `screenshot` | file (image) | thumbnail; lightbox; before/after pair when two are linked with `pair` |
| `video` | file (video) | inline player |
| `test_report` | parsed JUnit/TAP: `{passed, failed, skipped, cases:[{name, status, durationMs, message?}]}` | counts row, then expandable failing cases |
| `metric` | `{name, before?, after, unit, threshold?, better: lower|higher}` | "Cold start 1.9s → 1.1s ✓ < 1.2s" |
| `log` | `{excerpt, fileUrl?}` | monospace collapsible block |
| `preview` | `{url, screenshot?}` | link card with thumbnail |
| `pr`, `commit`, `ci_run` | ref | existing chips |
| `note` | markdown | text |
| `monitor` | `{result: passed\|failed, env, deploySha, deployVersion?, window: 1h\|24h\|7d, events, firstEventAfterMin?, sentry: {id, shortId, url}}` | "✓ Passed: no new errors in Production for 24h after the deploy" or "✗ Failed: 41 new errors, the first 9h after the deploy", plus "\<short id\> in Sentry ↗"; title "No new events in Production for 24h after deploy a1b2c3d" |

  `monitor` is published only by the Sentry integration (author kind `ci`, id `sentry`; `evidence_publish` rejects the kind from anyone else), automatically: passed once the project's watch window after a Production deploy ends without a new event of the linked Sentry issue, failed at once on the first new event inside it. It links to the issue's "Error stops in Production (Sentry)" criterion, which it passes or fails as that criterion's bound check; a failure also creates an inbox item. Rules in integrations.md §4.13.7.

- Provenance label on every item: "Captured by CI", "Captured by \<Integration\>" (CI-kind authors other than CI itself, e.g. "Captured by Sentry"), "Captured by <Agent> in session", "Uploaded by <Person>".
- **Who verifies**: agents only *complete* todos.
- **Todos**: an agent completing a todo SHOULD attach evidence; setting "Todos completed by agents need evidence" is off by default (when on, `todo_update` to `done` without evidence ids is rejected for agent actors).
- **Stale**: `captured.commitSha` is stored and shown. Stale detection (PR head moved past the evidence) arrives with VCS (E13); until then nothing more.
- **Limits**: images ≤ 20 MB, video ≤ 200 MB, logs ≤ 5 MB, plus a workspace quota (setting). Files go to S3 via the Laravel filesystem; large files use a presigned PUT (`evidence_upload_url`) and bypass MCP.
**Agent threads** — each agent session renders as a thread anchored on its triggering comment (mention) or delegation marker: state pill, plan, activities (ephemeral replace in place), external links, Stop, final response as a comment. Replying in the thread = `prompt` activity; a new mention inside an existing thread continues that session. Completed threads collapse to one line (`Codex · 14 min · 3 todos · PR #88 · 3 evidence`). Todo/criteria changes made in the session appear inline as activity lines.

**Input requests** (`agent_requests`, generalizes Linear's elicitation)
- Kinds: `question` (free text), `select` (options + free text), `approval` (approve/reject + note), `auth` (link account).
- Fields: kind, body, options, addressee (default delegator → assignee), remind_at/expires_at, status `open | answered | expired | canceled`; the answer is a `prompt` activity with `in_reply_to`.
- While open: session `awaiting_input`; issue gets the derived **Input needed** flag; addressee's Inbox › Attention; chat DM with buttons. First answer from any surface wins. Unanswered → reminder after N h → notify assignee.
- Answering on a human's behalf by another agent: allowed for `question`/`select` only with explicit delegation; never for `approval`.

**UI pattern** — same look as the right sidebar property rows (see `docs/ui/design/interaction-patterns.md` §8.7):
- Sections in the main column under the description, in order: **Input needed** (only when open), **Todos**, **Acceptance**, **Evidence** (only when evidence exists). Section header = label + `+` on hover. Empty sections hidden; add via `+` in the header actions or ⌘K.
- Each item is a single 32 px clickable row: **state indicator** · text (one line, truncated) · right-aligned meta (actor avatar, evidence count chip `▣ 3`, short state label). Hover shows a drag handle and shortcut hints.
- **Click the indicator** → state menu (same as the status icon on issue rows). **Click the row** → anchored popover editor (same as property chips). **Click the `▣ 3` chip**, or **`Space`** on a todo or criterion row → peek popover/sheet with that item's evidence gallery (criteria also show history).
- **Evidence section**: collapsed by default like Todos and Acceptance; summary like "6 items · 2 screenshots · 1 test report · 1 metric". Expanded: gallery grouped by session; each item shows its provenance line and the todos/criteria it links to.
- Todo progress (`3/5`) appears in the right sidebar (`Progress: Todos 3/5`) and as a Display-options property on issue rows.

**Interfaces**: MCP `todo_add/update/reorder`, `criteria_update`, `todo_update{id, state, evidence?: id[]}`, `evidence_upload_url`, `evidence_publish`, `evidence_list`, `request_input`; `session_get` includes todos, criteria, evidence, open requests; promptContext gains `<todos>`, `<acceptance>`, `<open-requests>`. Webhook types `IssueTodo`, `IssueCriterion`, `AgentRequest`, `Evidence` (`Evidence.created`); the runner uses the same endpoints. Markdown export renders read-only sections with `<!-- denrei:todo id -->` / `<!-- denrei:ac id -->` markers.

**Tracking**: filters "Needs my input"; epic/release readiness adds criteria-passed % and issues blocked on input. Readiness adds **evidence coverage** (criteria with ≥ 1 evidence) and a **stale evidence** count ("—" until E13).
