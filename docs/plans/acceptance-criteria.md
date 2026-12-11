# Acceptance criteria on issues (epic to file in DEN), plan draft 2026-12-11, approved by the user 2026-12-11 (schema, hard delete, edit keeps status)

Tree sweep ran against commit `2245bcc` plus the uncommitted working tree of 2026-12-11.

## Header

### Schema for approval

The user approves this before anyone builds. One new table. The migration uses the schema builder,
like `database/migrations/0001_01_01_000023_create_runners_table.rs`; raw SQL appears only inside
the check expressions.

Table `acceptance_criteria`: one row for each criterion of an issue.

| Column | Type | Null | Default | Key or constraint |
|---|---|---|---|---|
| `id` | `uuid` | no | set by the model, as for all tables | primary key |
| `workspace_id` | `uuid` | no | | foreign key to `workspaces(id)`, on delete cascade |
| `issue_id` | `uuid` | no | | foreign key to `issues(id)`, on delete cascade |
| `position` | `integer` | no | | check `acceptance_criteria_position_check`: `position >= 0` |
| `text` | `text` | no | | check `acceptance_criteria_text_check`: `char_length(text) between 1 and 500` |
| `status` | `text` | no | `'open'` | check `acceptance_criteria_status_check`: `status in ('open', 'passed', 'failed')` |
| `created_at` | `timestamp` | no | | |
| `updated_at` | `timestamp` | no | | |

- **Index:** `(issue_id, position)`. Every read loads the list of one issue, in order.
- **No other index.** No read filters by `workspace_id` alone. A workspace delete cascades through
  `issues` and the `issue_id` index first.
- **Order:** `position` is 0-based and dense in each issue (0, 1, 2 …). The write action renumbers
  the list in the same transaction, under the workspace lock. Reads order by `position, id`.
  There is no unique index on `(issue_id, position)`: a renumber that moves rows one at a time
  would break it in the middle of the transaction.
- **Delete:** a hard delete. No `deleted_at` column. This is an exception to the soft-delete rule.
  It is the user's decision (Decision 1, open question 1). The reasons:
  1. A criterion is a line of its issue, like a line of the description. It has no list tool, no
     Trashed tab and no meaning outside its issue.
  2. The activity entry `criterion.removed` keeps the text. The toast's Undo creates the
     criterion again at the same place with the same status (with a new id).
  3. A soft delete adds a column, an index, a filter on every read, a purge entry in
     `src/actions/trash.rs:10` and a restore route, for rows that nobody opens in a trash.
  4. When an issue is purged (`src/actions/issues.rs:471`), its criteria go with it through the
     foreign key.
- **No author or "marked by" column.** The activity log records who added, edited, marked or
  removed each criterion, and when.
- **Model:** `AcceptanceCriterion` with `#[model(table = "acceptance_criteria")]`, and the enum
  `CriterionStatus { Open, Passed, Failed }`, in `src/models/acceptance_criterion.rs`.
- **Glossary:** the term "Acceptance criterion" exists, but `GLOSSARY.md:77-81` describes a done
  gate that the decision removes. Slice D rewrites the entry before any code lands.

### Goal, shape and size

- **Goal:** every issue has an ordered list of acceptance criteria. Each criterion has a text and
  the status `open`, `passed` or `failed`. People change them on the issue page (mouse, keyboard and
  ⌘K) and in the peek (mouse and row menu). Agents read them in `issue_get`, write them in `issue_create`,
  and set their status with one `criteria_update` call for each live check. Nothing blocks on
  them.
- **Architecture:** a sub-resource of the issue, like references. One action,
  `change_criteria`, applies a batch (add, change, remove) in one transaction. The REST handlers
  send a batch of one item. The MCP tool sends the agent's whole batch. Live sync sends the
  issue's full list under the model `acceptance_criteria`, keyed by the issue id, as
  `references` does.
- **Closest existing patterns:**
  - backend: `src/http/handlers/references.rs:64-109` (cap, transaction, `record_change`) and
    `src/actions/relations.rs:167-230` (action shared by REST and MCP, activity entries);
  - live sync: `src/hub.rs:302` and `ui/src/features/issues/relations-data.ts:29-75`;
  - UI: `ui/src/features/issues/IssueSubIssues.tsx:121-225` (collapsible section, empty button,
    inline add field);
  - prototype: `../tasktracker/ui/src/components/app/properties.tsx:76-155` (`ItemRow`),
    `../tasktracker/ui/src/components/app/item-state.tsx:25-55` (`CriterionIndicator`),
    `../tasktracker/ui/src/features/issue/IssueMain.tsx:242-328` (the section and its row).
- **Reference class:**
  - `d7baf16` (2026-12-07, issue reference endpoints): 11 files, +1398 lines, backend and tests
    in one commit. It is the same shape: an issue sub-resource with a cap and a live model keyed
    by the issue id.
  - `b9ac630` (2026-12-08, MCP epic, relation and fact tools): 13 files, +2137/−573. Two scope
    fixes followed two days later: `9009f29` (answer 404 for a relation to another project's
    issue) and `753cd0d` (hide relation activity of other projects from a limited key).
  - `dd90a11` (sub-issue row menu and the activity heading): one UI round.
  - Expect two review rounds. The likeliest surprises are the focused-row command context with
    ⌘K open (Trap 1) and project-scoped keys (AC 14, AC 27). Both have tests.
- **Size:** about 1,700 changed lines with tests and stories (A about 650, B about 300, C1 about
  350, C2 about 400, D about 40). This is over the ~400-line limit. The reason: one feature needs
  a table, REST, MCP, live sync, a kit component, a block, wiring and tests. The plan splits it
  into five slices, and each slice stays near or under 650 lines, most of it tests.

If this plan contradicts the tree, stop and report it. The plan is more likely wrong than you
are.

**Do not:**
- add a status gate, a confirmation dialog, a refusal on the API or MCP, or any change to
  `issue_list {filter: "ready" | "blocked"}`;
- add evidence, a review sheet, the states claimed, verified, waived or proposed, a done gate,
  project done settings or a criterion peek (prototype `overlays/DoneGateDialog.tsx`,
  `mock/done-gate.ts`, `features/project-settings/DoneSettings.tsx`,
  `features/issue/evidence-review.tsx`, `overlays/CriterionPeek.tsx`);
- add a progress ring, a "2/5" chip or any tally next to the heading or on issue rows. Do not
  pass `progress` to `CollapsibleSection`;
- put an icon on a menu item or a command;
- add `deleted_at`, unless the user picks a soft delete;
- edit `resources/agent-skill/denrei/**`;
- add criteria to `IssueView`, the issue list payload or `issue_list`;
- add drag and drop.

## Files (only these)

| Slice | Action | File | Change |
|---|---|---|---|
| D | Modify | `GLOSSARY.md` | rewrite the "Acceptance criterion" entry (lines 77-81) |
| 0 | Modify | `FEATURES.md` | one 🚧 line under "## Issues", by the orchestrator after the other task's staged change is committed |
| D | Modify | `docs/spec/README.md` | lines 39-41: no done gate; agents set the status |
| D | Modify | `docs/spec/todos-acceptance-requests.md` | lines 14-18 (fields, agents, claims, done gate); the criteria parts of 40-41 |
| D | Modify | `docs/spec/mcp-server.md` | the write tool list (line 15) gains `criteria_update`; `criteria_claim` goes (lines 19, 28) |
| A | Create | `database/migrations/0001_01_01_000035_create_acceptance_criteria_table.rs` | the table above |
| A | Create | `src/models/acceptance_criterion.rs` | `AcceptanceCriterion`, `CriterionStatus` |
| A | Modify | `src/models/mod.rs` | `mod` and `pub use` |
| A | Create | `src/actions/criteria.rs` | views, inputs, `criteria_view`, `change_criteria` |
| A | Modify | `src/actions/mod.rs` | `pub mod criteria;` |
| A | Create | `src/http/handlers/criteria.rs` | `index`, `store`, `update`, `destroy` |
| A | Modify | `src/http/handlers/mod.rs` | `pub mod criteria;` |
| A | Modify | `src/routes/web.rs` | `criteria_routes`, called beside `reference_routes(route)` (line 230) |
| A | Modify | `src/hub.rs` | one `load` arm, beside line 302 |
| A | Create | `tests/criteria.rs` | REST ACs 1-15 |
| A | Modify | `tests/live.rs` | AC 16, after the references test (lines 798-843) |
| A | Modify | `tests/schema.rs` | AC 17 |
| B | Create | `src/http/mcp/criteria.rs` | `criteria_update` |
| B | Modify | `src/http/mcp/mod.rs` | `mod criteria;`, `+ Self::criteria_router()` in `Denrei::new` (lines 288-298) |
| B | Modify | `src/http/mcp/issues.rs` | `issue_get` adds `criteria`; `issue_create` takes `criteria` |
| B | Create | `tests/mcp_criteria.rs` | MCP ACs 20-26 |
| B | Modify | `tests/mcp_scope.rs` | AC 27, one row in the scoped list (lines 255-290) |
| C1 | Modify | `packages/kit/src/components/app/properties.tsx` | `ItemRow` |
| C1 | Modify | `packages/kit/src/components/app/properties.stories.tsx` | `ItemRow` stories |
| C1 | Modify | `ui/src/commands/registry.ts` | `export type CriterionStatus` only |
| C1 | Create | `ui/src/features/issues/IssueCriteria.tsx` | the block, `CriterionStatusIcon`, `CRITERION_STATUS_LABELS` |
| C1 | Create | `ui/src/features/issues/IssueCriteria.stories.tsx` | `Blocks/Issues/Acceptance criteria` |
| C1 | Modify | `ui/src/features/issues/index.ts` | `export type { CriterionData }` |
| C1 | Modify | `ui/src/test/sample-data.ts` | `sampleCriteria` |
| C2 | Modify | `ui/src/commands/registry.ts` | scope, section, context and the 8 commands |
| C2 | Create | `ui/src/features/issues/criteria-data.ts` | `useIssueCriteria` |
| C2 | Create | `ui/src/features/issues/IssueCriteriaConnected.tsx` | data, commands, undo |
| C2 | Create | `ui/src/features/issues/IssueCriteriaConnected.stories.tsx` | MSW stories |
| C2 | Modify | `ui/src/features/issues/IssuePage.tsx` | `addCriterion`, the section after `{subIssuesSection}` (line 335) |
| C2 | Modify | `ui/src/features/issues/IssuePeekBody.tsx` | the section after the property chips (lines 98-168) |
| C2 | Modify | `ui/src/features/issues/activity-text.ts` | four `criterion.*` cases |
| C2 | Modify | `ui/src/features/issues/activity-text.test.ts` | AC 40 |
| C2 | Modify | `ui/src/features/issues/Issue.page.stories.tsx` | page play tests |
| C2 | Modify | `ui/src/features/issues/IssuePeek.stories.tsx` | one peek story |
| C2 | Modify | `ui/.storybook/preview.tsx` | default `GET …/criteria` handler, beside lines 59-67 |

