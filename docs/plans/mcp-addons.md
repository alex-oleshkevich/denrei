# Plan: MCP add-ons and Facts (track Denrei's own work in Denrei instead of beads)

Status: draft 2026-12-08, not reviewed. No code. Wave A (issue, epic and relation tools) needs no
approval and can start now. Wave B (Facts) waits for the `facts` schema (decision U1). Running the
beads import is decision U2.

## Goal

The team (the lead, its workers and the user) tracks issues, epics, dependencies and decisions in
Denrei through MCP, the way it uses `bd` today. Every beads command the team uses maps to a Denrei
MCP tool, or is out of scope for a stated reason. Decision memory (`bd remember`) becomes the spec's
Facts feature (`docs/spec/assistant.md:34-38`), scoped to a project, with its own settings page.

## User decisions

**Open, the user decides:**

- **U1. Approve the `facts` table** exactly as in "Schema (needs approval)". Wave B (B2, B3, B5) waits for it.
- **U2. Run the beads import?** Recommendation: yes, after wave A and B3 ship to dev. Target: a new, empty
  project in the team's dev.denrei.dev workspace (key `DEN`, made by the user in the UI). The script
  makes a dry run first; it writes only with `--apply`.
- **U3. When does the team stop using `bd`?** Recommendation: after the import and one day of
  dogfooding. Then task C2 rewrites the beads rules in `AGENTS.md` (§Beads, the `bd` lines in
  §Finishing and "Before writing code") to name the Denrei tools, and the hook that runs `bd prime` is
  removed. Until then both run and beads stays the record.

**Decided by the user (2026-12-08):** decision memory is the Facts feature (`bd memories facts-feature`):
project-scoped one-sentence facts with a kind, a source link, an author, a pin and a superseded-by
link; MCP fact tools; pinned facts and decisions go into agent session prompts; the UI is a "Facts"
row in project settings that opens a page with the list and filters; the import maps `bd memories`
to facts. MCP add-ons and Facts are the top priority.

## Dependencies measured (2026-12-08)

| # | Fact | Measured or assumed | Source |
|---|---|---|---|
| M1 | 7 MCP tools today, one `#[tool_router] impl Denrei` | measured | `src/http/mcp.rs:290-469` |
| M2 | Write tools are those without `read_only_hint`; a read Connection does not list them and gets "This key is read-only." | measured | `src/http/mcp.rs:477-516` |
| M3 | Tool failures are `isError: true` text; validation errors read `field: message` | measured | `src/http/mcp.rs:59-95` |
| M4 | The Connection pins the workspace; `principal()` needs an active membership and does not check `users.kind`, so a Connection whose `user_id` is an agent acts as that agent | measured | `src/http/principal.rs:24-62` |
| M5 | Tests can make an agent token: an agent `users` row, `join(.., "member")`, then `app::actions::connections::create_api_key(workspace_id, agent_id, ..)` | measured | `tests/agents.rs:19-29`, `src/actions/connections.rs:81-102` |
| M6 | Issue, epic and relation writes check only active membership; no role check | measured | `src/http/handlers/epics.rs:41-54`, `src/http/handlers/issue_relations.rs:74-87` |
| M7 | Relation writes live in the HTTP handler, not in an action | measured | `src/http/handlers/issue_relations.rs:20-252` |
| M8 | `NewIssue`/`IssueChange` already carry `priority`, `parent_id`, `epic_id`; MCP passes `None`/`Missing` | measured | `src/actions/issues.rs:25-59`, `src/http/mcp.rs:404-409`, `:436-443` |
| M9 | Priority is 0 none, 1 urgent, 2 high, 3 medium, 4 low | measured | `ui/src/features/issues/issue-icons.tsx:78`, `src/actions/issues.rs:34-35` |
| M10 | Epics have no key; they are found by `epic_id`; `hue` is required on create, the UI default is `indigo` | measured | `src/actions/epics.rs:104-115`, `ui/src/features/epics/NewEpicDialog.tsx:66` |
| M11 | Default statuses: Backlog, Todo, In Progress, Done, Canceled, Duplicate | measured | `src/http/handlers/projects.rs:16-21` |
| M12 | Agent sessions and their first prompt do not exist yet; they are planned in `docs/plans/runner-protocol.md` (draft, not approved), flow 5 at `:1039` | measured | `rg agent_sessions src` is empty |
| M13 | Beads today: 87 open (39 task, 21 feature, 19 bug, 5 epic, 3 chore), 1 in progress, 2 blocked; priorities P1 7, P2 17, P3 58, P4 5; open dependencies: 18 parent-child (all to epics), 17 related (all to epics), 9 blocks (7 to closed beads); 20 with a spec id; 98 memories, median 339 chars, longest 1,535, 93 read as decisions | measured | `bd status`, `bd list --status=open --json`, `bd memories --json` |
| M14 | rmcp lets two `#[tool_router(router = name)]` impl blocks combine with `+` into one `ToolRouter` | assumed (rmcp 3.12 docs); task A1 measures; fallback: tasks A2-A4 run one after another on one file | `Cargo.toml:25` |
| M15 | `laravel::time::civil::Date` parses `YYYY-MM-DD` with `str::parse` | assumed; task A4 measures | `src/actions/epics.rs:5` |
| M16 | `db::raw!` conditions and orderings go into `Issue::query().filter(..)`/`.order_by(..)` | measured (crate docs) | crate `docs/queries.md:695-719` |
| M17 | `bd comments <id> --json` and `bd list --json --status <s>` print JSON | `list` measured; `comments` assumed, task C1 measures | `bd --help` |

## Current state (checked 2026-12-08 on `issues/02-editor`)

- MCP (`src/http/mcp.rs`, 516 lines): `project_list`, `project_get` (statuses, labels, members;
  `:306-320`), `issue_list` (project, status, assignee, delegate, limit; newest update first;
  `:322-376`), `issue_get` (summary, description, comments, relations; `:378-392`), `issue_create`
  (`:394-426`), `issue_update` (`:428-453`), `comment_create` (`:455-468`).
- `IssueSummary` (`src/actions/issues.rs:136-146`) has key, title, type, status, assignee, delegate,
  labels, updated_at; only MCP uses it (`src/http/mcp.rs:203,375,384`).
- Epic actions exist: `epic_view`, `project_epics`, `create_epic`, `update_epic`
  (`src/actions/epics.rs:158-275`). No MCP epic tool (bead dn-lq2).
- Relations: read through `relations_view` (`src/actions/relations.rs:48-72`); add and remove only
  through `PUT`/`DELETE …/relations/{kind}/{other_issue_id}` (`src/routes/web.rs:33-35`), logic in the handler.
- Issue search by title or key with LIKE escaping and a 100-char cap: `search_issues`
  (`src/actions/relations.rs:74-90`).
- No `facts` table, model, action, API or UI. Project settings has one row, Labels
  (`ui/src/routes/$workspace/settings/projects.$key.tsx:60-73`).
- Kit has `List`, `ListRow`, `GroupBand` (`packages/kit/src/components/app/list.tsx`), `RowMenu`
  (`row-menu.tsx`), `SearchField`, `EmptyState` (`chrome.tsx:10`), `Pill` (`pills.tsx:30`), `Checkbox`
  (`settings/controls.tsx:80`), `ConfirmDialog`. It lacks `TabPills` (prototype
  `../tasktracker/ui/src/components/app/chrome.tsx:155`) and `OptionSelect` (prototype
  `../tasktracker/ui/src/components/app/settings/select.tsx:67`).

