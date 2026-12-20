# Plan: Loops (draft, not approved)

Base commit for the tree sweep: `9c7c6d0b`.

Epic "Loops: scheduled agent runs". Issues: DEN-503 glossary, DEN-504 slice 0, DEN-505 backend,
DEN-506 kit, DEN-507 pages, DEN-508 MCP servers section, DEN-509 docs. Related bug: DEN-501.

## Header

- **Goal:** a member writes instructions, picks an agent, a project and a schedule, and turns
  the loop on. On each due time, the server opens a new session for that agent with the
  instructions as its first prompt, and the agent's runner runs it. A loop's run history is its
  list of sessions. "Run now" opens a run at once.
- **Architecture:** a `loops` table holds an RRULE in the workspace timezone and a stored
  `next_run_at`. One every-minute scheduler task claims due loops and calls the existing
  `start_session`, which gains `loop_id` and `title`. Loop sessions get Denrei MCP from DEN-358
  and their project's MCP servers from DEN-457, with nothing loop-specific. The UI ports the
  prototype's Loops screens (`../tasktracker/ui/src/features/loops`) and replaces its schedule
  row with a Repeat picker and a Custom recurrence dialog in the kit.
- **Closest existing pattern:** `close_idle_sessions` (`src/actions/agent_sessions.rs:688`,
  registered at `src/console/mod.rs:23`) for the scheduler task; `start_delegated_session`
  (`src/actions/agent_sessions.rs:536`) for a non-HTTP caller of `start_session`;
  `session_close_days` (`src/http/handlers/workspaces.rs:96-118`,
  `ui/src/features/settings/workspace/WorkspaceSection.tsx:44`) for the workspace timezone.
- **Reference class:** Sessions (`docs/plans/session-mockups.md`), Pages
  (`docs/plans/pages.md`) and Runner view (`docs/plans/runner-view.md`) are the comparable
  finished plans: a new table with REST, live sync, a ported list page and a detail page. Their
  review rounds and finding counts could not be read: the Denrei MCP returned 401 in this
  session. Expect two review rounds per slice. The cross-process wake (Trap 1) and the RRULE
  time-zone edge cases are the likeliest surprises, so slice 0 proves both.

If this plan contradicts the tree, stop and report it. The plan is more likely wrong than you
are.

**Do not:**
- add a `loop_runs` table: a run is a session;
- add per-loop MCP selection or any runner protocol field (rejected 2026-12-20);
- add issue-event triggers, templates, auto-disable, loop MCP tools or "Capabilities &
  access";
- touch the MCP epic's files (Files, "Do not modify").

## Files (only these)

| Action | File | Change |
|---|---|---|
| Modify | `Cargo.toml`, `Cargo.lock` | `rrule = "=0.14.0"` (approved 2026-12-20) |
| Create | `database/migrations/0001_01_01_0000NN_create_loops.rs` | next free number at write time (Trap 6) |
| Create | `src/models/loop_.rs` | `Loop` model |
| Modify | `src/models/mod.rs`, `src/models/workspace.rs`, `src/models/agent_session.rs` | `Loop` export; `#[default] timezone`; `loop_id` |
| Create | `src/actions/loops.rs` | CRUD, `next_run`, `run_loop`, `run_due_loops` |
| Create | `src/actions/recurrence.rs` | `Recurrence` parse, validate, `occurrences` |
| Modify | `src/actions/mod.rs` | `pub mod loops; pub mod recurrence;` |
| Modify | `src/actions/agent_sessions.rs` | `NewSession.{loop_id, title}`; `start_session` sends `runner_wake` in its transaction; `SessionSummary.loop_id`; `session_summaries` loop filter |
| Modify | `src/actions/workspaces.rs` | `set_timezone` |
| Create | `src/http/handlers/loops.rs` | REST handlers |
| Modify | `src/http/handlers/mod.rs`, `src/routes/web.rs` | loop routes beside `session_routes` |
| Modify | `src/http/handlers/agent_sessions.rs` | `SessionFilters.loop_id`; `NewSessionInput` → `NewSession { loop_id: None, title: None }` |
| Modify | `src/http/handlers/workspaces.rs` | `WorkspaceChange.timezone`, `WorkspaceView.timezone` |
| Modify | `src/hub.rs` | `"loops"` arm in `load`; `LISTEN runner_wake` and its dispatch |
| Modify | `src/runner.rs` | `notify_runner`; `RunnerRegistry::wake_all` |
| Modify | `src/console/mod.rs` | `run_due_loops` every minute |
| Create | `tests/loops.rs` | ACs 1–21, 22a, 27–33 |
| Create | `packages/kit/src/components/ui/toggle-group.tsx` (+ story), `toggle.tsx` | shadcn base-ui `toggle-group` and the `toggle` it imports |
| Create | `packages/kit/src/lib/recurrence.ts` | `Recurrence` type, `toRRule`, `fromRRule`, `describeRecurrence` |
| Create | `packages/kit/src/components/app/pickers/RecurrencePicker.tsx` (+ story) | Repeat button + presets popover |
| Create | `packages/kit/src/components/app/recurrence-dialog.tsx` (+ story) | Custom recurrence dialog |
| Modify | `packages/kit/src/components/app/pickers/index.ts` | export `RecurrencePicker` |
| Create | `ui/src/features/loops/*` | `LoopsPage`, `LoopPage`, `LoopOverview`, `LoopRuns`, `LoopRow`, `loops-data.ts`, page and block stories |
| Create | `ui/src/routes/$workspace/loops.index.tsx`, `loops.$loop_id.tsx` | routes (`ui/src/routeTree.gen.ts` regenerates) |
| Modify | `ui/src/layouts/sidebar-nav.tsx` | Loops link after Sessions |
| Modify | `ui/src/commands/registry.ts`, `navigation.ts`, `use-commands.ts`, `ui/src/layouts/AppShell.tsx` | loop commands (New, Go to, Run now, Turn on/off, Duplicate, Delete); the `loop` scope in `SCOPE_RANK`; the global "New loop" handler. Menus use `commandActions`; hotkeys come only from the registry |
| Modify | `ui/src/features/sessions/index.ts`, `SessionList.tsx` | export `SessionList` and `useSessions`; `SessionList` takes `statuses` and empty-state props, so Run history shows every status, closed included |
| Modify | `ui/src/docs/PrimitivesOverview.mdx`, `BlocksOverview.mdx`, `PagesOverview.mdx` | the toggle group, `Blocks/Loops` and `Pages/Loops` |
| Modify | `ui/src/features/sessions/sessions-data.ts` | `loop_id` filter and live patch scope |
| Modify | `ui/src/features/settings/workspace/WorkspaceSection.tsx`, `workspace-data.ts` | Timezone row |
| Modify | `GLOSSARY.md`, `docs/spec/loops.md`, `docs/spec/agents-and-delegation.md`, `FEATURES.md` | Loop terms; spec rewritten to this plan; the "loop" trigger line made true; feature line |