**Do not modify:**
- `src/actions/issues.rs` and `src/http/handlers/issues.rs`: no gate, no `IssueView` change;
- `src/actions/trash.rs`: no soft delete (unless Decision 1 flips);
- `src/http/principal.rs`: the path check at lines 94-117 already scopes the new routes;
- `ui/src/commands/use-commands.ts`, `hotkeys.ts`, `ui/src/overlays/**`: DEN-157 and DEN-158 own them;
- `packages/kit/src/components/app/collapsible-section.tsx`: use it as it is;
- `resources/agent-skill/**`.

## New

```rust
// database/migrations/0001_01_01_000035_create_acceptance_criteria_table.rs
pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()>;
```

```rust
// src/models/acceptance_criterion.rs
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum CriterionStatus { Open, Passed, Failed }

#[model(table = "acceptance_criteria")]
pub struct AcceptanceCriterion {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub issue_id: Uuid,
    pub position: i32,
    pub text: String,
    pub status: CriterionStatus,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
```

```rust
// src/actions/criteria.rs
pub const CRITERIA_PER_ISSUE: usize = 50;

#[derive(Serialize)]
pub struct CriterionView { criterion_id: Uuid, text: String, status: CriterionStatus }

#[derive(Serialize)]
pub struct CriteriaView { issue_id: Uuid, criteria: Vec<CriterionView> }

#[laravel::input]
#[validate(authenticated)]
pub struct NewCriterion {
    #[validate(required, max_length(500), NoHiddenCharacters)]
    pub text: String,
    pub status: Option<CriterionStatus>,
    #[validate(min_value(0))]
    pub position: Option<i32>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct CriterionChange {
    #[validate(required, max_length(500), NoHiddenCharacters)]
    pub text: Sometimes<String>,
    pub status: Sometimes<CriterionStatus>,
    #[validate(min_value(0))]
    pub position: Sometimes<i32>,
}

#[derive(Default)]
pub struct CriteriaChanges {
    pub add: Vec<NewCriterion>,
    pub change: Vec<(Uuid, CriterionChange)>,
    pub remove: Vec<Uuid>,
}

pub async fn criteria_view(workspace_id: Uuid, issue_id: Uuid) -> laravel::Result<CriteriaView>;

pub async fn change_criteria(
    workspace_id: Uuid,
    actor_id: Uuid,
    project_id: Uuid,
    issue_id: Uuid,
    changes: CriteriaChanges,
) -> laravel::Result<CriteriaView>;
```

`change_criteria` does this, in one `db::transaction`:
1. `lock_workspace`, then `find_live_issue_in_project` (404 for a trashed issue).
2. Load the issue's rows (`workspace_id` and `issue_id`), ordered by `position, id`.
3. Each id in `remove` and `change` must be in the rows, or `abort(404)`.
4. Cap before any write: rows − removed + added > `CRITERIA_PER_ISSUE` gives
   `InvalidInput` on `text`: "This issue has too many acceptance criteria."
5. Remove, then change (text, status, position), then add. A position is clamped to the list.
6. Renumber: write `position` only on rows whose index changed.
7. Activity, one entry for each real change: `criterion.added {criterion_id, text}`,
   `criterion.edited {criterion_id, from, to}`, `criterion.marked {criterion_id, text, from, to}`,
   `criterion.removed {criterion_id, text}`. A move records nothing. A status or text that does
   not change records nothing.
8. `record_change` last: the activity changes and
   `Change { model: "acceptance_criteria", id: issue.id, action: Action::Update }`. When the
   batch writes no row (the same status again, an empty PATCH), skip `record_change`.
9. Return the view built from the list in memory.

```rust
// src/http/handlers/criteria.rs
#[derive(Deserialize)]
pub struct CriterionParams { slug: SlugParam, project_id: Uuid, issue_id: Uuid, criterion_id: Uuid }

pub async fn index(Authenticated(user): Authenticated<User>, Params(params): Params<IssueParams>) -> laravel::Result<Json<CriteriaView>>;
pub async fn store(Authenticated(user): Authenticated<User>, Params(params): Params<IssueParams>, Valid(input): Valid<NewCriterion>) -> laravel::Result<Created<CriteriaView>>;
pub async fn update(Authenticated(user): Authenticated<User>, Params(params): Params<CriterionParams>, Valid(change): Valid<CriterionChange>) -> laravel::Result<Json<CriteriaView>>;
pub async fn destroy(Authenticated(user): Authenticated<User>, Params(params): Params<CriterionParams>) -> laravel::Result<NoContent>;
```

`index` reads with `find_issue_in_project` (a trashed issue stays readable), as
`src/http/handlers/references.rs:59` does.

```rust
// src/routes/web.rs
fn criteria_routes(route: &mut Router);
// GET, POST   /workspaces/{slug}/projects/{project_id}/issues/{issue_id}/criteria
// PATCH, DELETE /workspaces/{slug}/projects/{project_id}/issues/{issue_id}/criteria/{criterion_id}
```

```rust
// src/http/mcp/criteria.rs
#[derive(Deserialize, schemars::JsonSchema)]
struct CriteriaUpdateParams {
    /// The issue key, such as ENG-12.
    key: String,
    /// Criteria to add at the end, in order.
    add: Option<Vec<String>>,
    /// Status changes, each `{criterion_id, status}`; status is `open`, `passed` or `failed`.
    mark: Option<Vec<CriterionMark>>,
    /// Ids of criteria to delete.
    remove: Option<Vec<String>>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct CriterionMark { criterion_id: String, status: String }

fn parse_status(text: &str) -> Result<CriterionStatus, ToolError>;

#[tool_router(router = criteria_router, vis = "pub(super)")]
impl Denrei {
    #[tool(description = "Add, mark or delete an issue's acceptance criteria in one call. Mark sets open, passed or failed.")]
    async fn criteria_update(&self, Parameters(params): Parameters<CriteriaUpdateParams>, caller: Caller) -> ToolResult;
}
```

The tool trims each text and calls `NewCriterion::validate()` on it before the action. It parses
ids with `parse_id("criterion_id", …)`. It replies `{ "criteria": CriteriaView }`.

```tsx
// packages/kit/src/components/app/properties.tsx
export type ItemRowProps = Omit<ComponentProps<"div">, "children"> & {
    indicator: ReactNode
    indicatorLabel?: string
    onIndicatorClick?: MouseEventHandler<HTMLButtonElement>
    text: ReactNode
    meta?: ReactNode
    muted?: boolean
}
export const ItemRow: NamedExoticComponent<ItemRowProps>
```

The port of the prototype `ItemRow` (`properties.tsx:76-155`) changes four things. The row has a
minimum height of `h-prop` and the text wraps, with no `truncate`, because criteria are
sentences. The indicator sits on the first line. The row carries `data-list-row`, so the kit
`List` (`list.tsx:135`) moves focus with ↑ and ↓. `meta` shows on hover, on focus-within and on
coarse pointers. The prototype's row-body button (`onClick`, `render`, which opened a peek) is
dropped.

```tsx
// ui/src/commands/registry.ts  (C1)
export type CriterionStatus = "open" | "passed" | "failed"
```

```tsx
// ui/src/features/issues/IssueCriteria.tsx  (C1)
export type CriterionData = { criterion_id: string; text: string; status: CriterionStatus }
export const CRITERION_STATUS_LABELS: Record<CriterionStatus, string>   // Open, Passed, Failed
export function CriterionStatusIcon({ status }: { status: CriterionStatus }): ReactElement
export type IssueCriteriaProps = {
    criteria: readonly CriterionData[]
    isLoadingError?: boolean
    isAdding: boolean
    editingId?: string
    onAddingChange: (isAdding: boolean) => void
    onEditingChange: (criterion_id: string | undefined) => void
    onAdd: (text: string) => void
    onEdit: (criterion_id: string, text: string) => void
    onMark: (criterion_id: string, status: CriterionStatus) => void
    onFocusChange: (criterion_id: string | undefined) => void
    onRetry?: () => void
    getActions: (criterion: CriterionData) => RowMenuAction[]
}
export const IssueCriteria: NamedExoticComponent<IssueCriteriaProps>
```