This plan adds: 7 tools (`epic_get`, `epic_create`, `epic_update`, `relation_add`, `relation_remove`,
`memory_record`, `memory_list`), new parameters on `project_get`, `issue_list`, `issue_create`,
`issue_update`, `issue_get`; the `facts` table with its API, live sync and settings page; a beads
import script. 14 tools in all.

## Beads → Denrei map

| Beads command the team uses | Denrei MCP | Kind |
|---|---|---|
| `bd ready` | `issue_list {filter: "ready"}` (ordered by priority) | extended |
| `bd blocked` | `issue_list {filter: "blocked"}` | extended |
| `bd list --status=open` | `issue_list {filter: "open"}` | extended |
| `bd list --status=in_progress` | `issue_list {status: "In Progress"}` | existing |
| `bd list --parent`, `bd children` | `issue_list {parent: "DEN-4"}` / `issue_list {epic: <epic_id>}` | extended |
| `bd search <q>` | `issue_list {query}` (title and key) | extended |
| `bd show <id>` | `issue_get` (now with priority, epic, parent) | extended |
| `bd create --title --description --type --priority --parent` | `issue_create {…, priority, epic, parent}`; `--parent` on an epic → `epic`, on an issue → `parent` | extended |
| `bd create --type epic` | `epic_create` | new |
| `bd epic status`, list epics | `project_get` (lists epics with state and progress), `epic_get` | extended, new |
| `bd update --claim` | `issue_update {assignee: "me", status: "In Progress"}` | extended |
| `bd update --title/--description/--priority/--assignee/--status/--type` | `issue_update` | extended |
| `bd update --notes`, `bd note`, `bd comment` | `comment_create` | existing |
| `bd create --design/--acceptance/--spec-id` | sections and a `Spec:` line in the description | existing |
| `bd close <id> --reason` | `issue_update {status: "Done"}` then `comment_create {body: reason}` | existing |
| `bd reopen` | `issue_update {status: "Todo"}` | existing |
| `bd dep add <a> <b>` (blocks) | `relation_add {key: a, kind: "blocked_by", other: b}` | new |
| `bd dep add --type related`, `bd duplicate` | `relation_add {kind: "related" / "duplicate_of"}` | new |
| `bd dep remove` | `relation_remove` | new |
| `bd remember "…"`, `bd remember --key k` (update) | `memory_record {kind, text}`; an update is `memory_record {supersedes: <fact_id>}` | new |
| `bd memories <kw>`, `bd recall` | `memory_list {query}` | new |
| `bd forget` | Delete on the Facts page (UI); agents supersede instead | out of MCP: an agent should not erase history |
| `bd prime` | `memory_list {pinned_only: true}` and `issue_list {filter: "ready"}` at session start; for runner sessions the facts go into the first prompt (runner-protocol) | covered |
| `bd defer` | `issue_update {status: "Backlog"}` | existing |
| `bd supersede` (issues) | `relation_add {kind: "duplicate_of"}` | new |
| `bd stats`/`status`, `stale`, `lint`, `preflight`, `orphans`, `doctor` | none | out of scope: beads database health, Denrei has the UI lists |
| `bd dolt push`, `sync`, `vc`, `backup` | none | out of scope: Denrei is the server |
| `bd label` | `issue_update {labels}` (labels must exist) | existing |
| `bd human` | `comment_create` mentioning the person | existing |
| `bd q`, `bd create-form`, `bd edit` | none | out of scope: shortcuts and editors for people |
| `bd delete` (issue) | none | out of scope: deletion stays in the UI (soft delete + restore) |

## Architecture

```
MCP client ──► /mcp (Principal: person or agent, workspace pinned) ──► src/http/mcp/<area>.rs tool
                                                                         │ parse names/keys, cap input
                                                                         ▼
                                       src/actions/{issues,epics,relations,facts}.rs  (transaction,
                                       lock_workspace, membership checks, activity, record_change)
                                                                         ▼
                                       Postgres ──► live sync (hub.rs) ──► open browsers
```

- **Tools stay thin.** A tool resolves names and keys inside the caller's workspace, builds the
  action's input struct, calls the action, and replies with the action's view. All rules (same
  project, members, cycles, date order, relation conflicts) stay in the actions, so the SPA and MCP
  agree.
- **`src/http/mcp.rs` becomes `src/http/mcp/`**: `mod.rs` (service, `ToolError`, `Caller`, parsers,
  `ServerHandler`), `issues.rs` (project, issue, comment tools), `epics.rs`, `relations.rs`,
  `facts.rs`, each with its own `#[tool_router(router = …)]`, combined in `Denrei::new` (M14). This
  keeps files small and lets wave A run in parallel.
- **Relation writes move into `src/actions/relations.rs`** (`add_relation`, `remove_relation`,
  `RequestedKind`, `has_conflict`, `relation_changes`); the handler calls them. No behavior change.
- **Clearing a field over MCP** uses the word `none` (`epic: "none"`, `parent: "none"`,
  `assignee: "none"`, `lead: "none"`, `start_date: "none"`). `me` means the caller. JSON `null` is not
  used because the tool params are `Option<String>` and cannot tell null from missing.
- **Ready and blocked** are worked out in SQL, not stored. An issue is *open* when its status
  category is backlog, unstarted or started; *ready* when the category is backlog or unstarted and no
  open, undeleted issue blocks it; *blocked* when it is open and an open, undeleted issue blocks it.
- **Facts** are rows of their own table, scoped by project, with an author, a kind, an optional
  source (an issue, a comment or an epic) and an optional `superseded_by` link to the fact that
  replaced it. Agents record and supersede; people also edit, pin, change kind and delete on the
  Facts page. No activity rows: `author_id`, `created_at` and the superseded chain are the history.
- **Policy:** every tool acts as `Caller.user_id` in `Caller.workspace_id`; any active member may do
  every issue, epic, relation and fact write (M6), and an agent is a member. Read Connections see
  only read tools (M2).

### Review record

- 2026-12-08: draft by an opus agent for the lead. Not reviewed. A reviewer (Codex astra, or an
  opus agent if Codex is out) reads it before slicing; record the findings and changes here.

## Rust types

### Shared helpers (`src/http/mcp/mod.rs`)

```rust
pub(super) const CLEAR: &str = "none";
pub(super) const CALLER: &str = "me";

/// `None` = leave as is; `Some(None)` = clear; `Some(Some(id))` = set.
pub(super) fn parse_member(caller: &Caller, field: &str, text: Option<&str>) -> Result<Option<Option<Uuid>>, ToolError> {
    match text {
        None => Ok(None),
        Some(CLEAR) => Ok(Some(None)),
        Some(CALLER) => Ok(Some(Some(caller.user_id))),
        Some(text) => Ok(Some(Some(parse_id(field, text)?))),
    }
}

pub(super) fn parse_priority(text: &str) -> Result<i16, ToolError> {
    PRIORITY_NAMES
        .iter()
        .position(|name| name.eq_ignore_ascii_case(text))
        .map(|index| index as i16)
        .ok_or_else(|| invalid("priority must be urgent, high, medium, low or none."))
}
```

`parse_id`, `parse_optional_id`, `parse_type`, `pick`, `project_named`, `issue_keyed`, `status_id`,
`label_ids`, `present`, `reply`, `invalid`, `not_found` move unchanged from `src/http/mcp.rs:99-206`.

### `src/actions/issues.rs` additions