**Do not modify:**
- `runner/**`, `client/src/protocol.rs`: no protocol change;
- `src/models/mcp_server.rs`, `src/actions/mcp_servers.rs`, `src/http/handlers/mcp_servers.rs`
  and the MCP routes: the MCP epic owns them (DEN-452/456/457);
- `src/http/handlers/runner.rs`: the wake arrives through the hub, the socket loop stays as is.

## Schema (approved 2026-12-20)

The approved version had `frequency`, `run_at`, `weekday` and `loop_mcp_servers`. The rrule
answer replaces the three schedule columns with `recurrence` and `starts_on`. The "no protocol"
answer drops `loop_mcp_servers`. `description` is added for the prototype's description field.
`agent_id` is now nullable, so that "New loop" can create a draft, as the prototype does.

| Table | Column | Type / rule |
|---|---|---|
| `workspaces` | `timezone` | `text NOT NULL DEFAULT 'UTC'`, `char_length` 1–64; a name `rrule::Tz` parses |
| `loops` | `id` | `uuid` PK |
| | `workspace_id` | FK `workspaces`, cascade |
| | `project_id` | FK `projects`, nullable (no project: a workspace loop), cascade |
| | `agent_id` | FK `users`, nullable until enabled, cascade |
| | `owner_id` | FK `users` (like `agent_sessions.started_by_id`) |
| | `title` | `text`, 1–256 chars |
| | `description` | `text`, nullable, 1–2,000 chars |
| | `instructions` | `text NOT NULL DEFAULT ''`, ≤ 100,000 chars (the session prompt cap) |
| | `recurrence` | `text`, 1–500 chars, an RRULE without `DTSTART` (for example `FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;BYHOUR=9;BYMINUTE=30`) |
| | `starts_on` | `date`, the first day a run may fall on, in the workspace timezone |
| | `enabled` | `boolean NOT NULL DEFAULT false` |
| | `next_run_at` | `timestamptz`, nullable |
| | `created_at`, `updated_at` | timestamps |
| | checks | `loops_enabled_check`: `NOT enabled OR (agent_id IS NOT NULL AND char_length(instructions) > 0 AND next_run_at IS NOT NULL)`; `loops_next_run_check`: `enabled OR next_run_at IS NULL` |
| | indexes | `(workspace_id, title)`; partial `(next_run_at) WHERE enabled` |
| `agent_sessions` | `loop_id` | FK `loops`, nullable, **null on delete** (run history outlives the loop); index `(loop_id, started_at)` |

## Rules

- **Recurrence subset** (the server rejects anything else, so the kit parser is total):
  `FREQ` is `HOURLY | DAILY | WEEKLY | MONTHLY`; `INTERVAL` 1–99; `BYMINUTE` one value
  0–59; `BYHOUR` one value 0–23 (not with `HOURLY`); `BYDAY` one or more of `MO`–`SU` (with
  `WEEKLY`), or one weekday with `BYSETPOS` `1 | 2 | 3 | 4 | -1` (with `MONTHLY`); `BYMONTHDAY`
  one value 1–31 (with `MONTHLY`, not with `BYDAY`); at most one of `COUNT` 1–999 and `UNTIL`
  (a date). No other part. The smallest gap is one hour, by construction.
- **Occurrences** come from `rrule::RRuleSet` built server-side as
  `DTSTART;TZID=<workspace timezone>:<anchor>` + `RRULE:<recurrence>`. The anchor is
  `starts_on` at 00:00 for a rule with `COUNT` or before the loop's first run; otherwise it is
  the previous `next_run_at`, an occurrence, so `INTERVAL` keeps its phase. That keeps every
  iteration short however long a loop lives (`rrule` stops at 65,535 iterations). `COUNT`
  counts from `starts_on`, and its cap of 999 keeps that iteration short too.
- **`starts_on`** must be within one year before and two years after today, checked when it
  changes. The text check also rejects a repeated part (`BYMINUTE=0;BYMINUTE=1`).
- **Next run:** the first occurrence strictly after now. Missed occurrences (a down scheduler,
  a turned-off loop) are skipped, never replayed. When the rule has no next occurrence, the loop
  turns off (`enabled = false`, `next_run_at = NULL`).
- **A run** is `start_session(workspace_id, owner_id, NewSession { project_id, agent_id, text:
  instructions, title: Some(loop title), loop_id: Some(id), .. })`. It acts as today: the
  agent's runner, the agent's model defaults, the owner as `started_by`.
- **In flight:** a loop is in flight while one of its open sessions (`closed_at IS NULL`) is
  `running` or `asking`, or holds a prompt entry with `sent_at IS NULL`. A closed session never
  counts: closing a session leaves its unsent prompts as they are
  (`src/actions/agent_sessions.rs:699-704`), and counting them would block the loop for good. A
  scheduled tick of an in-flight loop is skipped, with `next_run_at` still advanced. "Run now"
  on an in-flight loop returns 409.
- **Run now** works on a turned-off loop too. It needs an agent, instructions that are not
  blank, an active owner and agent, and a runner row (422 otherwise). It leaves `next_run_at`
  alone.
- **Duplicate** copies the loop as "<title> (copy)" (cut to 256 chars), turned off and owned by
  the caller. The copy counts toward `MAX_LOOPS`.
- **Every change is checked on the result:** `update_loop` merges the change, then validates.
  An enabled loop needs an agent, instructions that are not blank after trimming, and a next
  occurrence. A change to `recurrence` or `starts_on` recomputes `next_run_at`. Turning on a
  loop whose rule has no next occurrence returns 422 on `recurrence`.
- **Every claim, reschedule and turn-off records a `loops` change** in its transaction, so open
  pages update live.
- **Permissions:** any active human member lists, reads and creates loops. Agent tokens get 403
  on every loop write (`user.kind != UserKind::Human`, as `src/http/handlers/agents.rs:49`
  does), so an agent can't own or start a loop. A loop id from another workspace returns 404.
  The UI shows the loop page read-only to members who can't edit it. The owner and workspace
  owners and admins (`MemberPolicy::manage`, `src/models/workspace_member.rs:22-28`) edit,
  turn on and off, run now, duplicate and delete. The handlers check this; the actions take no
  caller, because the scheduler calls them too. `project_id` and `agent_id` must be in the
  workspace; `owner_id` must be an active human member.
- **Removed agent or owner:** agents and members are removed by `workspace_members.removed_at`
  (`src/actions/agents.rs:34-46`), so no foreign key fires. A due loop whose agent or owner is
  no longer an active member turns off instead of running.
- **Timezone change** needs a workspace owner or admin, and recomputes `next_run_at` for every
  enabled loop of the workspace in the same transaction.
- **`UNTIL`** arrives as a date (`UNTIL=20270331`). The server rewrites it to the end of that
  local day in UTC (`UNTIL=20270331T215959Z` in Europe/Warsaw) before `rrule` parses it, because
  RFC 5545 needs `UNTIL` to be a date-time when `DTSTART` is one. The stored rule keeps the
  date.