`CriterionStatusIcon` ports `CriterionIndicator` (`item-state.tsx:25-46`) for three states only:
`open` is `Circle` (`size-3.5`, `text-fg-tertiary`, stroke 1.75), `passed` is `Check`
(`size-4`, `text-success`, stroke 2.5), `failed` is `X` (`size-4`, `text-error`).

```ts
// ui/src/test/sample-data.ts  (C1)
export const sampleCriteria: CriterionData[]   // 4 items: 2 open, 1 passed, 1 failed; texts from the prototype's mock/data.ts:577-579
```

```ts
// ui/src/commands/registry.ts  (C2)
export type CommandSection = "Navigation" | "General" | "Members" | "Issue" | "Criterion"
export type CommandScope = "global" | "members" | "projects" | "issues" | "issue" | "criterion" | "pages" | "page"
// CommandContext.issue gains:
addCriterion(): void
// CommandContext gains:
criterion?: {
    status: CriterionStatus
    isFirst: boolean
    isLast: boolean
    mark(status: CriterionStatus): void
    edit(): void
    move(offset: -1 | 1): void
    remove(): void
}
```

| id | title | section | scope | hotkey | when |
|---|---|---|---|---|---|
| `issue-add-criterion` | Add criterion | Issue | issue | none | `isLiveIssue` |
| `criterion-mark-passed` | Mark criterion passed | Criterion | criterion | `V` | status ≠ passed |
| `criterion-mark-failed` | Mark criterion failed | Criterion | criterion | `X` | status ≠ failed |
| `criterion-mark-open` | Mark criterion open | Criterion | criterion | `O` | status ≠ open |
| `criterion-edit` | Edit criterion | Criterion | criterion | `Enter` | always |
| `criterion-move-up` | Move criterion up | Criterion | criterion | `Alt+ArrowUp` | not first |
| `criterion-move-down` | Move criterion down | Criterion | criterion | `Alt+ArrowDown` | not last |
| `criterion-delete` | Delete criterion | Criterion | criterion | `Mod+Backspace` | always; `destructive` |

```ts
// ui/src/features/issues/criteria-data.ts  (C2)
export type CriteriaData = { issue_id: string; criteria: CriterionData[] }
export type CriterionChange = { text?: string; status?: CriterionStatus; position?: number }
export function useIssueCriteria(slug: string, project_id: string, issue_id: string): {
    criteria: readonly CriterionData[]
    isReady: boolean
    isLoadingError: boolean
    add(text: string, restore?: { status: CriterionStatus; position: number }): Promise<void>
    change(criterion_id: string, change: CriterionChange): Promise<void>
    remove(criterion_id: string): Promise<void>
    retry(): Promise<void>
}
```