```rust
pub const PRIORITY_NAMES: [&str; 5] = ["none", "urgent", "high", "medium", "low"];

#[derive(Serialize)]
pub struct EpicRef {
    pub epic_id: Uuid,
    pub title: String,
}

#[derive(Serialize)]
pub struct IssueSummary {
    pub key: String,
    pub title: String,
    pub r#type: IssueType,
    pub status: String,
    pub priority: &'static str,
    pub assignee: Option<Person>,
    pub delegate: Option<Person>,
    pub labels: Vec<String>,
    pub epic: Option<EpicRef>,
    pub parent: Option<String>,
    pub updated_at: Timestamp,
}
```

`issue_summaries` (`src/actions/issues.rs:148-214`) loads parents (`Issue::id.is_in(parent_ids)`, then
their project keys in the existing projects query) and epics (`Epic::id.is_in(epic_ids)`) in two more
batched queries: no N+1.

### `src/actions/relations.rs` additions (moved from the handler)

```rust
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RequestedKind {
    Blocks,
    BlockedBy,
    Related,
    DuplicateOf,
}

pub fn contains_pattern(query: &str) -> String; // the escaping of search_issues (:75-83), shared

pub async fn add_relation(
    workspace_id: Uuid,
    actor_id: Uuid,
    project_id: Uuid,
    issue_id: Uuid,
    kind: RequestedKind,
    other_issue_id: Uuid,
) -> laravel::Result<RelationsView>;

pub async fn remove_relation(
    workspace_id: Uuid,
    actor_id: Uuid,
    project_id: Uuid,
    issue_id: Uuid,
    kind: RequestedKind,
    other_issue_id: Uuid,
) -> laravel::Result<()>;
```

Bodies are `issue_relations::update` and `destroy` (`src/http/handlers/issue_relations.rs:88-180`)
with `workspace.id` and `user.id` as arguments; `has_conflict` and `relation_changes` move with them.

`open_blocker` lives in `src/http/mcp/issues.rs`, next to its only user, so tasks A2 and A3 touch
different files:

```rust
fn open_blocker() -> laravel::db::Condition {
    db::raw!("EXISTS (SELECT 1 FROM issue_relations r JOIN issues b ON b.id = r.issue_id JOIN statuses s ON s.id = b.status_id WHERE r.related_issue_id = issues.id AND r.kind = 'blocks' AND b.deleted_at IS NULL AND s.category IN ('backlog', 'unstarted', 'started'))")
}
```

### Tool params (`src/http/mcp/*.rs`)

```rust
// issues.rs
#[derive(Deserialize, schemars::JsonSchema)]
struct ProjectParams {
    /// The project key, such as ENG.
    project: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct IssueListParams {
    /// A project key.
    project: Option<String>,
    /// A status name.
    status: Option<String>,
    /// A member id, or `me`.
    assignee: Option<String>,
    /// An agent id.
    delegate: Option<String>,
    /// An epic id.
    epic: Option<String>,
    /// A parent issue key; lists its sub-issues.
    parent: Option<String>,
    /// Words in the title or key.
    query: Option<String>,
    /// `open`, `ready` (nothing open blocks it; by priority) or `blocked`.
    filter: Option<String>,
    /// At most 100; default 50.
    limit: Option<u64>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct IssueCreateParams {
    /// A project key.
    project: String,
    title: String,
    /// `bug` or `task`.
    r#type: String,
    /// Markdown.
    description: Option<String>,
    /// A status name of the project.
    status: Option<String>,
    /// `urgent`, `high`, `medium`, `low` or `none`.
    priority: Option<String>,
    /// A member id, or `me`.
    assignee: Option<String>,
    /// An agent id.
    delegate: Option<String>,
    /// Label names.
    labels: Option<Vec<String>>,
    /// An epic id of the project.
    epic: Option<String>,
    /// A parent issue key of the project.
    parent: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct IssueUpdateParams {
    /// The issue key, such as ENG-12.
    key: String,
    title: Option<String>,
    /// Markdown.
    description: Option<String>,
    /// `bug` or `task`.
    r#type: Option<String>,
    /// A status name of the project.
    status: Option<String>,
    /// `urgent`, `high`, `medium`, `low` or `none`.
    priority: Option<String>,
    /// A member id, `me` or `none`.
    assignee: Option<String>,
    /// An agent id or `none`.
    delegate: Option<String>,
    /// Label names; replaces the issue's labels.
    labels: Option<Vec<String>>,
    /// An epic id, or `none`.
    epic: Option<String>,
    /// A parent issue key, or `none`.
    parent: Option<String>,
}

// epics.rs
#[derive(Deserialize, schemars::JsonSchema)]
struct EpicIdParams {
    /// An epic id from project_get.
    epic_id: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct EpicCreateParams {
    /// A project key.
    project: String,
    title: String,
    /// Markdown.
    description: Option<String>,
    /// A member id, or `me`.
    lead: Option<String>,
    /// YYYY-MM-DD.
    start_date: Option<String>,
    /// YYYY-MM-DD.
    target_date: Option<String>,
    /// red, orange, amber, green, teal, blue, indigo, purple or pink; default indigo.
    hue: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct EpicUpdateParams {
    /// An epic id from project_get.
    epic_id: String,
    title: Option<String>,
    /// Markdown.
    description: Option<String>,
    /// A member id, `me` or `none`.
    lead: Option<String>,
    /// YYYY-MM-DD or `none`.
    start_date: Option<String>,
    /// YYYY-MM-DD or `none`.
    target_date: Option<String>,
    /// A color name.
    hue: Option<String>,
}

// relations.rs
#[derive(Deserialize, schemars::JsonSchema)]
struct RelationParams {
    /// The issue key, such as ENG-12.
    key: String,
    /// `blocks`, `blocked_by`, `related` or `duplicate_of`.
    kind: String,
    /// The other issue's key.
    other: String,
}

// facts.rs
#[derive(Deserialize, schemars::JsonSchema)]
struct FactRecordParams {
    /// A project key.
    project: String,
    /// One sentence.
    text: String,
    /// decision, constraint, user, metric, risk or question.
    kind: String,
    /// Pin it.
    #[serde(default)]
    pinned: bool,
    /// The id of the fact this one replaces.
    supersedes: Option<String>,
    /// The issue key it comes from.
    source_issue: Option<String>,
    /// The comment id it comes from.
    source_comment_id: Option<String>,
    /// The epic id it comes from.
    source_epic_id: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct FactListParams {
    /// A project key.
    project: String,
    /// One kind.
    kind: Option<String>,
    /// Only pinned facts.
    #[serde(default)]
    pinned_only: bool,
    /// Words in the text.
    query: Option<String>,
    /// Also replaced facts.
    #[serde(default)]
    include_superseded: bool,
    /// At most 200; default 100.
    limit: Option<u64>,
}
```

### Facts (`src/models/fact.rs`, `src/actions/facts.rs`)