- **Caps:** at most 200 loops per workspace (`MAX_LOOPS`); the list returns at most 500 rows,
  like sessions.

## New

```rust
// src/models/loop_.rs
#[model]
pub struct Loop {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub project_id: Option<Uuid>,
    pub agent_id: Option<Uuid>,
    pub owner_id: Uuid,
    pub title: String,
    pub description: Option<String>,
    pub instructions: String,
    pub recurrence: String,
    pub starts_on: Date,
    pub enabled: bool,
    pub next_run_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
```

```rust
// src/actions/recurrence.rs
pub struct Recurrence(rrule::RRuleSet);

impl Recurrence {
    pub fn parse(rule: &str, starts_on: Date, timezone: &str) -> laravel::Result<Self>; // 422 on `recurrence`
    pub fn next_after(&self, after: Timestamp) -> Option<Timestamp>;
    pub fn upcoming(&self, after: Timestamp, count: usize) -> Vec<Timestamp>;
}
pub fn parse_timezone(name: &str) -> laravel::Result<rrule::Tz>; // 422 on `timezone`
```

```rust
// src/actions/loops.rs
const MAX_LOOPS: i64 = 200;
const MAX_LISTED_LOOPS: i64 = 500;
const DUE_BATCH: i64 = 100;
const UPCOMING_RUNS: usize = 3;

#[derive(Serialize)]
pub struct LoopView {
    loop_id: Uuid, title: String, description: Option<String>, instructions: String,
    recurrence: String, starts_on: Date, enabled: bool, next_run_at: Option<Timestamp>,
    upcoming_runs: Vec<Timestamp>, agent: Option<MemberRef>, project: Option<ProjectView>,
    owner: MemberRef, last_run: Option<LastRun>, is_in_flight: bool, updated_at: Timestamp,
}
#[derive(Serialize)]
pub struct LastRun { session_id: Uuid, status: SessionStatus, started_at: Timestamp }

pub struct LoopDraft { pub project_id: Option<Uuid> }
pub struct LoopChange {
    pub title: Sometimes<String>, pub description: Sometimes<Option<String>>,
    pub instructions: Sometimes<String>, pub project_id: Sometimes<Option<Uuid>>,
    pub agent_id: Sometimes<Option<Uuid>>, pub owner_id: Sometimes<Uuid>,
    pub recurrence: Sometimes<String>, pub starts_on: Sometimes<Date>, pub enabled: Sometimes<bool>,
}

pub async fn loop_views(workspace_id: Uuid) -> laravel::Result<Vec<LoopView>>;
pub async fn loop_view(workspace_id: Uuid, loop_id: Uuid) -> laravel::Result<LoopView>;
pub async fn create_loop(workspace_id: Uuid, user_id: Uuid, draft: LoopDraft) -> laravel::Result<Uuid>;
pub async fn duplicate_loop(workspace_id: Uuid, user_id: Uuid, loop_id: Uuid) -> laravel::Result<Uuid>;
pub async fn update_loop(workspace_id: Uuid, loop_id: Uuid, change: LoopChange) -> laravel::Result<()>;
pub async fn delete_loop(workspace_id: Uuid, loop_id: Uuid) -> laravel::Result<()>;
pub async fn run_loop(workspace_id: Uuid, loop_id: Uuid) -> laravel::Result<Uuid>; // the session id
pub async fn preview_recurrence(workspace_id: Uuid, rule: &str, starts_on: Date) -> laravel::Result<Vec<Timestamp>>;
pub async fn reschedule_loops(tx: &mut Transaction<'_>, workspace_id: Uuid, timezone: &str) -> laravel::Result<Vec<Change>>;
pub async fn run_due_loops() -> laravel::Result<()>;
fn loop_change(loop_id: Uuid, action: ChangeAction) -> Change;
```

```rust
// src/http/handlers/loops.rs
#[laravel::input] #[validate(authenticated)]
pub struct NewLoopInput { project_id: Option<Uuid> }
#[laravel::input] #[validate(authenticated)]
pub struct LoopInput { /* LoopChange's fields, each with min/max_length matching the schema */ }
#[laravel::input] #[validate(authenticated)]
pub struct RecurrencePreviewInput { recurrence: String /* max 500 */, starts_on: Date }

pub async fn index(..) -> laravel::Result<Json<Vec<LoopView>>>;
pub async fn store(..) -> laravel::Result<Created<LoopView>>;
pub async fn show(..) -> laravel::Result<Json<LoopView>>;
pub async fn update(..) -> laravel::Result<Json<LoopView>>;
pub async fn destroy(..) -> laravel::Result<NoContent>;
pub async fn duplicate(..) -> laravel::Result<Created<LoopView>>;
pub async fn run(..) -> laravel::Result<Created<RunStarted>>; // { session_id }
pub async fn preview(..) -> laravel::Result<Json<RecurrencePreview>>;    // { upcoming_runs }
```

Routes (`src/routes/web.rs`, a `loop_routes` beside `session_routes`):

```
GET    /workspaces/{slug}/loops
POST   /workspaces/{slug}/loops
POST   /workspaces/{slug}/loops/preview
GET    /workspaces/{slug}/loops/{loop_id}
PATCH  /workspaces/{slug}/loops/{loop_id}
DELETE /workspaces/{slug}/loops/{loop_id}
POST   /workspaces/{slug}/loops/{loop_id}/duplicate
POST   /workspaces/{slug}/loops/{loop_id}/runs
```

```rust
// src/runner.rs
pub async fn notify_runner(tx: &mut Transaction<'_>, key: &RunnerKey) -> laravel::Result<()>; // pg_notify('runner_wake', '<workspace_id>:<agent_id>'), sent on commit
impl RunnerRegistry { pub fn wake_all(&self); }
```

```ts
// packages/kit/src/lib/recurrence.ts
export type Weekday = "MO" | "TU" | "WE" | "TH" | "FR" | "SA" | "SU"
export type Recurrence = {
  unit: "hour" | "day" | "week" | "month"
  interval: number
  minute: number
  hour: number                                    // ignored for "hour"
  weekdays: Weekday[]                             // "week"
  monthly: { kind: "day"; day: number } | { kind: "nth"; nth: 1 | 2 | 3 | 4 | -1; weekday: Weekday }
  end: { kind: "never" } | { kind: "count"; count: number } | { kind: "until"; date: string }
}
export function toRRule(recurrence: Recurrence): string
export function fromRRule(rule: string): Recurrence
export function describeRecurrence(recurrence: Recurrence): string // "Every weekday at 9:00"
export const recurrencePresets: { label: string; recurrence: Recurrence }[]
```