The hook copies `useIssueRelations` (`relations-data.ts:29-75`): `createWorkspaceCollection` with
model `acceptance_criteria`, scope `issue_id`, `getKey: view => view.issue_id`, cached by
`` `${slug}:${issue_id}` `` with `collectionCache`. A status or text `change` and a `remove` write
the expected view first (no client copy of the server's renumber rules), then the server's view.
On failure they call `collection.utils.refetch()` and reject. A `position` change and `add` write
only the server's view when it returns.

```tsx
// ui/src/features/issues/IssueCriteriaConnected.tsx  (C2)
export type IssueCriteriaConnectedProps = {
    workspace: string
    project_id: string
    issue_id: string
    isAdding: boolean
    onAddingChange: (isAdding: boolean) => void
}
export const IssueCriteriaConnected: NamedExoticComponent<IssueCriteriaConnectedProps>
function CriterionCommands({ criterion }: { criterion: NonNullable<CommandContext["criterion"]> }): null
```

## Changed

```rust
// src/models/mod.rs
mod acceptance_criterion;
pub use acceptance_criterion::{AcceptanceCriterion, CriterionStatus};
```

```rust
// src/hub.rs — load(), one arm
"acceptance_criteria" => Some(serde_json::to_value(criteria_view(workspace_id, id).await?)?),
```

```rust
// src/http/mcp/mod.rs — Denrei::new
tool_router: Self::issue_router() + … + Self::memory_router() + Self::criteria_router(),
```

```rust
// src/http/mcp/issues.rs
struct IssueCreateParams { …, /// Acceptance criteria, in order.
    criteria: Option<Vec<String>> }
#[tool(description = "One issue with its description, comments, relations and acceptance criteria.", annotations(read_only_hint = true))]
async fn issue_get(…) -> ToolResult;   // reply gains "criteria": CriteriaView
async fn issue_create(…) -> ToolResult; // after labels (line 417): change_criteria with the adds
```

```tsx
// ui/src/features/issues/IssuePage.tsx
const [isAddingCriterion, setAddingCriterion] = useState(false)
// issueCommands (line 251) gains: addCriterion: () => setAddingCriterion(true)
// IssueMain children, after {subIssuesSection}:
<IssueCriteriaConnected workspace={workspace} project_id={project.project_id} issue_id={issue.issue_id} isAdding={isAddingCriterion} onAddingChange={setAddingCriterion} />
```

```tsx
// ui/src/features/issues/IssuePeekBody.tsx — after the chips block, only when !issue.deleted_at
<IssueCriteriaConnected workspace={workspace} project_id={issue.project_id} issue_id={issue.issue_id} isAdding={isAddingCriterion} onAddingChange={setAddingCriterion} />
```

```ts
// ui/src/features/issues/activity-text.ts — describeActivity, four new cases
case "criterion.added":   // added the criterion “<text>”
case "criterion.edited":  // edited the criterion “<to>”
case "criterion.marked":  // marked “<text>” <to>
case "criterion.removed": // removed the criterion “<text>”
```

Pinned old behavior:
- `GLOSSARY.md:77-81`, `docs/spec/README.md:39-41`, `docs/spec/todos-acceptance-requests.md:14-18`
  and `:40-41` describe a done gate and agents that only claim. Slice D rewrites those lines.
- `docs/spec/mcp-server.md:19` and `:28` list `criteria_claim`. It goes; `criteria_update` joins
  the write list at line 15.
- `tests/mcp.rs:41-49` checks a subset of tool names. It stays green.
- No test pins the `issue_get` description or its keys (checked with `rg` in `tests/`).

No other signature changes.

## Acceptance criteria

### UI state matrix

| # | State | Reachable from | Shown as | Story |
|---|---|---|---|---|
| S1 | before the first fetch returns | page or peek mount | nothing; no layout jump | — |
| S2 | load failed | `GET …/criteria` 500 | header "Acceptance criteria", line "Could not load the acceptance criteria.", ghost button "Retry" | `LoadError` |
| S3 | empty | issue with no criteria | ghost button "+ Add acceptance criteria" below Sub-issues; no section header (the header shows only with rows, while adding, or on a load error) | `Empty` |
| S4 | empty, adding | S3 + button, or ⌘K "Add criterion" | section open, add field focused | `AddingFirst` |
| S5 | mixed | sample data | rows with open, passed and failed glyphs; passed text muted | `Mixed`, `MixedDark` |
| S6 | all passed | every status passed | all green checks; no summary | `AllPassed` |
| S7 | long text | a 500-character text | the row wraps; the glyph stays on line 1 | `LongText` |
| S8 | full | 50 criteria | 50 rows; adding gives the cap toast | `Full`, `PerfMark` |
| S9 | editing | Enter or click on the text | a wrapping text field in place | `Editing` |
| S10 | adding at the end | + in the header | add field under the last row | `Adding` |
| S11 | save failed | PATCH or DELETE 500 | the row returns to the server state; error toast | page story |
| S12 | live change | another tab or an agent | the row changes in place | page story |
| S13 | collapsed | header toggle; stored in `denrei.issue.criteria` | header only; opens while adding or editing | `Collapsed` |
| S14 | trashed issue | issue in the trash | page: the deleted state, no section; peek: no section | — |
| S15 | narrow (375 px) | phone | text wraps; the "···" button always shows (coarse pointer) | every story at 375 |

Struck from the prototype, with the reason:
- the progress ring and "3/5 · 2 verified" summary: a tally (AGENTS.md "no counters");
- "Review claims", the claim and verify pills, evidence chips, the criterion peek: their data does
  not exist (no evidence table, three statuses only);
- "who marked it" avatar: no column holds it; the activity feed shows it;
- states proposed, pending, claimed, verified, waived: the user kept three.

How the port improves on the prototype:
- **Adding:** Enter adds and keeps the field open for the next criterion; Escape closes it and
  focus returns to the + button. ⌘K "Add criterion" opens the field from anywhere on the page.
  The prototype had no add at all.
- **Editing in place:** Enter on a focused row, or a click on its text, turns the text into a
  wrapping field. Enter saves, Escape cancels, blur saves. The prototype opened a peek.
- **Keyboard on rows:** ↑ and ↓ move between rows (kit `List`); V, X and O set the status; Alt+↑
  and Alt+↓ move the row; Mod+Backspace deletes it, with Undo. After each change, focus stays on
  the same row (after a delete: the next row, else the previous row, else the + button).
- **Reorder:** Alt+↑ and Alt+↓, and "Move criterion up" and "Move criterion down" in the row menu
  and ⌘K. The prototype had no reorder.
- **Long text:** rows wrap. The prototype truncated each criterion to one line.

### Acceptance criteria table

| # | Given / when | Then |
|---|---|---|
| 1 | DEN-1 with no criteria; `GET …/issues/{id}/criteria` | 200 `{ "issue_id": <id>, "criteria": [] }` |
| 2 | `POST …/criteria {"text": "  Shows the receipt  "}`, then `{"text": "Totals match"}` | 201 both; the list is `[{criterion_id, text: "Shows the receipt", status: "open"}, {…"Totals match"…}]` in that order |
| 3 | POST with `text` `""`, 501 characters, or `"a\nb"` | 422 with `errors.text`; no row |
| 4 | POST with `status: "done"` or `position: -1` | 422 with `errors.status` or `errors.position` |
| 5 | an issue with 50 criteria; POST one more | 422, `errors.text[0]` = "This issue has too many acceptance criteria."; still 50 rows |
| 6 | three criteria; `POST {"text": "Back", "status": "failed", "position": 0}` | "Back" is first, status `failed`; positions in the table are 0, 1, 2, 3 |
| 7 | `PATCH …/criteria/{c1} {"status": "passed"}`, then the same again | 200 both; c1 is `passed`; the activity has one `criterion.marked` with data `{criterion_id, text, from: "open", to: "passed"}` |
| 8 | `PATCH {"text": "New text"}` on a passed criterion | text changes; status stays `passed`; activity `criterion.edited {criterion_id, from, to}` |
| 9 | criteria [c1, c2, c3]; `PATCH c3 {"position": 0}`, then `PATCH c3 {"position": 99}` | order [c3, c1, c2], then [c1, c2, c3]; positions 0, 1, 2; no activity row for a move |
| 10 | `DELETE …/criteria/{c2}`, then the same again | 204, then 404; the list is [c1, c3] with positions 0, 1; activity `criterion.removed {criterion_id, text}` |
| 11 | c9 belongs to DEN-2; PATCH or DELETE it through DEN-1's URL | 404; c9 does not change |
| 12 | a user who is not a member, or the slug of another workspace | 404 on GET, POST, PATCH and DELETE |
| 13 | DEN-1 is in the trash | GET 200; POST, PATCH and DELETE 404 |
| 14 | key A is limited to project PAY, key R is read-only | A: GET and POST on a PAY issue 200 and 201, on a WEB issue 404; R: GET 200, POST 403 |
| 15 | any POST, PATCH or DELETE that writes a row; then a PATCH that sets the same status again | `workspaces.last_sync_id` grows by exactly 1 (`tests/common/roster.rs:50`); after the no-op PATCH it does not change |
| 16 | an open socket; a criterion row and its change committed (copy `tests/live.rs:798-843`) | the frame's `changes[0].model` = "acceptance_criteria", `data.issue_id` = the issue, `data.criteria[0].text` = the row's text |
| 17 | insert rows with `status = 'done'`, `text = ''`, `position = -1` | each insert fails (`tests/schema.rs`) |
| 18 | DEN-1 has criteria; purge it (`purge_deleted_issues`) | its criteria rows are gone (foreign key cascade) |
| 19 | an issue with failed criteria; `PATCH …/issues/{id} {status_id: <Done>}`; MCP `issue_update {status: "Done"}` | both succeed; no new field, message or check (no gate) |
| 20 | MCP `issue_create {project: "DEN", title: "T", type: "task", criteria: ["A", " B "]}`, then `issue_get` | `criteria.criteria` = [{text: "A", status: "open"}, {text: "B", status: "open"}] in order |
| 21 | MCP `issue_get` on an issue with no criteria | `criteria` = `{ "issue_id": <id>, "criteria": [] }` |
| 22 | criteria A, B; `criteria_update {key, mark: [{criterion_id: A, status: "passed"}, {criterion_id: B, status: "failed"}]}` | reply `criteria.criteria` has A `passed`, B `failed`; the issue activity has two `criterion.marked` |
| 23 | `criteria_update {key, add: ["C"], remove: [A]}` | reply order [B, C] |
| 24 | `mark` status `"done"`; `criterion_id` `"x"` | "status must be open, passed or failed."; "criterion_id must be an id." |
| 25 | `criteria_update {key, add: ["D"], mark: [{criterion_id: <random uuid>, status: "passed"}]}` | "Not found."; `issue_get` shows no "D" (one transaction) |
| 26 | 50 criteria; `criteria_update {add: ["E"]}`; a read-only key calls `criteria_update` | "text: This issue has too many acceptance criteria."; the read key's `tools/list` lacks `criteria_update` and the call answers "This key is read-only." |
| 27 | key limited to PAY; `criteria_update {key: "WEB-1", mark: […]}` and `issue_get {key: "WEB-1"}` | both "Not found." |
| 28 | story `Components/Property rows` `ItemRows` | three rows with three indicators; a click on an indicator calls `onIndicatorClick`; ↓ in a `List` moves focus to the next row; axe clean |
| 29 | story `LongText` (kit and block) at 375 px | the text wraps on several lines; the indicator is on line 1; nothing overflows |
| 30 | block `Empty`; click "Add acceptance criteria"; type "  First  " and Enter, "Second" and Enter, then Escape | `onAdd("First")`, `onAdd("Second")`; the field stays open after each Enter and clears; Escape calls `onAddingChange(false)`; focus is on the + button "Add criterion" |
| 31 | block `Mixed`; click the glyph of an open row and of a passed row | `onMark(<id>, "passed")` and `onMark(<id>, "open")`; the glyph buttons are named "Mark passed" and "Mark open" |
| 32 | block `Mixed`; click a row's text, type, Enter; again, then Escape | `onEditingChange(<id>)`, then `onEdit(<id>, <new text>)`; Escape calls `onEditingChange(undefined)` and the row has focus; a pasted newline becomes a space |
| 33 | block `Mixed`; focus row 2, then focus the "···" menu of row 2; again focus row 2, then move focus into a `role="dialog"` outside the block | `onFocusChange(<id 2>)`; the move to the menu button calls `onFocusChange(undefined)`; the move into the outside dialog makes no call. In a story that renders the block inside a `role="dialog"`, focus moving to another control of that dialog calls `onFocusChange(undefined)` |
| 34 | block `Mixed`; the list loses the focused row (deleted) | focus goes to the next row, else the previous row, else the + button |
| 35 | block `PerfMark`, 50 rows; click a glyph | p95 ≤ `INTERACTION_BUDGET_MS` (8.3 ms); only that row re-renders |
| 36 | page `Pages/Issues/Issue` `CriteriaKeyboard`: focus row 1, press V; ↓ and X; Alt+↑ | PATCH bodies `{"status": "passed"}`, `{"status": "failed"}`, `{"position": 0}`; the glyphs change before the response; the move shows when the response returns. Then V and O at once on row 1: PATCH `{"status": "passed"}`, then `{"status": "open"}`. Enter with focus on the row's "···" button opens the menu and starts no edit |
| 37 | page `CriteriaCommandMenu`: focus row 1, ⌘K, type "failed", Enter | the menu lists "Mark criterion failed" under "Criterion", with no icon; PATCH `{"status": "failed"}` |
| 38 | page `CriteriaAdd`: ⌘K "Add criterion", type "Works offline", Enter | the add field has focus; POST `{"text": "Works offline"}`; the row appears |
| 39 | page `CriteriaSaveFails`: PATCH answers 500; press V on an open row | the glyph returns to open; a toast with the server message, or "Could not save the change" |
| 40 | `activity-text.test.ts` | `criterion.added` → `added the criterion “A”`; `criterion.edited` → `edited the criterion “B”`; `criterion.marked` → `marked “A” passed`; `criterion.removed` → `removed the criterion “A”` |
| 41 | page `CriteriaDeleteUndo`: Mod+Backspace on a failed row 2, then Undo in the toast | DELETE, toast "Criterion deleted" with "Undo"; Undo POSTs `{text, status: "failed", position: 1}` |
| 42 | page `CriteriaLive`: the socket pushes model `acceptance_criteria` for the issue | the page refetches and shows the new status without a reload (copy `IssueReferences.page.stories.tsx:120` `push`) |
| 43 | `IssuePeek` story `PeekShowsCriteria` | the peek shows the section; "Mark criterion failed" in a row's "···" menu sends PATCH `{"status": "failed"}`; a glyph click sends `{"status": "passed"}` |
| 44 | `commands-coverage.test.ts` | passes; the `criterion` scope has the publisher `usePageCommandContext({ criterion })` |
| 45 | whole suite | `just fmt`, then `just verify` with zero warnings |
| 46 | live on dev | the Manual list passes at 375 and 1280, light and dark |
| 47 | docs | `GLOSSARY.md` has the new entry text (Slice D); `FEATURES.md` has the 🚧 line (orchestrator) |

## Traps

1. **⌘K takes focus from the row** (`ui/src/commands/use-commands.ts:32`, `hotkeys.ts:8-25`). The
   `criterion` context exists only while a row is focused. When ⌘K opens, focus moves into
   `role="dialog"` and the row blurs. If the block clears the focus then, ⌘K shows no criterion
   command. On blur, keep the focus id when `relatedTarget` is inside a `[role="dialog"]` or
   `[role="menu"]` that does not contain the row; clear it otherwise. The "does not contain"
   part matters in the peek, whose rows sit inside its own `role="dialog"` (AC 33, 37).
2. **Publish only when the row itself has focus** (`event.target === event.currentTarget`). If a
   child has focus (the glyph button, the "···" button, the edit field), Enter must go to that
   child. `Mod+Backspace` is not ignored in text fields (TanStack `ignoreInputs: 'auto'`,
   `hotkey-manager.d.ts:41-51`), so the context must be gone while the edit field has focus.
3. **`when` is read when hotkeys bind** (`hotkeys.ts:10-13`; `runCommand` checks it again at run
   time). Key `CriterionCommands` by
   `` `${criterion_id}:${status}:${index}` `` so it remounts and the hotkeys rebind, as
   `IssueCommands` does (`IssuePage.tsx:266`, comment at 382).
4. **Two `issue` publishers replace each other** (`Object.assign` in `getCommandContext`,
   `use-commands.ts`). The section must not publish `issue`. The page owns `isAddingCriterion` and
   passes it down.
5. **`addCriterion` is a required field.** `IssuePage.tsx:251` is the only place that builds the
   `issue` context today. Run `rg -n "addSubIssue" ui/src` before the change; every hit gets
   `addCriterion`.
6. **MCP text is not trimmed.** `TrimStrings` trims HTTP bodies only. The MCP tool trims each text
   before `validate()`.
7. **`NoHiddenCharacters` refuses newlines** (`src/rules.rs:34-56`). The UI fields block Enter as
   a newline and turn a pasted newline into a space before they send.
8. **`record_change` comes last** in the transaction (`src/sync.rs:26-27`). Its UPDATE holds the
   workspace row until commit.
9. **A cap check after the inserts** would insert up to the batch size and then roll back. Check
   the count first (step 4 of `change_criteria`).
10. **Renumber in memory, write once.** No unique index exists on `(issue_id, position)`. Write
    only the rows whose position changed. Read with `order_by(position).order_by(id)`.
11. **The hub and the UI must use the same model name**, `acceptance_criteria` (`src/hub.rs:302`
    and the collection's `model`). AC 16 and AC 42 prove it.
12. **The migration number.** Another session may add a migration. Before you create
    `…000035…`, run `ls database/migrations | tail -1`; take the next free number.
13. **`#[model]` table name.** Give `table = "acceptance_criteria"`, as `Activity` does
    (`src/models/activity.rs:5`). Do not rely on a plural rule.
14. **Tests use the public surface only.** `tests/criteria.rs` and `tests/mcp_criteria.rs` call
    HTTP and MCP and count rows with `db::query!`. They do not import `app::actions::criteria` or
    the model. Then they compile on the base commit and fail for the right reason (404, unknown
    tool).
15. **DEN-157 owns `registry.ts`, `IssuePage.tsx`, `IssuePeekBody.tsx` and `Issue.page.stories.tsx`
    in the working tree now.** C1 and C2 start only after DEN-157 is committed.
16. **Focus after a move.** React moves the row's DOM node, and the browser can drop its focus.
    After the list changes, focus the row again by `data-criterion-id` (AC 34, 36).
17. **The peek is a `Sheet`, a `role="dialog"`** (`IssuePeek.tsx:48-49`). `hotkeys.ts:18` runs no
    hotkey without `inOverlay` while a dialog is open, and the peek has no `issue` context
    (DEN-159 adds both). So in the peek: no V, X, O, Enter, Alt+arrow or Mod+Backspace, and no
    ⌘K "Add criterion". The glyph, a click on the text, the + and empty buttons, and the row menu
    (`getActions` builds its own context) all work. Do not change `hotkeys.ts` for this.

## Assumptions

| # | Assumption | Check | If false |
|---|---|---|---|
| 1 | The user approves the schema and Decisions 1 and 2 | the lead asks before slice A starts | stop; change the plan |
| 2 | DEN-157 is committed, with `commandActions` at `use-commands.ts:79` and `RowMenuAction.shortcut` at `row-menu.tsx:32` | `git log --oneline -5` and `rg -n "export function commandActions" ui/src/commands` before C1 | C1 and C2 wait |
| 3 | `#[derive(Enum)]` maps `CriterionStatus` to `text`, as `RelationKind` does (`src/models/issue_relation.rs:7-13`) | `just check` after slice A | stop and report |
| 4 | `create!` and `update!` inside `db::transaction` use the transaction without a `tx` argument, as `references.rs:77-106` shows | AC 25 (the add rolls back) | stop and report |
| 5 | `Option<CriterionStatus>` in a `#[laravel::input]` gives 422 for an unknown value | AC 4 | stop and report |
| 6 | `collection.utils.refetch()` exists (`@tanstack/query-db-collection` `query.d.ts:108-109`) and `useLiveQuery` returns `isLoadingError` and `isReady` (`react-db` `useLiveQuery.d.ts:174`) | `just ui-typecheck` after C2 | stop and report |
| 7 | the `?` sheet and ⌘K group by `section` (`ui/src/overlays/CommandMenu.tsx:50-51`) | AC 37 | report; keep the titles |
| 8 | TanStack hotkeys bind `Enter`, `Alt+ArrowUp` and `Mod+Backspace` on a focused `div` | AC 36, 41 | report; propose other keys to the user |
| 9 | migration `000035` is free | `ls database/migrations \| tail -1` at slice A start | take the next number |

## Reusability

| Need | Reused |
|---|---|
| workspace membership and 404 | `active_membership` (`src/http/handlers/workspaces.rs`), as in `references.rs:56-58` |
| the issue in its project, live or not | `find_live_issue_in_project`, `find_issue_in_project` (`src/actions/issues.rs:323`, `:312`) |
| project-scoped keys on REST | the path check `is_open_to_limited` (`src/http/principal.rs:94-117`, used at `:157`) |
| project-scoped keys on MCP | `issue_keyed` (`src/http/mcp/mod.rs:242`) |
| write lock and sync | `lock_workspace` (`src/actions/members.rs:115`), `record_change` (`src/sync.rs:27`) |
| activity | `record_activity` (`src/actions/activity.rs:38`) |
| text rule | `NoHiddenCharacters` (`src/rules.rs:34`) |
| live push of a per-issue list | the `references` arm (`src/hub.rs:302`), the test `tests/live.rs:798-843` |
| MCP errors and ids | `ToolError`, `parse_id`, `parse_enum`, `reply` (`src/http/mcp/mod.rs:63-130`, `:169`, `:208`) |
| MCP read-only filter | `is_read_only` and `READ_ONLY_MESSAGE` (`src/http/mcp/mod.rs:342`, `:44`) |
| issue_create follow-up write | the labels step (`src/http/mcp/issues.rs:417-426`) |
| live collection in the UI | `createWorkspaceCollection`, `collectionCache` (`ui/src/lib/live/index.ts:30-90`), as in `relations-data.ts:29-75` |
| section, + button, empty button, add field | `CollapsibleSection` (`packages/kit/src/components/app/collapsible-section.tsx:23`), `IssueSubIssues.tsx:121-225` |
| row focus with ↑ and ↓ | kit `List` (`packages/kit/src/components/app/list.tsx:135`) |
| row menu | `RowMenu`, `RowMenuAction` (`row-menu.tsx:17-34`) with `commandActions` (`use-commands.ts:79`) |
| page context publisher | `usePageCommandContext` (`use-commands.ts:32`), the `IssueCommands` pattern (`IssuePage.tsx:383`) |
| wrapping text field that saves on Enter and blur | the title field (`IssueMain.tsx:68-86`) |
| failure text | `failureMessage` (`references-data.ts:27`) |
| undo toast | the relations undo (`IssueRelationsConnected.tsx:20-33`) |
| perf check | `p95ToFrameReady`, `INTERACTION_BUDGET_MS` (`packages/kit/src/test/perf.ts:24`, `:3`) |
| live push in stories | `push` (`IssueReferences.page.stories.tsx:120`) |

New code, and why nothing covers it: the table, the model and `change_criteria` (no ordered child
list exists; pages use a float `sort_order` with `after_page_id`, `src/actions/pages.rs:387-493`,
which is more than a list of at most 50 needs); `ItemRow` (the kit has `PropRow`, a one-line
button, `properties.tsx:24`); the block, the hook and the connector; the MCP tool.

## Security

- **Untrusted input:** `text` from people (HTTP) and agents (MCP). It is required, at most 500
  characters, with no control or invisible characters, and the database checks it again. React
  shows it as plain text, never as Markdown or HTML. `status` is an enum. `position` is ≥ 0 and
  clamped. Ids parse as UUIDs.
- **Tenancy:** every query filters on `workspace_id` and `issue_id`. A criterion id from another
  issue is 404 (AC 11). Non-members get 404 (AC 12).
- **Project-scoped keys:** REST routes sit under `/projects/{project_id}/`, so the existing path
  check refuses other projects (AC 14). MCP goes through `issue_keyed` (AC 27). The activity for
  criteria names no other issue, so `without_relations_outside_scope` needs no change.
- **Read-only keys:** REST writes get 403 from the middleware (`principal.rs:163-165`); MCP hides
  the tool and refuses the call (AC 26).
- **Batch size:** the cap check runs before any write, so a large `add` list costs one count
  (Trap 9). `mark` and `remove` ids must exist among at most 50 rows.
- **Logs:** no criterion text in logs. MCP errors go through `ToolError`.
- **No new dependency, network, file or exec surface.**

## Performance

- **Read:** one indexed query on `(issue_id, position)`, at most 50 rows, per issue page or peek
  open. The page and the peek share one collection (`collectionCache` key).
- **Write:** one transaction: the workspace lock, one issue read, one list read, at most 50 small
  updates (a 50-row move), one activity insert per change, one NOTIFY. No work moves to a job.
- **Hub:** one query per change, as for `references`.
- **UI:** rows are memoized; a status click re-renders one row (AC 35, `PerfMark`). No
  virtualization: at most 50 rows. The section adds no request to the issue list.

## Verification

| # | Kind | Command | Output | Passes when |
|---|---|---|---|---|
| 1 | gating | `just fmt && just verify` | console | zero warnings; `tests/criteria.rs`, `tests/mcp_criteria.rs`, the new `live`, `schema` and `mcp_scope` rows, `activity-text.test.ts`, `commands-coverage.test.ts` and every new story run and pass |
| 2 | gating | copy the new test files onto the base commit, then `just test --test criteria --test mcp_criteria` | console | every new test fails for the right reason: 404 on the route, or "Unknown tool" / no `criteria` key; not a compile or fixture error |
| 3 | gating | `just ui-perf src/features/issues/IssueCriteria.stories.tsx` | console | `PerfMark` p95 ≤ 8.3 ms |
| 4 | gating | Storybook on Tailscale (`just storybook --host $(tailscale ip -4)`): every C1 story at 375 and 1280, light and dark | screenshots | the user approves the block design (the states-first gate) before C2 starts |
| 5 | gating | `just deploy-dev`, then the Manual list by a haiku tester (hidden from workers) | DEN comment with screenshots | every step passes |
| 6 | gating | the orchestrator reads the diff for "no gate": `rg -n "criteri" src/actions/issues.rs src/http/handlers/issues.rs src/http/mcp/issues.rs` | console | hits only in `issue_get` and `issue_create` of `mcp/issues.rs` (AC 19) |
| 7 | evidence | mutation: delete the `issue_id` filter in `criteria_view`, run `just test --test criteria` | DEN comment | AC 11 fails; restore |
| 8 | evidence | mutation: replace `find_live_issue_in_project` with `find_issue_in_project` in `change_criteria` | DEN comment | AC 13 fails; restore |
| 9 | evidence | Lighthouse on `/<ws>/issue/<KEY>` with 10 criteria, on dev | DEN comment | 90+ in each category |

## Workers

Each worker gets only its own brief plus the contract, not the whole plan. Workers edit only; the
orchestrator runs every command. Before sending a brief, the orchestrator runs the
`spec-precision` self-check against the tree.

**Order:** slice 0 (orchestrator) → D, A, B in parallel → C1 when DEN-157 is committed → gate
(Verification 4) → C2 when A, B and C1 pass Verification 1.

**Slice 0 (orchestrator).** Ask the user for Decisions 1 and 2 and the schema. File the epic
"Acceptance criteria" in DEN with its own hue and one issue per slice (A, B, C1, C2, D), with
`blocked_by` relations: C1 by DEN-157; C2 by A, B and C1. When the staged `FEATURES.md` change of
the other task is committed, add under "## Issues": "- 🚧 Acceptance criteria: an ordered list on
each issue with the status open, passed or failed, set by people and agents; MCP
`criteria_update` (plan `docs/plans/acceptance-criteria.md`)". Commit this plan as
`docs/plans/acceptance-criteria.md` and link it from the epic. Check Assumption 9.

**Worker D (haiku, docs).**
- **Hard constraints:** edit only the five files below, and only the lines named. US STE English,
  short sentences. No other wording change. No commands.
- **Objective:** the docs say what the decision says: three statuses, people and agents set them,
  nothing blocks.
- **Files owned:** `GLOSSARY.md`, `docs/spec/README.md`,
  `docs/spec/todos-acceptance-requests.md`, `docs/spec/mcp-server.md`.
- **Steps:**
  1. `GLOSSARY.md:77-81`: replace the entry with:
     "**Acceptance criterion**: A condition an issue must meet, kept as its own record in the
     issue's ordered list. Its status is `open`, `passed` or `failed`. People and agents set the
     status; an agent sets it when it checks its work on a running app. Nothing blocks on it: an
     issue can move to any status while a criterion is open or failed.
     _Avoid_: requirement, AC item"
  2. (none: the orchestrator adds the `FEATURES.md` line, see Slice 0.)
  3. `docs/spec/README.md:39-41`: keep "Todos and acceptance criteria are separate records, never
     description checkboxes." Replace the rest with: "A criterion's status is open, passed or
     failed. People and agents set it. Nothing blocks on it."
  4. `docs/spec/todos-acceptance-requests.md`: line 14 (fields) becomes "- Fields: text (one
     line, at most 500 characters), status `open | passed | failed`, position in the issue's
     list." Line 15 (agents) becomes "- People and agents add, edit, reorder and delete criteria
     and set their status. An agent sets `passed` or `failed` when it checks its work on a running
     app. Nothing blocks on a criterion." Delete lines 16 (reject a claim), 17 (text edit resets)
     and 18 (done gate). Keep line 19 (Definition of Done). In line 40 delete the sentence about
     who verifies criteria; keep the todo part. In line 41 delete the sentence about
     `criteria_claim`; keep the todo part. Leave the evidence text.
  5. `docs/spec/mcp-server.md`: add `criteria_update` after `relation_remove` in the write list
     (line 15). Delete the `criteria_claim` row (line 28) and the words "`criteria_claim`," at
     line 19.
- **ACs delivered:** 47.
- **Stop and report when:** a named line does not hold the text this brief describes.
- **Report back:** each file with the lines changed.
- **Out of scope:** any other doc, the agent skill, the evidence and todo specs.
- **Size:** 4 files, about 35 lines.
- **Hard constraints (again):** only the named lines; no commands.

**Worker A (sonnet, backend).**
- **Hard constraints:** edit only, no commands. Load `code-style`, `database-and-models`,
  `writing-laravel-rust-apps`, `testing`. Migration with `tx.schema()` like `000023`; raw SQL only
  in `check`. No gate on any issue path. No comment unless the code cannot show the fact. Tests use
  HTTP and `db::query!` only (Trap 14).
- **Objective:** the table, the model, `change_criteria`, four REST routes and the live arm, per
  ACs 1-18.
- **Files owned:** the A rows of Files.
- **Steps:**
  1. Read `src/http/handlers/references.rs`, `src/actions/references.rs`,
     `src/actions/relations.rs:167-230`, `src/hub.rs:236-306`,
     `database/migrations/0001_01_01_000017_create_references_tables.rs`, `tests/references.rs`,
     `tests/live.rs:798-843`.
  2. Run Trap 12's check by reading the directory listing the orchestrator gives you.
  3. Write the items under New and Changed for slice A, with the exact names.
  4. Write `tests/criteria.rs` with one test per AC 1-15 and 18-19, each with a GIVEN/WHEN/THEN
     block that names its AC; AC 16 in `tests/live.rs`; AC 17 in `tests/schema.rs`.
  5. Read each AC literal against the code.
- **ACs delivered:** 1-19.
- **Stop and report when:** a cited signature differs; `#[model(table = …)]` or `Enum` does not fit
  the shape in New; the change needs a file you do not own.
- **Report back:** files changed; each AC → the code and the test that answer it; deviations.
- **Out of scope:** MCP, UI, docs, `IssueView`, soft delete.
- **Size:** 13 files; about 250 lines of code and 350 of tests.
- **Hard constraints (again):** edit only; schema builder; no gate; public-surface tests.

**Worker B (sonnet, MCP).**
- **Hard constraints:** edit only, no commands. Load `code-style`, `testing`. Call
  `change_criteria` and `criteria_view` with the Contract signatures; do not write SQL. One
  transaction per tool call (one `change_criteria` call). Tests use MCP and HTTP only.
- **Objective:** `issue_get` shows criteria; `issue_create` takes them; `criteria_update` changes
  them in one call, per ACs 20-27.
- **Files owned:** the B rows of Files.
- **Steps:**
  1. Read `src/http/mcp/mod.rs`, `src/http/mcp/relations.rs`, `src/http/mcp/issues.rs:381-429`,
     `tests/mcp_relations.rs`, `tests/mcp_scope.rs:255-290`.
  2. Write the items under New and Changed for slice B. In `criteria_update`, trim each text,
     build `NewCriterion { text, status: None, position: None }`, call `validate()`; map `mark` to
     `(id, CriterionChange { text: Sometimes::Missing, status: Sometimes::Present(..), position:
     Sometimes::Missing })`; map `remove` with `parse_id`.
  3. In `issue_create`, after the labels step, call `change_criteria` with the adds when
     `criteria` is present.
  4. Write `tests/mcp_criteria.rs` (ACs 20-26) and the AC 27 row.
- **ACs delivered:** 20-27.
- **Stop and report when:** A's `src/actions/criteria.rs` exists and differs from the Contract (if
  it does not exist yet, code against the Contract; the orchestrator compiles after A and B); the
  `tool_router` macro needs a change in `mod.rs` beyond `mod criteria;` and the router sum.