```rust
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum FactKind {
    Decision,
    Constraint,
    User,
    Metric,
    Risk,
    Question,
}

#[model]
pub struct Fact {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub project_id: Uuid,
    pub kind: FactKind,
    pub text: String,
    #[default]
    pub is_pinned: bool,
    pub author_id: Uuid,
    pub source_issue_id: Option<Uuid>,
    pub source_comment_id: Option<Uuid>,
    pub source_epic_id: Option<Uuid>,
    pub superseded_by: Option<Uuid>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

const FACT_TEXT_CHARS: u64 = 2000;
const FACTS_PER_PROJECT: i64 = 1000;
const DEFAULT_FACT_LIMIT: i64 = 100;
const MAX_FACT_LIMIT: i64 = 200;
const PROMPT_MEMORIES: i64 = 50;

#[laravel::input]
#[validate(authenticated)]
pub struct NewFact {
    #[validate(required, max_length(2000))]
    pub text: String,
    pub kind: FactKind,
    pub is_pinned: Option<bool>,
    pub supersedes_fact_id: Option<Uuid>,
    pub source_issue_id: Option<Uuid>,
    pub source_comment_id: Option<Uuid>,
    pub source_epic_id: Option<Uuid>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct FactChange {
    #[validate(required, max_length(2000))]
    pub text: Sometimes<String>,
    pub kind: Sometimes<FactKind>,
    pub is_pinned: Sometimes<bool>,
}

pub struct FactFilter {
    pub kind: Option<FactKind>,
    pub is_pinned_only: bool,
    pub query: Option<String>,
    pub include_superseded: bool,
    pub limit: i64,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum FactSource {
    Issue { issue_id: Uuid, key: String, title: String },
    Comment { comment_id: Uuid, issue_id: Uuid, key: String },
    Epic { epic_id: Uuid, title: String },
}

#[derive(Serialize)]
pub struct FactView {
    pub fact_id: Uuid,
    project_id: Uuid,
    kind: FactKind,
    text: String,
    is_pinned: bool,
    author: Person,
    source: Option<FactSource>,
    superseded_by: Option<Uuid>,
    created_at: Timestamp,
    updated_at: Timestamp,
}

pub async fn list_facts(workspace_id: Uuid, project_id: Uuid, filter: &FactFilter) -> laravel::Result<Vec<FactView>>;
pub async fn fact_view(workspace_id: Uuid, fact_id: Uuid) -> laravel::Result<Option<FactView>>;
pub async fn create_fact(workspace_id: Uuid, author_id: Uuid, project_id: Uuid, input: NewFact) -> laravel::Result<FactView>;
pub async fn update_fact(workspace_id: Uuid, project_id: Uuid, fact_id: Uuid, change: FactChange) -> laravel::Result<FactView>;
pub async fn delete_fact(workspace_id: Uuid, project_id: Uuid, fact_id: Uuid) -> laravel::Result<()>;
pub async fn memories_prompt(workspace_id: Uuid, project_id: Uuid) -> laravel::Result<String>; // ships with runner-protocol, see Flows 6
```

`create_fact` rules, in its transaction under `lock_workspace`: the project is the workspace's; at
most one source; a source issue is a live issue of the project; a source comment's issue is in the
project; a source epic is in the project; `supersedes_fact_id` names a fact of the project whose
`superseded_by` is null (else `supersedes_fact_id: "This fact was already replaced."`), and gets
`superseded_by` = the new id. Every write records a change with model `facts`; `src/hub.rs:194-246`
gains `"facts" => fact_view(..)`.

`list_facts` order: pinned first, then newest first, then `id`; `limit` capped at
`FACTS_PER_PROJECT`. `query` goes through `contains_pattern` (100 chars, LIKE escaped) on `text`.

## Schema (needs approval: U1)

```sql
CREATE TABLE facts (
    id                uuid PRIMARY KEY,                       -- uuid v7
    workspace_id      uuid NOT NULL,
    project_id        uuid NOT NULL,
    kind              text NOT NULL CHECK (kind IN ('decision','constraint','user','metric','risk','question')),
    text              text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 2000),
    is_pinned         boolean NOT NULL DEFAULT false,
    author_id         uuid NOT NULL REFERENCES users (id),
    source_issue_id   uuid NULL REFERENCES issues (id) ON DELETE SET NULL,
    source_comment_id uuid NULL REFERENCES comments (id) ON DELETE SET NULL,
    source_epic_id    uuid NULL REFERENCES epics (id) ON DELETE SET NULL,
    superseded_by     uuid NULL,
    created_at        timestamptz NOT NULL,
    updated_at        timestamptz NOT NULL,
    FOREIGN KEY (workspace_id, project_id) REFERENCES projects (workspace_id, id) ON DELETE CASCADE,
    UNIQUE (project_id, id),
    FOREIGN KEY (project_id, superseded_by) REFERENCES facts (project_id, id) ON DELETE SET NULL (superseded_by),
    CHECK (num_nonnulls(source_issue_id, source_comment_id, source_epic_id) <= 1),
    CHECK (superseded_by IS NULL OR superseded_by <> id)
);
CREATE INDEX facts_project_id_created_at_index ON facts (project_id, created_at DESC);
```

- The project key pair and the `superseded_by` pair follow `epics` and `issues.epic_id`
  (`database/migrations/0001_01_01_000024_create_epics_table.rs:22-25`, `:43-53`): a fact cannot
  point across projects. Deleting the replacing fact makes the old one current again.
- Sources use plain keys plus an app check (same project), as `issues.parent_id` does
  (`database/migrations/0001_01_01_000010_create_issues_table.rs:29`); a deleted source leaves the
  fact with no source.
- 2,000 characters: the UI asks for one sentence, but imported memories run to 1,535 (M13).
- `is_pinned`, not `pinned`: booleans read as questions (code-style).
- No full-text index: lists are capped at 1,000 per project and `ILIKE` over that is cheap. Add one
  when a project passes the cap.

## API (SPA)

The codebase returns bare arrays from list endpoints (`src/http/handlers/epics.rs:24-39`); facts
follow it.

| Method and path | Body | Result |
|---|---|---|
| `GET /api/workspaces/{slug}/projects/{project_id}/facts` | — | `200 [FactView]`, current and replaced, up to 1,000 |
| `POST …/facts` | `NewFact` | `201 FactView` |
| `PATCH …/facts/{fact_id}` | `FactChange` | `200 FactView` |
| `DELETE …/facts/{fact_id}` | — | `204` |

Each handler: `active_membership(&slug, user.id)` or 404 (`src/http/handlers/epics.rs:31-33`), then
the action. Another workspace's project or fact is 404; validation is 422 with field errors.

## MCP tools

All replies are `structuredContent`; all failures are tool errors (`isError: true`) with one line of
text. "Not found." for keys and ids outside the caller's workspace, never a different message.

### `project_get` (extended)

Adds `epics` (`project_epics`, `src/actions/epics.rs:158-162`, up to 200), so no `epic_list` tool.

```json
{ "statuses": [{"name": "Backlog", "category": "backlog"}], "labels": ["Backend"],
  "members": [{"user_id": "0193…", "name": "Sam", "kind": "human"}],
  "epics": [{"epic_id": "0193…", "title": "Offline sync", "state": "in_progress", "counted_issues": 6,
             "completed_issues": 2, "lead_id": null, "start_date": null, "target_date": "2027-01-15",
             "hue": "indigo", "description": "…", "project_id": "…", "created_at": "…", "updated_at": "…"}] }
```

### `issue_list` (extended)

`epic` (id), `parent` (key), `query`, `filter`. `filter: "ready"` orders by priority (urgent, high,
medium, low, then none), then newest update; other lists keep newest update first. Errors:
`filter must be open, ready or blocked.`, `Unknown project 'X'.`, `epic must be an id.`, "Not found."
for a parent key outside the workspace.

```json
{ "issues": [{ "key": "DEN-14", "title": "MCP epic tools", "type": "task", "status": "Todo",
  "priority": "high", "assignee": null, "delegate": null, "labels": [],
  "epic": {"epic_id": "0193…", "title": "MCP add-ons"}, "parent": null, "updated_at": "2026-12-08T10:00:00Z" }] }
```

### `issue_get`, `issue_create`, `issue_update` (extended)