```ts
// packages/kit/src/components/app/pickers/RecurrencePicker.tsx
export type RecurrencePickerProps = {
  value: Recurrence
  onChange: (value: Recurrence) => void
  startsOn: string                                // YYYY-MM-DD
  onStartsOnChange: (startsOn: string) => void
  upcomingRuns?: Date[]
  onPreview: (value: Recurrence, startsOn: string) => void
  timeZone: string                                // IANA; run times and "Times in …" use it
  disabled?: boolean
}
// packages/kit/src/components/app/recurrence-dialog.tsx
export type RecurrenceDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  value: Recurrence
  startsOn: string
  onSave: (value: Recurrence, startsOn: string) => void
  upcomingRuns?: Date[]
  onPreview: (value: Recurrence, startsOn: string) => void
  timeZone: string                                // IANA; run times and "Times in …" use it
}
```

UI composition (`ui/src/features/loops`), ported from the prototype by
`docs/ui/components/porting.md`:

- **`/$workspace/loops`** (`LoopsPage`): sidebar link after Sessions. Tabs "My loops" and
  "All", search, a Status filter (on, off). Rows are grouped "Workspace" and then by project
  (`GroupBand`). Columns: last-run status glyph, Name, Schedule (`describeRecurrence` + "Next
  in 3h"), Agent, Owner, Last run, and the on/off `Switch`. "New loop" creates a draft and
  opens it. Empty states: "No loops yet", "You own no loops", "No loops match".
- **`/$workspace/loops/$loop_id`** (`LoopPage`): breadcrumb Loops › title, "Run now", and a
  "···" menu (Duplicate, Turn on/Turn off, Delete). Tabs Overview and Run history.
  - **Overview:** inline title and description; On switch; Runs as (agents with a runner);
    Project ("No project" first); Owned by (`PersonPicker`); Repeat (`RecurrencePicker`, with
    "Times in Europe/Warsaw" linking to Settings); Instructions (`DocumentEditor`, markdown);
    a "Last run failed" banner with "Open the run". The prototype's "Capabilities & access" and
    "Connectors" sections are not built.
  - **Run history:** `SessionList` filtered by `loop_id`, every status including closed, newest
    first, with the empty state "No runs yet" and a "Run now" button. A row opens the session
    page.
  - The Custom recurrence dialog has a "Starts" date (`DatePicker`).
- **Settings → Workspace:** a Timezone row (`PickerPopover` over `"UTC"` plus
  `Intl.supportedValuesOf("timeZone")`, which leaves out `UTC`). A zone the server doesn't know
  gets the AC 19 message. The row is read-only for members who aren't owners or admins.
- **Live updates:** `loops-data.ts` listens to `loops`, `agent_sessions`, `projects` and
  `workspaces` changes, so the last run, the in-flight state and deleted projects show at once.

## Changed

```rust
// src/actions/agent_sessions.rs
pub struct NewSession {
    pub project_id: Option<Uuid>,
    pub agent_id: Uuid,
    pub text: String,
    pub file_ids: Vec<Uuid>,
    pub model: Option<String>,
    pub effort: Option<String>,
    pub title: Option<String>,   // None: first line of text, as today
    pub loop_id: Option<Uuid>,
}
pub struct SessionSummary { /* …, */ loop_id: Option<Uuid> }
pub async fn session_summaries(workspace_id: Uuid, project_id: Option<Uuid>, loop_id: Option<Uuid>) -> laravel::Result<Vec<SessionSummary>>;
// start_session also calls notify_runner(tx, &key) beside record_change
```

```rust
// src/actions/workspaces.rs
pub async fn set_timezone(workspace_id: Uuid, timezone: &str) -> laravel::Result<()>;
```

```rust
// src/http/handlers/agent_sessions.rs
#[laravel::query] pub struct SessionFilters { project: Option<String>, loop_id: Option<Uuid> }
```

```rust
// src/http/handlers/workspaces.rs
pub struct WorkspaceChange { session_close_days: Sometimes<i16>, timezone: Sometimes<String> } // max 64
pub struct WorkspaceView { /* …, */ timezone: String }
```

```rust
// src/hub.rs: `connect` also runs `LISTEN runner_wake`; `listen` routes by channel:
//   "sync" → hub.publish (as today); "runner_wake" → RunnerRegistry::wake(&key)
//   after `reconnect`: RunnerRegistry::wake_all() beside resync_everyone
```

```rust
// src/console/mod.rs
schedule.call(run_due_loops).every_minute();
```

Pinned old behavior: the only `NewSession` literal (`src/http/handlers/agent_sessions.rs:104`)
gains `title: None, loop_id: None`. The two `create!(AgentSession { … })` sites
(`src/actions/agent_sessions.rs:301` in `start_session`, `:775` in `open_issue_session`, which
delegation and mentions use) set `loop_id`: the input's value at `:301`, `None` at `:775`. `docs/spec/loops.md` described
loops as workflows; it is rewritten to this plan. `docs/spec/agents-and-delegation.md:11,48`
name a `loop` trigger; they now point to `agent_sessions.loop_id`.

No other signature changes.

## Acceptance criteria

| # | Given / when | Then |
|---|---|---|
| 1 | a member, `POST /workspaces/{slug}/loops {}` | 201; `title: "Untitled loop"`, `enabled: false`, `next_run_at: null`, `recurrence: "FREQ=DAILY;BYHOUR=9;BYMINUTE=0"`, `starts_on` today in the workspace timezone, `owner` the caller |
| 2 | a workspace with 200 loops, `POST …/loops` | 422 on `title`: "A workspace has at most 200 loops." |
| 3 | a non-member, any loop route | 404 |
| 4 | a member who is not the owner nor an admin, `PATCH`, `DELETE`, `POST …/runs`, `POST …/duplicate` | 403 |
| 5 | `PATCH {enabled: true}` on a loop with no agent or empty instructions | 422 on `agent_id` "Choose the agent that runs this loop." or on `instructions` "Write the instructions." |
| 6 | `PATCH {enabled: true}` on a complete loop, workspace `Europe/Warsaw`, recurrence daily 09:00, now 2027-01-04 10:00 UTC | `next_run_at` 2027-01-05T08:00:00Z |
| 7 | the same rule, now 2027-03-28 05:00 UTC (the day clocks go forward) | `next_run_at` 2027-03-28T07:00:00Z |
| 8 | `PATCH {recurrence: "FREQ=MINUTELY"}`, `"FREQ=DAILY;BYSECOND=5"`, a `DTSTART`, or 501 chars | 422 on `recurrence`: "Use a schedule the Repeat picker can show." (over 500: the length message) |
| 9 | `PATCH {project_id}` or `{agent_id}` from another workspace, or `{owner_id}` of an agent | 422 on that field |
| 10 | `PATCH {enabled: false}` | `next_run_at: null` |
| 11 | `POST …/loops/preview {recurrence: "FREQ=WEEKLY;BYDAY=MO,WE;BYHOUR=9;BYMINUTE=30", starts_on: 2027-01-04}`, timezone UTC | `upcoming_runs` 2027-01-04T09:30Z, 2027-01-06T09:30Z, 2027-01-11T09:30Z |
| 12 | `POST …/runs` on a complete loop | 201 `{session_id}`; that session has `loop_id`, `title` = loop title, `started_by` = owner, first prompt = instructions; `next_run_at` unchanged |
| 13 | `POST …/runs` while a loop session is `running` or has an unsent prompt | 409 "This loop is still running." |
| 14 | `run_due_loops`, one enabled loop with `next_run_at <= now` | one session as in AC 12; `next_run_at` = next occurrence after now |
| 15 | `run_due_loops`, a due loop that is in flight | no new session; `next_run_at` advanced |
| 16 | `run_due_loops`, a due loop whose rule has no later occurrence (`COUNT=1` already run) | a session opens; then `enabled: false`, `next_run_at: null` |
| 17 | `run_due_loops`, a disabled loop, or an enabled loop of another workspace not yet due | no session |
| 18 | `run_due_loops`, the agent has no runner row | no session; a `warn` log `loop run failed` with `loop_id` and the error; `next_run_at` advanced |
| 19 | an admin, `PATCH /workspaces/{slug} {timezone: "Mars/Olympus"}` / `{timezone: "America/New_York"}`; a plain member, any `timezone` | 422 on `timezone` "Choose a timezone from the list." / 200, and every enabled loop's `next_run_at` recomputed in New York time; 403 |
| 19a | `run_due_loops`, a due loop whose agent or owner was removed from the workspace | no session; `enabled: false`, `next_run_at: null` |
| 19b | `PATCH {recurrence: "FREQ=DAILY;BYHOUR=9;BYMINUTE=0;UNTIL=20270105", starts_on: 2027-01-04}`, Europe/Warsaw, now 2027-01-04 10:00 UTC | `upcoming_runs` 2027-01-05T08:00Z only; the stored `recurrence` keeps `UNTIL=20270105` |
| 20 | `DELETE` a loop with two runs | 204; both sessions remain with `loop_id: null` |
| 21 | `GET …/sessions?loop_id=<id>` | only that loop's sessions, newest first |
| 22 | live (orchestrator): serve and `schedule:work` as two processes, a runner online, a loop due | the runner receives `session/prompt` within 2 s of the tick (through `runner_wake`) |
| 22a | the hub's listener reconnects | every connected runner is woken once (`RunnerRegistry::wake_all`), so a `runner_wake` lost during the gap costs no prompt |
| 23 | kit unit-free check: `fromRRule(toRRule(r))` for every `recurrencePresets` entry and the AC 11 rule | equal (Storybook story "Round trip" shows each rule and its text) |
| 24 | `describeRecurrence` | "Every hour at :15", "Every day at 9:00", "Every weekday at 9:00", "Every 2 weeks on Mon and Wed at 9:30", "Every month on the 15th at 9:00", "Every month on the last Friday at 17:00", "…, 5 times", "…, until 31 Mar 2027" |
| 25 | whole suite | `just fmt && just verify` clean, zero warnings, no failures beyond Verification row 0 |
| 26 | live on dev.denrei.dev | Verification row 4 |
| 27 | a loop whose only session is closed with an unsent prompt; a loop whose open session is `asking` | the first is not in flight (a tick opens a run); the second is (409 on Run now) |
| 28 | an agent token, `POST …/loops`, `PATCH …/loops/{id}`, `POST …/runs` | 403 |
| 29 | a member of workspace A, `GET /workspaces/A/loops/<a loop of workspace B>` | 404 |
| 30 | an enabled loop, `PATCH {agent_id: null}`, `{instructions: "   "}`, or a `recurrence` whose `UNTIL` has passed | 422 on that field; the loop is unchanged |
| 31 | now 2027-01-04, `PATCH {starts_on: 2020-01-01}` or `POST …/preview` with it; `recurrence: "FREQ=DAILY;BYMINUTE=0;BYMINUTE=1"` | 422 on `starts_on`; 422 on `recurrence` |
| 32 | `POST …/duplicate` | 201; `title` "<title> (copy)", `enabled: false`, `owner` the caller; at 200 loops, AC 2's 422 |
| 33 | `POST …/runs` on a turned-off complete loop / on a draft with no agent | 201 / 422 on `agent_id` |

Tests that need a fixed "now" (ACs 1, 6, 7, 11, 14–16, 19b, 31) pin the clock with the
framework's `travel_to` (`laravel-rust` docs `testing.md:1032-1037`). The due-loop SQL takes
`now` from `laravel::now()` as a bound value, never SQL `now()`, so the pinned clock applies.

## Traps

1. **`RunnerRegistry::wake` only wakes runners in its own process** (`src/runner.rs:173`, an
   in-memory `Notify`). The socket loop (`src/http/handlers/runner.rs:203`) never polls, and
   `run_due_loops` runs in `schedule:work` (`deploy/compose.yaml:68`). `start_session` calls
   `notify_runner` inside its transaction, beside `record_change`
   (`src/actions/agent_sessions.rs:319`), so the wake goes out exactly when the prompt commits.
   `src/hub.rs` turns it into `RunnerRegistry::wake` in the serve process. Without it, scheduled
   prompts sit unsent.
2. **Do not call `start_session` inside the claim transaction.** It opens its own transaction
   and locks the workspace row (`src/actions/agent_sessions.rs:290-298`). Claim each due loop
   with `UPDATE loops SET next_run_at = $next, enabled = ($next IS NOT NULL), updated_at = $now
   WHERE id = $id AND next_run_at = $seen`, and record its `loops` change in the same
   transaction. Setting `enabled` there keeps `loops_enabled_check` true when the rule has
   ended (AC 16). When no row was updated, skip the loop. Then start the session. The claim is the only guard against
   a double run: do not add `without_overlapping` or `on_one_runner`. Prod has no shared cache
   store (`deploy/compose.yaml` sets no `CACHE_STORE`), so their locks would not coordinate, and
   the claim already makes concurrent ticks safe.
3. **Never accept `DTSTART` from the client.** Build it from `starts_on` and the workspace
   timezone. Reject the rule as text before `rrule` parses it: over 500 chars, or any part
   outside the subset (Rules). The parse is the second check, not the first.
4. **Use `rrule::Tz` for time zones, not `laravel::time::tz`.** Runs are computed with
   `rrule`'s chrono-tz, so validation must use the same zone database. A zone that jiff or the
   browser knows and chrono-tz doesn't would pass validation, then fail every run.
5. **`first_line` makes the session title** (`src/actions/agent_sessions.rs:1132`). A loop
   passes `title: Some(loop.title)`; every other caller passes `None` and keeps today's
   behavior.
6. **Migration numbers race the MCP epic** (DEN-452 adds migrations now). Take the next free
   number when writing the file, and check again with `ls database/migrations | tail -3`
   before review.
7. **Live sync needs three pieces** (`src/sync.rs:31`): a `record_change` with model `"loops"`
   in every write, a `"loops"` arm in `load` (`src/hub.rs:238`), and, for Run history, the
   `loop_id` scope in the sessions live patch (`ui/src/features/sessions/sessions-data.ts:205-215`).
8. **The loops list is one query.** Agent, project, owner and the last run come from joins
   and a `LATERAL` subquery on `(loop_id, started_at)`, never one query per row.
9. **`workspaces::update` checks membership, not admin** (`src/http/handlers/workspaces.rs:98-118`).
   The new `timezone` field checks `MemberPolicy::manage` when it is present, because it moves
   every loop. Leave `session_close_days` as it is and file a Denrei issue for it.
10. **The hub listener publishes every notification** (`src/hub.rs:85-90`). Route on
    `notification.channel()` first; a `runner_wake` payload sent to `publish` only logs an
    error. The hub starts only in `serve` (`src/console/serve.rs:56`), which is where the
    wake must land.
11. **`check_options` is a no-op in `schedule:work`** (`src/actions/agent_sessions.rs:1101-1117`):
    that process's `RunnerRegistry` is empty. Loops pass `model: None, effort: None`, so it
    passes; the `Runner` row check (`:293-298`) is the only runner gate. Do not add a model
    or effort to loops in this step.

## Assumptions

| # | Assumption | Check | If false |
|---|---|---|---|
| 1 | `rrule =0.14.0` builds with our toolchain, passes `just audit`, and gives AC 6–7 for `DTSTART;TZID=Europe/Warsaw` | slice 0: add it, `Recurrence` + AC 6, 7, 11 tests, `just verify` | stop and report |
| 2 | `rrule` 0.14 gives a defined result for a nonexistent local time (02:30 on 2027-03-28 in Europe/Warsaw), an ambiguous one (02:30 on 2027-10-31), `BYSETPOS=-1`, and `HOURLY;COUNT=999` within its iteration limit | slice 0: one test per case; record the results under Decisions | if a case errors or loops forever: stop and report |
| 3 | a second `LISTEN runner_wake` on the hub's own connection (`src/hub.rs:216`) delivers to the serve process | AC 22 | stop and report |
| 4 | DEN-358 gives every session Denrei MCP with no loop-side change; DEN-457 gives the project's servers | peer contract 2026-12-20; recheck their status before slice 3 | loops still run, without that MCP access; tell the user |
| 5 | `@base-ui/react` 1.9.0 has `ToggleGroup` (no new npm package) | `rg -l toggle-group node_modules/@base-ui/react` | stop and report |
| 6 | `DocumentEditor` (`packages/denrei-editor`) reads and writes markdown | read its props | use `textarea` from the kit and report |

## Reusability

| Need | Reused |
|---|---|
| open a run | `start_session` (`src/actions/agent_sessions.rs:275`) |
| member and admin checks | `active_membership` (`src/http/handlers/workspaces.rs:149`), `MemberPolicy::manage` (`src/models/workspace_member.rs:22-28`) |
| periodic task | `#[schedule::tasks]` (`src/console/mod.rs:15`) |
| live sync | `record_change` (`src/sync.rs:31`), hub `load` (`src/hub.rs:238`), `useLiveFetch` |
| cross-process signal | the hub's `LISTEN` connection (`src/hub.rs:202-216`) |
| run history list | `SessionList` (`ui/src/features/sessions/SessionList.tsx:33`) |
| pickers and settings rows | `PickerPopover`, `PersonPicker`, `DatePicker`, `OptionSelect`, `SettingsGroup` (kit) |
| dialog | `DialogShell` (kit `app/dialog-shell.tsx`) |
| list chrome | `List`, `ListRow`, `GroupBand`, `ViewHeader`, `Toolbar`, `EmptyState`, `ResponsiveTabs` (kit) |
| date formatting | `date-fns` (kit) |

New: `Recurrence` (no type here parses or iterates RRULEs; `rrule` does, we wrap it to fix
`DTSTART` and the subset); `notify_runner` and the `runner_wake` channel (nothing sends a
signal across processes today); the kit `recurrence.ts`, `RecurrencePicker`,
`RecurrenceDialog` and `toggle-group` (the kit has no recurrence or weekday control).

## Security

- **Untrusted input:** `recurrence` (≤ 500 chars, checked as text against the subset, then
  parsed), `timezone` (≤ 64, must parse), `title` (1–256), `description` (≤ 2,000),
  `instructions` (≤ 100,000). Every id is checked against the workspace (AC 9).
- **Scope:** every query filters by `workspace_id`; a loop id from another workspace returns
  404. Edits need the owner or a manager (AC 4).
- **What a loop can do:** a member who creates a loop gets nothing they can't already do with
  "New session": the same agent, the same runner, the same Denrei MCP scope (DEN-358: the
  runner's whole-workspace token). A loop repeats it unattended, so the smallest gap is one
  hour, and an in-flight loop never starts a second run.
- **Logs:** `loop run failed` logs `loop_id`, `workspace_id` and the error, never the
  instructions.
- **Agents:** agent tokens can't write loops (AC 28), so an agent never owns or starts one.
- **CPU:** every iteration is bounded by the `starts_on` window, `COUNT` ≤ 999 and the
  previous-run anchor (Rules), so neither `preview` nor the scheduler can be made to iterate for
  long.
- **New dependency:** `rrule =0.14.0` (with chrono-tz), checked by `just audit` in slice 0.

## Performance

- **Scheduler:** one indexed query per minute on the partial `(next_run_at) WHERE enabled`
  index, at most `DUE_BATCH` loops. An idle workspace costs nothing.
- **List:** one query, at most 500 rows; `upcoming_runs` is computed only on `show` and
  `preview`, not on `index`.
- **Preview:** the dialog calls `preview` debounced (250 ms) while editing. Opening the picker
  makes no request; it shows the saved `upcoming_runs` (picker budget 33 ms).

## Verification

| # | Kind | Command | Output | Passes when |
|---|---|---|---|---|
| 0 | gating | `DATABASE_URL=postgres://postgres@postgres:5432/denrei just verify` (this host reaches Postgres as `postgres` on `denrei_default`) | issue notes | 2026-12-20 on `9c7c6d0b` plus slice 0 and the kit: exit 0, every test passes, 0 warnings. No known failures. |
| 1 | gating | `just fmt && just verify` | console | zero warnings; `tests/loops.rs` runs; no failures beyond row 0 (AC 25) |
| 2 | gating | `tests/loops.rs` against `9c7c6d0b` | console | every test fails for the right reason (no route, no column) |
| 3 | gating | the diff against Traps 1 and 2: `notify_runner` inside `start_session`'s transaction; no `start_session` inside the claim transaction; the claim sets `enabled` | review note | all hold (hidden from workers) |
| 4 | gating | `just deploy-dev`, then `live-testing`: create a loop due in 2 minutes, turn it on, see the run open and the runner reply; Run now; 409 on a second Run now; timezone change moves "Next in"; light and dark, 375 and 1280 px | issue notes | all hold (hidden from workers: the 2-minute tick, AC 22) |
| 5 | evidence | `EXPLAIN` of the due query and the list query on dev | issue notes | index scans; recorded |

## Workers

Each worker gets only its own brief plus the contract, not the whole plan. Briefs are written
per slice at dispatch; their scopes are fixed here.

- **Slice 0 (orchestrator, sonnet worker):** `rrule` dependency, `Recurrence`, the migration,
  ACs 6, 7, 8, 11, 19b and the Assumption 2 cases. Stops the plan if Assumption 1 or 2 is
  false.
- **Worker A, backend (sonnet or Codex sol):** `src/models/loop_.rs`, `src/actions/loops.rs`,
  `src/http/handlers/loops.rs`, routes, `agent_sessions` changes, `workspaces` timezone, hub
  and `notify_runner`, `src/console/mod.rs`, `src/actions/workspaces.rs`, `tests/loops.rs`.
  ACs 1–21, 22a, 27–33.
- **Worker B, kit (Opus, `claude-opus-5-5` through `delegate_task`):** `toggle-group`, `recurrence.ts`, `RecurrencePicker`,
  `RecurrenceDialog`, their stories. ACs 23, 24. Starts with A; needs only the contract.
- **Worker C, app UI (Opus, `claude-opus-5-5` through `delegate_task`):** `ui/src/features/loops/*`, routes, sidebar, commands, sessions
  filter and `SessionList` props, Settings timezone row, read-only states, the command files,
  the Overview MDX pages, page stories with MSW. Starts after A's API and B land.
- **Worker D, docs (haiku):** `GLOSSARY.md` (first, before A), `docs/spec/loops.md`,
  `docs/spec/agents-and-delegation.md`, `FEATURES.md`.

**Orchestrator:** slice 0; after each worker, `just fmt`, `just verify`; ACs 22, 25, 26;
Verification rows 0–5; a corrective worker for any gap. Hidden checks: rows 3 and 4. Before
each PR goes to the user: a read-only Codex Astra review (`delegate_task`, provider `codex`,
model `gpt-6.3-astra`, `reasoningEffort: high`), its findings fixed. Only the user merges.
The whole epic ships as ONE pull request on `main`, one commit per issue (DEN-503 … DEN-509),
with no Claude attribution. Before handover: two read-only reviews (Codex Astra and Gemini Neon,
both high effort) that also propose simplifications, architecture and idiomatic React and Rust;
the lead applies what makes the code clearer, runs `live-testing` on every happy and reasonable
error path (browser: a Playwright container on `denrei_default`, screenshots out with
`docker cp`), and marks every AC in Denrei with its evidence.

**Contract between A, B and C:** the REST routes and `LoopView` above; `recurrence` is an RRULE
without `DTSTART` in the subset of Rules; `starts_on` is `YYYY-MM-DD`; timestamps are RFC 3339
UTC; `upcoming_runs` has 3 entries or fewer; the error messages in the AC table.

## Manual list

1. Do: set a loop to run every day at a time two minutes ahead and turn it on. Expect: a
   session titled with the loop's title opens on the minute, and the agent replies. Fails if:
   no session opens, or the session waits with an unsent prompt.
2. Do: change the workspace timezone. Expect: the loop's "Next in" moves by the zone offset.
   Fails if: it stays the same.

## Not in this step

- Issue-event triggers (created, updated, triage, comment) with filters: the next loops step.
- Per-loop MCP server selection: rejected 2026-12-20; loops use the project's servers.
- Templates, "Configure with Agent", run feedback (👍/👎), "Ask about this run".
- Auto-disable after repeated failures and the owner notification.
- Loop MCP tools (`loop_list`, `loop_create`): with their first agent user.
- Read-only "MCP servers" section on the loop page: its own issue, blocked by DEN-452 (draft
  PR #38). It reads `GET /workspaces/{slug}/mcp-servers` and keeps the servers with
  `all_projects` or the loop's project in their project ids. The paths may change in that review.
- Per-loop model and effort: loops use the agent's defaults.

## Decisions

1. 2026-12-20: each run opens a new session tagged `agent_sessions.loop_id`; no `loop_runs`
   table.
2. 2026-12-20: Denrei MCP and extra MCP servers come from the MCP epic (DEN-358, DEN-452 → 457),
   per project. Per-loop selection and the `session/prompt.mcp_handles` field were proposed
   and rejected.
3. 2026-12-20: the timezone is a workspace setting.
4. 2026-12-20: schedules are RRULEs, built by a Repeat picker and a Custom recurrence dialog,
   computed by the `rrule` crate (approved). The server accepts only the subset the dialog
   writes, so the client parses every stored rule.
5. 2026-12-20: Loops are a workspace page in the sidebar, per the prototype (no project tab).
6. A scheduled prompt reaches the runner through a `runner_wake` Postgres notification. Running
   the scheduler inside `serve` was rejected: `schedule:work` already exists for periodic work
   (`deploy/compose.yaml:68`), and moving one task out of it would split the schedule in two.
7. Missed ticks are skipped, not replayed; an in-flight loop skips its tick.
8. Run history reuses the Sessions list and opens the session page. The prototype's run
   master-detail pane is not built: the session page already shows the run.
9. "New loop" creates a draft and opens it (prototype behavior), so `agent_id` is nullable and
   a check requires it before the loop turns on.
10. Accepted risk: two "Run now" clicks that race, or a "Run now" that races a tick, can open
    two runs. The in-flight check sits outside `start_session`'s transaction. Two sessions are
    visible and harmless, and serializing them would mean changing `start_session`.
11. Review record (2026-12-20, `9c7c6d0b`):
    - **Passes run:** pre-mortem and integration (one fresh-context reviewer); self-consistency
      and the tree sweep (lead, every cited file:line checked with `sed`/`grep`).
    - **Findings 1 and 2** (no shared cache store; a task name is needed for overlap locks): the
      locks are cut and the claim is the only guard (Trap 2).
    - **Finding 3** (a wake lost during a hub reconnect): `wake_all` (AC 22a).
    - **Finding 4** (`check_options` in `schedule:work`): Trap 11.
    - **Findings 5 and 6** (`UNTIL` type, DST, limits): Rules `UNTIL`, AC 19b, Assumption 2.
    - **Finding 7** (removed owner): Rules, AC 19a.
    - **Finding 8** (in-flight race): accepted risk, Decision 10. A stuck `running` state is
      cleared by `interrupt_lost_turns` (`src/actions/runner_sessions.rs:361`).
    - **Findings 9 and 10** (agent foreign key): removal is soft, so the cascade stays; Rules
      cover removed agents.
    - **Finding 11** (hub routing): Trap 10.
    - **Finding 12** (timezone without an admin check): Trap 9, AC 19.
    - **Finding 13** (files and owners): `routeTree.gen.ts` in Files; AC 22 moved to the
      orchestrator.
    - **Finding 14** (clock): the note under the AC table.
    - **Finding 15** (policy location): Rules.
    - **Pending:** Verification row 0 with Postgres (slice 0: no Postgres on this host).
12. Assumption 2 results (DEN-504, `rrule` 0.14.0): a nonexistent 02:30 (2027-03-28, Warsaw) moves
    forward to 03:30 local; a repeated 02:30 (2027-10-31) runs once, at the first one;
    `BYSETPOS=-1` gives the last Friday; `HOURLY;COUNT=999` returns 999 runs; an hourly rule
    started two years back answers at once. All accepted as the loop behavior.
13. Second review (2026-12-20, Neon, independent; verdict "needs changes"). Each finding went
    to:
    - **1** (closed sessions block a loop; `asking` missed): Rules "In flight", AC 27.
    - **2** (agent tokens can write loops): Rules "Permissions", AC 28.
    - **3** (claim breaks `loops_enabled_check`; no check of the merged result): Trap 2;
      Rules "Every change is checked"; AC 30.
    - **4** (unbounded `starts_on`; the iteration cap): Rules anchor and `starts_on` window;
      AC 31. The preview rate limit was rejected: the bounds already make it cheap.
    - **5** (`UTC` missing from the browser list; the zone database differs): the UI timezone
      row; Trap 4.
    - **6** (`SessionList` not exported, hides closed runs): Files; Run history.
    - **7** (live sync gaps; SQL `now()` with `travel_to`): `reschedule_loops` returns
      `Vec<Change>`; Trap 2; the live-updates line; the note under the AC table.
    - **8** (no `starts_on` control): the kit props and the dialog's "Starts" date.
    - **9** (command and MDX files): Files; Worker C.
    - **10** (duplicate, Run now, foreign ids, read-only UI): Rules; ACs 29, 32 and 33.
    - **11** (wake after commit can drop): Trap 1; `notify_runner` takes the transaction.
    - **12** (`cargo deny`, `set_timezone` placement, `#[default]`, response types, AC
      ranges): Assumption 1, Security, Files, New.

- **Code review (2026-12-20, Codex Astra high and Gemini Neon high, read-only).** Both said
  "needs changes". Where each finding went:
  - Fixed (backend): `HOURLY` with month parts; rules missing parts the picker always emits;
    a local midnight that DST skips or repeats; `jiff` and chrono-tz disagree on zones
    (`today_in`); turning on a loop whose agent or owner was removed; the claim takes locks in
    the opposite order to edits (deadlock); the full view reloaded only for `is_in_flight`;
    the list returns `instructions`; Run history sorted by activity (AC 21); removing the last
    queued prompt left `is_in_flight` stale; `parse_after_run` parsed twice.
  - Fixed (UI): two PATCHes for one schedule save; "Start today" in the browser zone; stale
    preview and the extra preview request on close; a cached loop shown after a 404; state
    leaking between loops (`key`); field errors hidden in toasts and under the description;
    keystrokes re-rendered every row, and the list was not virtualized; every loop session
    change refetched every open detail; `showsEveryStatus` and the positional `useSessions`;
    duplicate `UTC` and aliases with no label; `PrimitivesOverview.mdx`; story run times.
  - Accepted risk: ownership is checked before the action takes the workspace lock, like every
    other handler; the race needs an owner change in the same milliseconds. The scheduler still
    reads owner, agent and workspace per due loop: the batch is bounded and runs off the
    request path once a minute.

- **Sibling-parity round (2026-12-20).** The user rejected "New loop" as a draft-and-navigate
  action: it is a create dialog, as issues, epics and projects do it. A read-only gap audit (Codex
  Astra) compared Loops with sibling features and the prototype; every consistency gap was fixed
  (create dialog, Properties aside, Runs-as states, run availability, row actions, sticky
  collapsible bands, list hotkeys, property commands, session link to its loop, delete and
  rollback behavior, workspace-zone dates, tab title, stories). Left for the user to decide: the
  recent-run strip and 30-day counts in rows, Run history search and trigger, ⌘K loop search,
  extra filters and display options. Templates and event triggers stay out (Not in this step).
- **Round 2 review (Codex Astra and Gemini Neon, high).** All findings fixed except: ownership is
  still checked before the action takes the workspace lock (accepted risk, as before). New rules:
  only a workspace manager gives a loop to another owner; loop titles reject hidden characters;
  a manual run and the scheduler re-check in-flight under the workspace lock.

## Deviations

1. 2026-12-20, DEN-506 (lead): `toggle.tsx` added, because `toggle-group` imports its variants (upstream shadcn, no new package). The picker and dialog take `timeZone` (IANA) instead of `timezoneLabel`, so run times show in the workspace zone, not the browser's. `onPreview` also passes `startsOn`, so a new start date refreshes the preview. The picker takes optional `open` and `onOpenChange`, like the other kit pickers. `recurrence.ts` also exports `defaultRecurrence`, `weekdayNames`, `ordinalNames` and `formatRunTime`.
2. 2026-12-20, DEN-504 (lead accepted):
   - The anchor variant is `Recurrence::parse_after_run(rule, previous_run: Timestamp, timezone)`.
     It takes the previous run as a UTC instant, because a local `DTSTART` would be ambiguous in
     the repeated hour of a clock change.
   - `parse_timezone` validates a zone by parsing a one-line `DTSTART;TZID=<name>` with `rrule`,
     because `rrule` exposes no zone parser and chrono-tz is not a direct dependency. The name is
     first limited to 64 chars of letters, digits and `/ _ - +`.
   - The subset check is stricter than Rules: `BYSETPOS` and `BYMONTHDAY` need `MONTHLY`, and
     `BYDAY` needs `WEEKLY` or `MONTHLY`.
   - The migration is `000045`.
   - Not run on this host: the Rust half of `just audit` (`cargo-audit` is not installed) and every
     database test (no Postgres).
3. 2026-12-20, DEN-505 (lead accepted):
   - `LoopDraft` and `LoopChange` are the `#[laravel::input]` structs (the `EpicChange`
     pattern), so `NewLoopInput` and `LoopInput` don't exist. `instructions` is
     `Sometimes<Option<String>>`, so a draft's instructions can be cleared.
   - `loop_view` returns `Option`, because the hub arm meets loops deleted before the load.
   - `reschedule_loops(workspace_id, timezone)` uses the ambient transaction.
   - The project in `LoopView` is a local `LoopProject` with `ProjectView`'s JSON shape.
     `MemberRef`'s fields are `pub`.
   - `MAX_LOOPS` and `DUE_BATCH` are `u64`.
   - The claim counts affected rows.
   - The hub routes notifications in `handle_notification`.
   - New 422 messages: "Choose a start date within the last year or the next two years."
     (`starts_on`) and "This schedule has no upcoming run." (`recurrence`).
   - `tests/runner_socket.rs` (two `NewSession` literals) and `tests/connection_projects.rs`
     (the `{loop_id}` route placeholder) changed, because the new fields and routes reach
     them.
   - The lead added a timezone check in `workspaces::update` before any write, so a rejected
     timezone no longer leaves `session_close_days` changed.
   - Not automated: AC 22 (two processes; live run) and the hub's reconnect path (`wake_all` is
     tested directly).