- **Report back:** files changed; each AC → code and test; the final tool names and argument
  shapes for the lead (the agent skill belongs to another session).
- **Out of scope:** REST, the action body, UI, docs, the agent skill.
- **Size:** 5 files; about 120 lines of code and 200 of tests.
- **Hard constraints (again):** edit only; the action is the only write path.

**Worker C1 (sonnet, UI library and block).**
- **Hard constraints:** edit only, no commands. Load `port-component`, `write-stories`,
  `code-style`; run `just storybook-cli skills component-docs` and `… write-stories` output as the
  orchestrator gives it. Port from the named prototype lines; do not write fresh. Kit code has no
  Denrei words ("criterion", "issue"). Typed props. No menu icons. No tally. No `onSelect` in
  feature code (stories may have it).
- **Objective:** kit `ItemRow` and the props-driven `IssueCriteria` block, with stories for every
  state S2-S13 and S15, per ACs 28-35.
- **Files owned:** the C1 rows of Files.
- **Steps:**
  1. Read the prototype `components/app/properties.tsx:76-155`, `item-state.tsx:25-55`,
     `features/issue/IssueMain.tsx:242-328`; the kit `properties.tsx`, `list.tsx:135-160`,
     `collapsible-section.tsx`, `row-menu.tsx`; `IssueSubIssues.tsx:121-225`;
     `IssueMain.tsx:68-86`.
  2. Port `ItemRow` with the four changes under New. Add `ItemRows`, `ItemRowLongText` and
     `ItemRowsDark` to `properties.stories.tsx`.
  3. Add `export type CriterionStatus` to `registry.ts`, nothing else there.
  4. Write `IssueCriteria.tsx`: `CollapsibleSection` titled "Acceptance criteria",
     `storageKey="denrei.issue.criteria"`, `forceOpen` while adding or editing, + button
     "Add criterion"; the empty button "Add acceptance criteria"; `List` labeled "Acceptance
     criteria"; rows as `ItemRow` with `data-criterion-id`, `tabIndex={0}`, a `sr-only` status
     word, the glyph button (Trap 2), and `RowMenu` labeled "Criterion actions" with
     `getActions`; the add field (label "New criterion", placeholder "Criterion, Enter to add",
     `maxLength` 500); the edit field (label "Criterion text"); the load-error line and "Retry";
     the focus rules of Traps 1, 2 and 16.
  5. Write the stories: `Empty`, `AddingFirst`, `Adding`, `Mixed`, `MixedDark`, `AllPassed`,
     `LongText`, `Full`, `Editing`, `Collapsed`, `LoadError`, `PerfMark` (tags `perf`, `!dev`),
     with play tests for ACs 30-35.
  6. Add `sampleCriteria` and the `index.ts` export.