Same reply as today (`{issue, description[, comments, relations]}`, `src/http/mcp.rs:201-206`,
`:386-391`) with the wider `IssueSummary`. New params map to `NewIssue`/`IssueChange` fields
`priority`, `epic_id`, `parent_id`, `r#type`. Errors come from the actions: `epic_id: This epic does
not belong to the project.`, `parent_id: The parent must be an issue of this project that is not
deleted.`, `parent_id: An issue cannot be under itself or one of its sub-issues.`, `assignee_id:
Choose a person.` (an agent caller that passes `assignee: "me"`), `priority must be urgent, high,
medium, low or none.`

### `epic_get` (new, read-only)

```json
{ "epic": { "epic_id": "0193…", "title": "MCP add-ons", "state": "planned", "…": "EpicView fields" },
  "issues": [ "IssueSummary, up to 100, newest update first" ] }
```

Errors: `epic_id must be an id.`, "Not found." (another workspace's epic).

### `epic_create`, `epic_update` (new)

Reply `{ "epic": EpicView }`. Map to `NewEpic`/`EpicChange` (`src/actions/epics.rs:104-128`); `hue`
defaults to `indigo`. Errors: `Unknown project 'X'.`, `start_date must be YYYY-MM-DD.`, `hue must be
one of red, orange, amber, green, teal, blue, indigo, purple, pink.`, `target_date: The target date
cannot be before the start date.`, `lead_id: Choose a person.`, `title: …` (over 255), "Not found."

### `relation_add`, `relation_remove` (new)

`relation_add` replies `{ "relations": RelationsView }` (`src/actions/relations.rs:42-46`);
`relation_remove` replies `{ "relations": RelationsView }` after the removal (read again). Errors:
`kind must be blocks, blocked_by, related or duplicate_of.`, `other_issue_id: Choose another issue of
this workspace that is not deleted.`, `other_issue_id: This relation conflicts with one that already
exists.`, `kind: This project has no Duplicate status.`, "Not found." (either key outside the
workspace, or no such relation on remove).

```json
{ "relations": { "issue_id": "0193…", "relations": [{ "kind": "blocked_by",
  "issue": { "issue_id": "…", "project_id": "…", "key": "DEN-3", "title": "Extract relation actions",
             "status_id": "…", "category": "unstarted", "deleted_at": null } }] } }
```

### `memory_record` (new)

Reply `{ "fact": FactView }`. Errors: `kind must be decision, constraint, user, metric, risk or
question.`, `text: …` (empty or over 2,000), `Give one source at most.`, `supersedes_fact_id: This
fact was already replaced.`, `source_issue_id: …`, `Unknown project 'X'.`, "Not found."

```json
{ "fact": { "fact_id": "0193…", "project_id": "…", "kind": "decision",
  "text": "Agents have no roles, only labels.", "is_pinned": true,
  "author": {"user_id": "…", "name": "Sam"},
  "source": {"kind": "issue", "issue_id": "…", "key": "DEN-12", "title": "Agents list"},
  "superseded_by": null, "created_at": "…", "updated_at": "…" } }
```

### `memory_list` (new, read-only)

Reply `{ "facts": [FactView] }`; current facts only unless `include_superseded`. Errors: unknown
kind, unknown project.

## Flows

1. **Pick work.** Agent: `issue_list {project: "DEN", filter: "ready"}` → SQL: workspace, project,
   not deleted, status category backlog or unstarted, `NOT open_blocker()`, order priority then update,
   limit → `issue_summaries` (4 batched queries + 2 new) → reply.
2. **Claim and close.** `issue_update {key: "DEN-14", assignee: "me", status: "In Progress"}` →
   `issue_keyed` → `status_id` by name → `IssueChange{assignee_id: Present(Some(caller)), status_id}` →
   `update_issue` (transaction, membership, kind checks, activity, `record_change`) → reply. Close:
   `issue_update {status: "Done"}`, then `comment_create {body: reason}`.
3. **Plan an epic.** `epic_create {project, title}` → `create_epic` → `epic_id`;
   `issue_create {…, epic: epic_id, priority: "high"}` → `NewIssue{epic_id, priority}` →
   `create_issue` → `epic_write_changes` checks the epic is in the project; `relation_add {key:
   "DEN-15", kind: "blocked_by", other: "DEN-14"}` → `add_relation` (lock, conflict check, insert,
   activity on both issues, changes) → reply.
4. **Record a decision.** `memory_record {project, kind: "decision", text, source_issue: "DEN-12"}` →
   `issue_keyed` → `NewFact` → `create_fact` → `record_change("facts")` → hub → the Facts page shows
   the row. Changing it: `memory_record {…, supersedes: <old fact_id>}` → the old row gets
   `superseded_by`, drops out of `memory_list` and shows "Replaced" on the page when "Show replaced" is on.
5. **Facts page.** Project settings → Facts → `GET …/facts` into the collection → client-side filter
   by kind (`TabPills`), "Pinned only" and "Show replaced" (`Checkbox`), search (`SearchField`);
   grouped by kind (`GroupBand`), pinned first. Row menu: Edit, Change kind, Pin or Unpin, Replace,
   Delete (`ConfirmDialog`). Writes go through `PATCH`/`POST`/`DELETE` and come back by live sync.
6. **Facts in the agent prompt (runner-protocol).** Sessions do not exist yet (M12). When
   runner-protocol flow 5 (`docs/plans/runner-protocol.md:1039`) builds the first prompt
   `DEN-12: <title>\n\n<description>\n\n<link>`, it appends `memories_prompt(workspace_id,
   project_id)`: current facts that are pinned or decisions, pinned first, newest first, at most
   `PROMPT_MEMORIES`, as `Project facts:\n- (decision) <text>` lines; empty when there are none.
   `memories_prompt` ships in that runner-protocol task (no caller before it). Task C3 adds this to
   runner-protocol.md. Until then an agent calls `memory_list {pinned_only: true}`.
7. **Import (U2).** See task C1.

## UI

Library first: `TabPills` and `OptionSelect` port into the kit (task B4); the page composes kit
pieces in `ui/src/features/settings/memories/`. Menu items are text only, no icons. No counters on
groups or filters. The kind icon sits beside the group name and the kind name, never alone.

### Mockup: project settings, 1280 px

```
Settings / Payments
 General ...........................................
 Issues
 ┌──────────────────────────────────────────────────┐
 │ 🏷  Labels      Labels only Payments issues can use   › │
 │ 💡  Facts       Decisions and constraints agents read › │
 └──────────────────────────────────────────────────┘
```

### Mockup: Facts page, 1280 px

```
Facts
Decisions, constraints and open questions about Payments. Agents read the pinned ones and the decisions.
[ Search facts           ]                          [ + Add fact ]
( All ) ( Decisions ) ( Constraints ) ( Users ) ( Metrics ) ( Risks ) ( Open questions )
[ ] Pinned only   [ ] Show replaced
─ ⚖ Decisions ───────────────────────────────────────────────────────────
  📌 Agents have no roles, only labels.                    DEN-12   Sam   ···
     Card payments retry 3 times, then fail.               You       Ana   ···
     Webhooks retry for 24 hours.  [Replaced]              DEN-4     Sam   ···   (muted, Show replaced on)
─ 🔒 Constraints ──────────────────────────────────────────────────────────
     Postgres is the only database.                                  Sam   ···
```

Add fact opens one line under the toolbar: `[ One sentence…        ] [Decision ▾] [Add] [Done]`.

### Mockup: Facts page, 375 px

```
Facts
[ Search facts        ] [+]
( All )( Decisions )( Co…  → scrolls
[ ] Pinned only
[ ] Show replaced
─ ⚖ Decisions ──────────
📌 Agents have no roles,…  ···
   DEN-12 · Sam
```

### States (each a story)

| Block or page | States |
|---|---|
| `Blocks/Settings/FactsPanel` | Loaded with pinned and two kinds; Empty ("No facts yet" / "Agents and people add decisions here."); No match ("No matching facts" / "Try another word or kind."); Show replaced on; Long text (truncates, full text in `title`); Adding; Editing a row |
| `Pages/Settings/ProjectFacts` | Loading (skeleton), Error ("Could not load facts." with Reload), Loaded (MSW), Not found project |
| `Components/TabPills`, `Components/OptionSelect` | autodocs, each state of the prototype stories |

Screenshots at 375 and 1280, light and dark, before the task reports.

## Acceptance criteria

Tests sit in `tests/mcp_issues.rs`, `tests/mcp_epics.rs`, `tests/mcp_relations.rs`, `tests/mcp_facts.rs`
(through `POST /mcp`, helpers in `tests/common/mcp.rs`) and `tests/facts.rs` (REST). Each test
carries its GIVEN/WHEN/THEN block.

```
AC-1  As an agent, I want the ready list, so that I take the most urgent unblocked work.
      GIVEN DEN-1 (Todo, low), DEN-2 (Backlog, urgent), DEN-3 (Todo) blocked by DEN-1, DEN-4 (Done),
      DEN-5 (Todo) blocked by DEN-4 (Done)
      WHEN I call issue_list {project: "DEN", filter: "ready"}
      THEN I get DEN-2, DEN-1, DEN-5 in that order; filter "blocked" gives DEN-3; "open" gives 1, 2, 3, 5
      AND filter "soon" is a tool error "filter must be open, ready or blocked."
      Verify by: tests/mcp_issues.rs ready_lists_unblocked_open_issues_by_priority; live check L1.

AC-2  As an agent, I want to put an issue in an epic or under a parent with a priority, so that the plan's shape is in Denrei.
      GIVEN project DEN with epic E and issue DEN-1
      WHEN I call issue_create {…, epic: E, parent: "DEN-1", priority: "high"}
      THEN the reply's issue has epic {epic_id: E, title}, parent "DEN-1", priority "high"
      AND issue_update {epic: "none", parent: "none"} clears both; issue_list {epic: E} no longer lists it
      AND an epic of another project is "epic_id: This epic does not belong to the project."
      AND a parent that is its own sub-issue is "parent_id: An issue cannot be under itself or one of its sub-issues."
      Verify by: tests/mcp_issues.rs issues_join_epics_and_parents_over_mcp; live check L1.

AC-3  As an agent, I want to search issues, so that I find work before creating a duplicate.
      GIVEN DEN-1 "Fix login 100%" and DEN-2 "Signup"
      WHEN I call issue_list {query: "100%"} and {query: "x" × 500}
      THEN the first lists only DEN-1 (the % is literal); the second is a normal empty list (capped at 100 chars)
      Verify by: tests/mcp_issues.rs search_is_literal_and_capped.

AC-4  As an agent, I want to create, read and change epics, so that I plan without the UI.
      GIVEN project DEN
      WHEN I call epic_create {project: "DEN", title: "MCP add-ons", target_date: "2027-01-15"}, then epic_get, then epic_update {lead: "me", start_date: "2027-02-01"}
      THEN create replies with hue "indigo" and state "planned"; epic_get lists its issues; project_get lists the epic
      AND the update is "target_date: The target date cannot be before the start date."
      AND start_date "15/01/2027" is "start_date must be YYYY-MM-DD."
      Verify by: tests/mcp_epics.rs epics_are_created_read_and_changed; live check L1.

AC-5  As an agent, I want to add and remove relations, so that dependencies live in Denrei.
      GIVEN DEN-1 and DEN-2
      WHEN I call relation_add {key: "DEN-2", kind: "blocked_by", other: "DEN-1"}, then the same with kind "blocks", then relation_remove {key: "DEN-2", kind: "blocked_by", other: "DEN-1"}, then remove again
      THEN the add replies with DEN-1 as blocked_by; the reverse add is "other_issue_id: This relation conflicts with one that already exists."
      AND after the remove issue_get shows no relation; the second remove is "Not found."
      AND both issues' activity has relation.added and relation.removed (the SPA tests in tests/relations.rs stay green)
      Verify by: tests/mcp_relations.rs relations_are_added_and_removed; just test (tests/relations.rs); live check L1.

AC-6  As a member, I want another workspace's data unreachable, so that tenants stay apart.
      GIVEN an issue, an epic, a relation and a fact in "acme", and a write key of "other"
      WHEN that key calls epic_get, epic_update, issue_create {epic: acme epic}, relation_add with an acme key, relation_remove, memory_record {project: "PAY"}, memory_list {project: "PAY"}, issue_list {parent: "PAY-1"}
      THEN each is a tool error ("Not found." or "Unknown project 'PAY'.") and nothing in "acme" changed
      Verify by: one test per file: another_workspaces_epic_is_not_found, …_relation_…, …_fact_…; the mutation check drops the workspace filter in epic lookup and a test fails.

AC-7  As a read-only key holder, I want only read tools, so that a read key never writes.
      GIVEN a read key
      WHEN it lists tools and calls epic_create, relation_add, memory_record
      THEN epic_get and memory_list are listed, the three writes are not, and each call is "This key is read-only."
      Verify by: tests/mcp_epics.rs, tests/mcp_relations.rs, tests/mcp_facts.rs a_read_key_gets_no_…_writes.

AC-8  As an agent (runner Connection), I want to work as myself, so that my writes are attributable.
      GIVEN agent Builder, a member of "acme", with a write key made by create_api_key for Builder
      WHEN it calls issue_create {epic}, relation_add, memory_record
      THEN the issue's reporter, the relation activity actor and the fact's author are Builder
      AND issue_update {assignee: "me"} is "assignee_id: Choose a person."
      Verify by: tests/mcp_facts.rs an_agent_works_as_itself; live check L2 once runner-protocol ships agent Connections.

AC-9  As an agent, I want to record and supersede decisions, so that the team keeps one current answer.
      GIVEN project DEN
      WHEN I call memory_record {kind: "decision", text: "Use Postgres.", source_issue: "DEN-1"}, then memory_record {…, text: "Use Postgres 18.", supersedes: <first>}, then the same supersedes again
      THEN memory_list lists only "Use Postgres 18."; memory_list {include_superseded: true} lists both, the first with superseded_by
      AND the third call is "supersedes_fact_id: This fact was already replaced."
      AND kind "idea" is "kind must be decision, constraint, user, metric, risk or question."; text of 2,001 chars names text; two sources is "Give one source at most."
      Verify by: tests/mcp_facts.rs facts_are_recorded_and_superseded; live check L1.

AC-10 As an agent, I want to filter facts, so that I read only what matters.
      GIVEN pinned decision A, constraint B, question C
      WHEN I call memory_list {pinned_only: true}, {kind: "constraint"}, {query: "post"}
      THEN I get A; B; the facts whose text contains "post", case-insensitive
      Verify by: tests/mcp_facts.rs facts_filter_by_kind_pin_and_text.

AC-11 As a member, I want to manage facts on a page, so that I curate what agents read.
      GIVEN project Payments with facts
      WHEN I open Settings → Payments → Facts, add a fact, edit it, pin it, replace it and delete one
      THEN each change shows in place without reload and reaches a second tab; "Show replaced" shows the replaced one muted with "Replaced"
      AND GET/POST/PATCH/DELETE …/facts on another workspace's project is 404; a 2,001-char text is 422 naming text
      Verify by: tests/facts.rs (REST, tenancy, 422); stories Blocks/Settings/FactsPanel and Pages/Settings/ProjectFacts; live check L3.

AC-12 As the user, I want the open beads in Denrei, so that we switch without losing work.
      GIVEN an empty project DEN and the beads database
      WHEN I run just import-beads DEN, then just import-beads DEN --apply
      THEN the dry run prints each epic, issue, relation, comment and fact it would write and writes nothing
      AND the apply creates 5 epics, the open issues with their epic, priority, status and relations, and 97 facts (schema_version skipped)
      AND a second --apply refuses: "Project DEN is not empty."
      Verify by: a run against a local project (task C1), then the user's run on dev (U2), checked by counts against bd status.
```

Live checks on https://dev.denrei.dev with Claude Code (`claude mcp add --transport http denrei
https://dev.denrei.dev/mcp`, OAuth as the person):

- **L1** In a scratch project: each new and extended tool once on its happy path and once with a bad
  value; the issue page, epic page and Facts page show the changes live.
- **L2** After runner-protocol 4.6: an agent session calls `memory_record` and `relation_add`; the
  author and the activity show the agent.
- **L3** Facts page at 375 and 1280, light and dark: add, edit, pin, replace, delete, filters.

## Phases and tasks

Builders: sonnet for code, haiku for docs. Each task ends with `just fmt`, `just verify`, and stays
under ~400 changed lines (stop and report if not). "∥" marks tasks with disjoint files that may run
at the same time.

### Wave A: no approval needed, starts now

- **A1 Split the MCP module** (sonnet). Pure move: `src/http/mcp.rs` → `src/http/mcp/mod.rs`
  (service, errors, `Caller`, helpers, `ServerHandler`) and `src/http/mcp/issues.rs` (the 7 tools, a
  named `#[tool_router(router = issue_router)]`); measure M14 and combine routers in `Denrei::new`.
  Move `rpc`, `tool`, `tool_names`, `failure_text` from `tests/mcp.rs:19-66` to `tests/common/mcp.rs`.
  Extract `contains_pattern` from `search_issues` (`src/actions/relations.rs:75-83`). Change the
  tool-list test (`tests/mcp.rs:68-101`) to assert both protocol versions list the same tools and
  include the original seven, so later tasks need not touch it. No behavior change. Verify: `just
  test` green, `tests/mcp.rs` unchanged otherwise. Depends on: none. Files: `src/http/mcp*`,
  `src/actions/relations.rs`, `tests/mcp.rs`, `tests/common/mcp.rs`.
- **A2 Issue tools** ∥ A3 ∥ A4 ∥ A5 ∥ B4 (sonnet). `IssueSummary` gains `priority`, `epic`, `parent`
  with batched loads; `PRIORITY_NAMES`, `EpicRef`; `parse_member`, `parse_priority` in `mod.rs`;
  `issue_list` gains `epic`, `parent`, `query`, `filter` (with `open_blocker` defined in
  `src/http/mcp/issues.rs` next to its only user, ready order); `issue_create`/`issue_update` gain
  `priority`, `epic`, `parent`, `type` (update), `me`/`none`; `project_get` gains `epics`
  (`project_epics`). Tests `tests/mcp_issues.rs`. Files:
  `src/actions/issues.rs` (`:136-218` only), `src/http/mcp/issues.rs`, `src/http/mcp/mod.rs`
  (helpers block), `tests/mcp_issues.rs`. Depends on: A1. ACs: AC-1, AC-2, AC-3, AC-6 (issue half),
  AC-8 (assignee line).
- **A3 Relation tools** ∥ (sonnet). Move relation writes into `add_relation`/`remove_relation` in
  `src/actions/relations.rs` (`RequestedKind`, `has_conflict`, `relation_changes` move with them); the
  handler calls them; `src/http/mcp/relations.rs` with `relation_add`, `relation_remove`. Tests
  `tests/mcp_relations.rs`; `tests/relations.rs` unchanged and green. Files:
  `src/actions/relations.rs`, `src/http/handlers/issue_relations.rs`, `src/http/mcp/relations.rs`,
  one router line in `src/http/mcp/mod.rs`, `tests/mcp_relations.rs`. Depends on: A1. ACs: AC-5,
  AC-6, AC-7. Note: `open_blocker` stays out of `relations.rs` so A2 and A3 do not share a file.
- **A4 Epic tools** ∥ (sonnet). `src/http/mcp/epics.rs`: `epic_get`, `epic_create`, `epic_update`
  over `epic_view`, `create_epic`, `update_epic`; date parsing (measure M15) and hue parsing; one
  router line in `src/http/mcp/mod.rs`. Tests `tests/mcp_epics.rs` (the "project_get lists the
  epic" line of AC-4 is asserted in A2's tests). Depends on: A1. ACs: AC-4, AC-6, AC-7. Closes bead dn-lq2.
- **A5 Glossary and spec** ∥ (haiku). `GLOSSARY.md`: add **Fact** ("A one-sentence decision,
  constraint, user need, metric, risk or open question about a project, with its source. A newer
  fact can replace it; the replaced one stays in the history. Pinned facts and decisions go into
  agent prompts. _Avoid_: memory, note"). `docs/spec/mcp-server.md:14-15`: `epic_get` (no
  `epic_list`: `project_get` lists epics), `relation_add`, `relation_remove`, `memory_record`,
  `memory_list`; `docs/spec/assistant.md:34`: one line that plan facts and project facts share the
  kinds. Verify: `rg -n "epic_list" docs/spec` empty. Depends on: none.
- **A6 FEATURES.md** (haiku). Add under Agents: "🚧 MCP add-ons: epics, relations, ready filter,
  issue epic and parent (dn-<bead>)" and "📋 Facts: project decisions for people and agents
  (dn-<bead>)"; flip to ✅ as each wave lands. Depends on: none.

### Wave B: Facts (after U1)

- **B4 Kit: TabPills and OptionSelect** ∥ wave A (sonnet; no schema needed, starts now). Port
  `TabPills` (prototype `components/app/chrome.tsx:155`) into
  `packages/kit/src/components/app/chrome.tsx` and `OptionSelect` (prototype
  `components/app/settings/select.tsx:67`) into `packages/kit/src/components/app/settings/select.tsx`,
  typed props, tokens only, stories per state, autodocs; drop prototype counters. Depends on: none.
- **B2 Facts data and API** (sonnet). Migration `0001_01_01_000025_create_facts_table.rs`,
  `src/models/fact.rs`, `src/actions/facts.rs` (all functions above except `memories_prompt`), REST
  handlers `src/http/handlers/facts.rs` and routes, `"facts"` in `src/hub.rs`. Tests `tests/facts.rs`
  (CRUD, supersede, tenancy, 422, live change recorded). Depends on: U1, A1 (`contains_pattern`).
  ACs: AC-11 (server half).
- **B3 Fact tools** ∥ B5 (sonnet). `src/http/mcp/facts.rs`: `memory_record`, `memory_list`. Tests
  `tests/mcp_facts.rs` incl. the agent principal test. Depends on: B2. ACs: AC-6, AC-7, AC-8, AC-9, AC-10.
- **B5 Facts page** ∥ B3 (sonnet). `ui/src/features/settings/memories/` (`FactsPanel.tsx`,
  `FactRow.tsx`, `AddFactLine.tsx`, `facts-data.ts` with `useProjectFacts` after
  `ui/src/features/issues/epics-data.ts`, stories), route
  `ui/src/routes/$workspace/settings/projects.$key_.facts.tsx` (after `projects.$key_.labels.tsx`),
  the Facts `SettingsRow` in `projects.$key.tsx:60-73`, `ui/src/features/settings/ProjectFacts.page.stories.tsx`
  with MSW, Overview MDX update. Port from prototype `features/plan/views/facts/{index,row,kinds}.tsx`:
  no counts, no menu icons, Delete through `ConfirmDialog` instead of the prototype's undo toast.
  Depends on: B2, B4. ACs: AC-11.
- **B6 Ship and check** (sonnet). `just deploy-dev`; live checks L1 and L3 with Claude Code; close
  the beads. Depends on: A2-A4, B3, B5.

### Wave C: switching over

- **C1 Beads import script** (sonnet). `scripts/import-beads.sh` (bash + jq + curl, like the other
  scripts) and recipe `import-beads project *flags`. It reads `bd list --json` (open, in_progress,
  blocked, deferred), `bd comments <id> --json`, `bd memories --json`, gets a token from `denrei
  token --headers`, and calls the MCP tools, so every write goes through the same validation and
  scoping. Dry run by default; `--apply` writes. Refuses when `issue_list {project, limit: 1}` or
  `memory_list {project, limit: 1}` is not empty. Mapping:
  - epic beads → `epic_create` (title, description + `Imported from beads dn-x.`);
  - other beads → `issue_create`: `bug` stays bug, task/feature/chore → task (the beads type goes in
    the description line); priority P0 urgent, P1 high, P2 medium, P3 low, P4 none; status
    in_progress → In Progress, deferred → Backlog, open and blocked → Todo (blocked comes back from
    relations); parent-child to an epic → `epic`; description = description, then `## Design`,
    `## Acceptance`, `## Notes` sections when set, then `Spec: <spec_id>` and `Imported from beads dn-x.`;
  - comments → `comment_create` with `<author>, <date>:` first;
  - `blocks` between two imported beads → `relation_add {kind: "blocked_by"}`; `related` → `related`;
    a `blocks` or `related` link to an epic → a `Related epic: <title>` line in the description;
    links to closed beads are dropped (a closed blocker blocks nothing) and counted in the summary;
  - memories → `memory_record {kind: "decision", text: "<key>: <value>"}`; `schema_version` is skipped.
    The key stays as a prefix of the text, not a column: plans cite memories by key
    (`docs/plans/epics.md:3`), `memory_list {query: "<key>"}` finds them, and a column used only by a
    one-off import is schema the product does not need. Decision is the kind for all: 93 of 98 read
    as decisions (M13); the rest are fixed on the Facts page with Change kind.
  Verify: a dry run and an apply against a local project; counts match `bd status`. Depends on:
  A2-A4, B3. AC: AC-12. Running it on dev is U2.
- **C2 Rules switch-over** (haiku, after U3). Rewrite `AGENTS.md` §Beads and the `bd` mentions in
  §Finishing to the Denrei tools (the map above); remove the `bd prime` hook from the Claude Code
  settings; `bd remember` → `memory_record`. Depends on: U3.
- **C3 Runner-protocol hook** (haiku, any time). In `docs/plans/runner-protocol.md` flow 5 (`:1039`)
  add the facts block of Flows 6 to the first prompt and name `memories_prompt` in the task that builds
  it. Depends on: none (the runner-protocol plan is a draft; its review sees the line).

### Parallel lanes

```
now:     A1 ──► A2 ∥ A3 ∥ A4 ──► B6
         A5 ∥ A6 ∥ B4 ∥ C3
after U1:              B2 ──► B3 ∥ B5 ──► B6 ──► C1 ──(U2)──► import ──(U3)──► C2
```

## Struck

- ~~`epic_list`~~: `project_get` lists epics; one tool less.
- ~~`epic_delete`, issue delete, `memory_delete` over MCP~~: destructive; the UI keeps them behind a
  confirm. Agents supersede facts instead of deleting them.
- ~~`memory_update` / pin over MCP~~: curating pins is a person's job on the Facts page; `memory_record
  {pinned}` covers an agent that must pin at creation.
- ~~A `reason` param on `issue_update`~~: `comment_create` after the status change does it.
- ~~`type` and `priority` filters on `issue_list`~~: the ready list orders by priority; agents filter
  the rest. Add when asked.
- ~~Description search~~: title and key, as the SPA search; the spec's `search` tool covers bodies later.
- ~~A cursor on `issue_list` and `memory_list`~~: 100 and 200 rows cover today's 87 open beads and 98
  memories (as `docs/plans/agent-access.md` ponytail note).
- ~~A `key` column on facts~~: the key stays in the imported text (C1).
- ~~Activity rows for facts~~: author, time and the superseded chain are the history.
- ~~Importing closed beads~~: history stays in beads; only open work moves.
- ~~Labels for beads types feature and chore~~: no `label_create` tool; the type goes in the description.
- ~~Server `instructions` text replacing `bd prime`~~: AGENTS.md (C2) tells agents what to call.

## Findings outside this plan

- An agent caller that sets a delegate on an unassigned issue fails with `assignee_id: Choose a
  person.`, because `create_issue` and `update_issue` default the assignee to the actor
  (`src/actions/issues.rs:481`, `:559`). It matters once runner-protocol gives agents Connections.
  File a bead: default the assignee only when the actor is a person. Not fixed here (touches the
  shared action and the SPA path).
- `bd memories` holds `dev-live-test-user` with a Clerk test user id and test code. It is Clerk's
  public test code, not a secret, but the C1 dry run is where the user decides to keep it.

## Open questions

- ~~Where does decision memory live?~~ The Facts feature, project-scoped (user, 2026-12-08).
- ~~Separate `epic_list`?~~ No, `project_get` lists epics.
- ~~How to clear a field over MCP?~~ The word `none`; `me` for the caller.
- ~~Ready = which categories?~~ backlog and unstarted with no open blocker; started work is claimed.
- ~~Priority mapping for the import?~~ P0-P3 → urgent-low, P4 → none (beads P4 is backlog, Denrei has no backlog priority).
- ~~Fact text cap?~~ 2,000 characters, for the imported memories; the UI asks for one sentence.
- ~~Import tool language?~~ Bash with jq and curl through the MCP tools, as `scripts/*.sh`; no new dependency.
- ~~Facts in prompts now?~~ No session exists yet; `memories_prompt` ships with runner-protocol (C3).
- Open for the user: U1, U2, U3 at the top.

## Self-consistency check (2026-12-08)

- Every tool named in prose is in the param structs: `issue_list` (`filter`, `epic`, `parent`,
  `query`), `issue_create`/`issue_update` (`priority`, `epic`, `parent`, `type`), `epic_get`
  (`EpicIdParams`), `epic_create`, `epic_update`, `relation_add`/`relation_remove` (`RelationParams`),
  `memory_record` (`supersedes`, sources, `pinned`), `memory_list` (`kind`, `pinned_only`, `query`,
  `include_superseded`, `limit`). 7 + 7 = 14 tools.
- Every `Fact` column is in the SQL and every SQL column in `Fact`; `FactView` exposes `author`
  (from `author_id`) and `source` (from the three source columns).
- `NewFact.supersedes_fact_id` ← `FactRecordParams.supersedes`; `FactFilter.is_pinned_only` ←
  `pinned_only`; `FactChange.is_pinned` ← the page's Pin and Unpin.
- `PRIORITY_NAMES` serves `parse_priority` and `IssueSummary.priority`; `contains_pattern` serves
  `search_issues`, `issue_list.query` and `list_facts`.
- `FACT_TEXT_CHARS` equals the 2,000 in `NewFact`, `FactChange` and the SQL check; `PROMPT_MEMORIES` is
  used only by `memories_prompt`, which ships with runner-protocol.