- **ACs delivered:** 28-35.
- **Stop and report when:** DEN-157 is not committed; a kit API differs from the cited lines; the
  block needs data fetching.
- **Report back:** files changed; each AC → code and story; screenshots of each story at 375 and
  1280, light and dark.
- **Out of scope:** data, commands, page wiring, activity text.
- **Size:** 7 files; about 350 lines with stories.
- **Hard constraints (again):** port, don't invent; kit stays generic; no tally, no menu icons.

**Worker C2 (sonnet, UI wiring).**
- **Hard constraints:** edit only, no commands. Same skills as C1. Every action is a registry
  command; menus come from `commandActions`; hotkeys come only from the registry. The section must
  not publish `issue` (Trap 4).
- **Objective:** the commands, the live data hook, the connector, the page and the peek, per ACs
  36-44.
- **Files owned:** the C2 rows of Files.
- **Steps:**
  1. Read `relations-data.ts`, `IssueRelationsConnected.tsx`, `IssueRelationsConnected.stories.tsx`,
     `IssuePage.tsx:240-386`, `IssuePeekBody.tsx`, `registry.ts`, `use-commands.ts`,
     `hotkeys.ts`, `IssueReferences.page.stories.tsx:110-130`, and the approved C1 block.
  2. `rg -n "addSubIssue" ui/src` (Trap 5).
  3. Add the scope, section, context fields and the 8 commands of the New table.
  4. Write `criteria-data.ts`, then `IssueCriteriaConnected.tsx`: the hook; `editingId` and
     `focusedId` state; `CriterionCommands` keyed per Trap 3; `getActions(criterion)` builds that
     row's own context, focused or not, and calls
     `commandActions(CRITERION_COMMAND_IDS, { criterion: rowContext })`; delete with the toast "Criterion
     deleted" and "Undo"; error toasts with `failureMessage`.
  5. Wire the page and the peek (Changed). Add the default handler to `preview.tsx`.
  6. Add the activity cases and tests (AC 40) and the stories for ACs 36-43.
- **ACs delivered:** 36-44.
- **Stop and report when:** `commandActions` or `usePageCommandContext` differ from
  `use-commands.ts:32` and `:79`; the REST shapes differ from the Contract; a hotkey of the table
  collides with one in `registry.ts`.
- **Report back:** files changed; each AC → code and story; screenshots of the page and the peek
  at 375 and 1280, light and dark.
- **Out of scope:** backend, kit, the block's markup (report a needed block change instead).
- **Size:** 11 files; about 400 lines with stories.
- **Hard constraints (again):** registry commands only; no `issue` publisher in the section.

**Orchestrator:** slice 0; after each slice, `just fmt` and `just verify`; Verification 2, 3, 6,
7, 8; the gate (Verification 4) between C1 and C2; `just deploy-dev`; the haiku tester runs the
Manual list (Verification 5, hidden from workers); Lighthouse (Verification 9); a corrective
worker for any gap; stage changed tests and stories; hand the MCP tool names to the lead.

**Contract between workers:**
- REST: `GET|POST /api/workspaces/{slug}/projects/{project_id}/issues/{issue_id}/criteria`,
  `PATCH|DELETE …/criteria/{criterion_id}`. GET, POST and PATCH return
  `{ issue_id, criteria: [{ criterion_id, text, status }] }`; POST is 201; DELETE is 204. POST
  body `{ text, status?, position? }`; PATCH body `{ text?, status?, position? }`.
- Status values: `open`, `passed`, `failed`. Live model: `acceptance_criteria`, change id = the
  issue id, data = the GET body.
- Action: `change_criteria(workspace_id, actor_id, project_id, issue_id, CriteriaChanges) ->
  CriteriaView`; `criteria_view(workspace_id, issue_id) -> CriteriaView`;
  `CRITERIA_PER_ISSUE = 50`; the cap message "This issue has too many acceptance criteria." on
  field `text`.
- MCP: `issue_get` key `criteria` (the GET body); `issue_create` argument `criteria: string[]`;
  `criteria_update {key, add?: string[], mark?: [{criterion_id, status}], remove?: string[]}`
  replies `{ criteria: <GET body> }`.
- Activity kinds and data: `criterion.added {criterion_id, text}`,
  `criterion.edited {criterion_id, from, to}`, `criterion.marked {criterion_id, text, from, to}`,
  `criterion.removed {criterion_id, text}`.
- UI types: `CriterionStatus` in `@/commands`; `CriterionData` in `IssueCriteria.tsx`.

## Manual list

A haiku tester runs this on https://dev.denrei.dev after `just deploy-dev`, with brr and `curl`.
It uses the dev test user, a project with the key `LTAC` and a second project `LTOT`. It keeps
tokens in a file in its scratchpad and never prints them. Each step: do, expect, fails if. Every
screenshot gets a vision review for layout, wrapping, alignment, contrast in dark, focus rings and
any counter or tally.

Setup:
1. Do: in Settings → Connections, create a write key, a read-only key, and a write key limited to
   `LTAC`. Create issues `LTAC-1`, `LTAC-2` and `LTOT-1`. Expect: three tokens, three issues.
   Fails if: a key or an issue is missing.

People, 1280 px, light:
2. Do: open `LTAC-1`. Expect: "Add acceptance criteria" under Sub-issues; no heading, no count.
   Fails if: a section header, a ring or a number shows.
3. Do: click it; type "Shows the receipt", Enter; "Totals match the cart", Enter; "Works
   offline", Enter; Escape. Expect: three open rows in that order; focus on the + button. Fails
   if: the field closes after the first Enter, or the order differs.
4. Do: focus row 1, press V; press ↓, press X. Expect: a green check on row 1, a red X on row 2,
   at once. Fails if: a glyph changes only after a reload.
5. Do: focus row 3, press Alt+↑ twice; reload. Expect: "Works offline" is first after the reload.
   Fails if: the order reverts.
6. Do: focus a row, press Enter, change the text, Enter; reload. Then Enter, type, Escape.
   Expect: the first edit stays; the second is gone. Fails if: either is wrong.
7. Do: focus a row, press ⌘K. Expect: a "Criterion" group with "Mark criterion …", "Edit
   criterion", "Move criterion …", "Delete criterion", with no icons. Choose "Mark criterion
   open". Fails if: the group is missing or the status does not change.
8. Do: open a row's "···" menu. Expect: the same titles with their shortcuts. Choose "Delete
   criterion", then "Undo" in the toast. Expect: the row returns at its place with its status.
   Fails if: it returns at the end or as open.
9. Do: read the activity feed. Expect: "added the criterion “…”", "marked “…” passed", "marked
   “…” failed", "edited the criterion “…”", "removed the criterion “…”". Fails if: a line shows a
   raw kind such as `criterion.marked`.
10. Do: move `LTAC-1` to Done with a failed criterion. Expect: it moves; no dialog, no message.
    Fails if: anything stops or warns.

Agents (MCP with `curl`, JSON-RPC to `/mcp`, headers as in `tests/common/mcp.rs:18-24`):
11. Do: `tools/list` with the write key and the read key. Expect: `criteria_update` only with the
    write key. Fails if: the read key lists it.
12. Do: `issue_get {key: "LTAC-1"}`. Expect: `criteria.criteria` matches the page (ids, text,
    status, order). Fails if: anything differs.
13. Do: keep `LTAC-1` open in the browser; call `criteria_update` to mark one criterion `failed`
    and one `passed`. Expect: the page changes within 2 s without a reload; the activity names the
    key's user. Fails if: a reload is needed.
14. Do: `issue_create {project: "LTAC", title: "LT criteria", type: "task", criteria: ["A",
    "B"]}`; open the new issue. Expect: two open rows, A then B. Fails if: missing or in another
    order.
15. Do: `criteria_update` with `add: ["C"]` and `remove: [<A>]` in one call. Expect: B, C.
    Fails if: A remains or C is missing.

Peek:
16. Do: open `LTAC-1` in the peek from the issue list; click a glyph; choose "Mark criterion
    failed" in a row menu; click a text and edit it. Expect: the section shows and each change
    saves. Fails if: the section is missing or a change does not save. (Hotkeys in the peek come
    with DEN-159.)

Error paths:
17. Do: REST POST a 501-character text with `curl`. Expect: 422. In the UI the field stops at 500
    characters. Fails if: 201, or the field takes 501.
18. Do: add 50 criteria to `LTAC-2` with one `criteria_update`, then add one in the UI and one with
    MCP. Expect: the toast "This issue has too many acceptance criteria."; MCP "text: This issue
    has too many acceptance criteria.". Fails if: a 51st row exists.
19. Do: `criteria_update` with status "done"; with an unknown id plus `add: ["X"]`. Expect:
    "status must be open, passed or failed."; "Not found." and no "X". Fails if: "X" exists.
20. Do: with the `LTAC`-only key: `issue_get {key: "LTOT-1"}` and REST GET of `LTOT-1`'s criteria.
    Expect: "Not found." and 404. Fails if: any data comes back.
21. Do: with the read-only key: REST POST a criterion; MCP `criteria_update`. Expect: 403; "This key
    is read-only.". Fails if: a row is created.
22. Do: trash `LTAC-2`; REST POST a criterion; restore it; POST again. Expect: 404, then 201.
    Fails if: the first POST succeeds.
23. Do: with brr `block_requests` on `*/criteria/*`, press V on an open row. Expect: the glyph
    returns to open and an error toast shows. Fails if: the glyph stays passed.

Visual:
24. Do: screenshots at 375 and 1280, light and dark, of: the empty state, the mixed list with one
    500-character text, the add field, the edit field, ⌘K with the Criterion group, the row menu,
    the peek. Expect: text wraps, glyphs align with line 1, the "···" button is reachable at 375,
    green and red read clearly in dark, focus rings show, no counter or tally anywhere. Fails if:
    any of these is wrong.

Cleanup:
25. Do: revoke the three keys; move the test issues to the trash. Post the results as a comment on
    the epic, with the screenshot names.

## Not in this step

- drag and drop to reorder (keyboard and the row menu cover it; `@dnd-kit/sortable` is installed
  for when a user asks);
- pasting several lines as several criteria;
- criteria in the issue list, on board cards, or as a filter;
- evidence, claims, review, waive, a done gate and project done settings (the user dropped them);
- "who marked it" on the row (the activity shows it);
- a right-click menu on rows (it comes with DEN-159's focused-row work);
- criterion hotkeys and ⌘K "Add criterion" inside the peek (DEN-159 gives the peek its context
  and overlay rules; Trap 17);
- an `aria-live` note when a hotkey changes a status, and `aria-keyshortcuts` on rows (the `?`
  sheet lists the keys; the row's status word changes in place);
- ⌘K sub-lists for criteria (DEN-158);
- the agent skill edit (another session; the lead hands over the tool names);
- DEN-180, a review status before Done (a separate issue).

## Decisions

1. **Delete:** hard delete, no `deleted_at`, with the reasons in Schema for approval. Open
   question 1 for the user; recommended: hard delete. If the user picks a soft delete: add
   `deleted_at` with an index, filter it in `criteria_view` and `change_criteria`, add the table to
   `TRASHED_TABLES` (`src/actions/trash.rs:10`), and Undo becomes a restore route.
   Cost of the hard delete: Undo creates the criterion again with a new `criterion_id`, so an
   agent that holds the old id gets "Not found." and must read `issue_get` again. A soft delete
   keeps the id.
2. **Editing the text keeps the status.** The edit shows in the activity. Open question 2 for the
   user; recommended: keep the status (agents mark again on each live check; a typo fix should not
   reopen a passed criterion).
3. **MCP surface:** `issue_get` includes the criteria; `issue_create` takes `criteria`; one new
   tool, `criteria_update {key, add, mark, remove}`, applies one live check in one call and one
   transaction. Fields on `issue_update` were rejected: they would mix two jobs in one tool. A
   replace-the-list field was rejected: it loses statuses and races with people's edits.
4. **`issue_get` shape:** `criteria` holds `{issue_id, criteria: […]}`, the same shape as
   `relations` (`src/http/mcp/issues.rs:393`), so agents meet one shape.
5. **One action for REST and MCP** (`change_criteria` with a batch). Three single actions were
   rejected: the MCP loop over them could apply half a batch.
6. **Ordering:** dense integer `position`, renumbered in memory. The pages' float `sort_order` was
   rejected: it needs neighbor lookups for no gain at 50 rows.
7. **Cap:** 50 criteria per issue; text at most 500 characters, one line.
8. **Activity:** one entry per real change; moves record nothing. Accepted risk: an issue created
   with 10 criteria shows 10 "added" lines.
9. **Placement:** the section sits after Sub-issues and before References on the page, and after
   the property chips in the peek.
10. **Hotkeys:** V, X, O for passed, failed, open (the spec's review keys were `v` verify and `x`
    reject); Enter to edit; Alt+↑ and Alt+↓ to move; Mod+Backspace to delete. "Add criterion" has
    no hotkey.
11. **The glyph is a direct control** (like the status icon on issue rows): it calls the same
    `criterion.mark` handler as the commands. It toggles passed and open; failed is set from the
    keyboard, the menu or ⌘K.
12. **Review passes, all run on 2026-12-11:**
    - Pass 1, bloat and architecture: cut drag and drop and multi-line paste (Not in this step);
      cut a `marked_by` column (activity has it); cut a unique position index (Trap 10); one
      action, not three (Decision 5).
    - Pass 2, integration: opened every cited file:line; the cited signatures match. Findings:
      `references.rs` handlers take no `ProjectScope`, and the path check covers them → no
      `ProjectScope` in the criteria handlers; `index` reads trashed issues like
      `references.rs:59` → AC 13.
    - Pass 3, pre-mortem: a fresh-context sonnet reviewer read the plan against the tree. Its
      findings and where each went: the peek is a `Sheet`, so hotkeys do not run there → Trap 17,
      AC 43, Manual 16, Not in this step; ⌘K add missing in the peek → Not in this step; the
      menu needs a per-row context → C2 step 4; quick V then O → AC 36; Enter on a child control →
      AC 36; a no-op write bumps the sync id → step 8, AC 15; B cannot run tests before A → B's
      stop rule; `FEATURES.md` has another task's staged change → moved to the orchestrator;
      optimistic moves copy server rules → moves wait for the server; Undo gives a new id →
      Decision 1; the header rule → S3; a11y live note → Not in this step. Rejected: cutting
      "Mark open" and the move commands (the user asked for reorder; "Mark open" resets a
      result); doubts on the MCP error strings (`parse_id` builds "criterion_id must be an id."
      at `src/http/mcp/mod.rs:169-171`, and `parse_status` passes its own text to `parse_enum`).
    - Pass 4, self-consistency: every name in prose appears in New, Changed or the Contract; each
      AC has one owner (A: 1-19, B: 20-27, C1: 28-35, C2: 36-44, orchestrator: 45-46, D: 47).
    - Pass 5, tree sweep: run last against `2245bcc` plus the uncommitted working tree of
      2026-12-11 (DEN-157's changes to the commands, `IssuePage.tsx`, `IssuePeekBody.tsx` and
      the issue stories). Every Modify file exists; no Create file exists; migration `000034` is
      the last; no `acceptance_criteria`, `criteria_update` or `CriterionStatus` exists yet;
      the moving DEN-157 lines (`IssuePage.tsx:251`, `:335`, `:383`, `use-commands.ts:32`,
      `:79`, `registry.ts:157`) match. Fixed during the sweep: the doc line numbers of Slice D
      (`mcp-server.md` write list is line 15, not 17; the criteria lines of
      `todos-acceptance-requests.md` are 14-18) and `principal.rs:163-165`.
13. **Pre-mortem ("this shipped and failed; why"):**
    - ⌘K showed no criterion commands → Trap 1, AC 33, AC 37.
    - V did nothing in the peek (a `Sheet` blocks hotkeys) → Trap 17, AC 43.
    - V typed into the description marked a criterion → Trap 2, Assumption 8.
    - A scoped key read another project's criteria (history: `9009f29`, `753cd0d`) → AC 14, AC 27.
    - Live updates never arrived (model name mismatch) → Trap 11, AC 16, AC 42.
    - An agent's batch half applied → Decision 5, AC 25.
    - Positions drifted or duplicated → Trap 10, AC 6, AC 9.
    - The UI landed on top of DEN-157 mid-change → Trap 15, Assumption 2.
    - Migration number clash → Trap 12, Assumption 9.
    - Spec and glossary still describe a done gate, and agents read them → Slice D.
    - Focus lost after a move or delete → Trap 16, AC 34.
    - An agent sends text with spaces or newlines → Trap 6, Trap 7, AC 20.
    - Feed noise from many adds → accepted risk (Decision 8).
    - An older live push overwrites an optimistic write for one frame → accepted risk; the next
      push carries the newer list.
14. **Plan of record:** after approval the lead commits this plan as
    `docs/plans/acceptance-criteria.md` and links it from the DEN epic.

## Deviations

(none yet)
