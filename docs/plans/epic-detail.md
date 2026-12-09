# Epic detail parity: tabs, activity, status bar, overdue date

Status: **reviewed 2026-12-09 (section 9), ready for ED.1a.** Scope approved by the user 2026-12-09. The schema in 4.1 and
the glossary edits in 4.2 were **approved by the user as written, 2026-12-09**; the lead writes 4.2 into GLOSSARY.md before ED.1a. Beads: epic dn-88t, tasks ED.1a-ED.5 = dn-88t.1-dn-88t.6; follow-up dn-9mf2 (MANAGER_ROLES in settings routes).
Prototype root: `../tasktracker/ui/src` (written `proto:` below). Denrei root: repo root.

Out of scope, owned elsewhere: the epic header (`docs/plans/shell-header.md` S.4, dn-dof.4); the epic state
picker (another agent, building now; no bead id found on 2026-12-09); the aside's pages list (`docs/plans/pages.md`
E.2, dn-nr0.2, see 3.4).

## 1. Scope (from the user, 2026-12-09)

1. Issues and Activity tabs (`proto:features/epics/EpicDetail.tsx:252-258,277-315`, kit `ResponsiveTabs`).
2. The epic activity feed with comments, the status update, and `CommentBox` ("Draft update" struck by the user
   2026-12-09: hidden until agents exist)
   (`proto:EpicDetail.tsx:382-456`).
3. The per-status-category bar under the description and its legend in the aside (`proto:EpicDetail.tsx:267`,
   `:552-559`; `proto:features/epics/parts.tsx:301-405`), replacing `EpicProgress` (`EpicMain.tsx:56`).
4. The aside's linked pages list (`proto:EpicDetail.tsx:571-606`): owned by E.2 (3.4). This plan adds nothing.
5. The overdue target date tinted red (`proto:EpicDetail.tsx:485,513-524`).
6. The empty "No issues in this epic" state gets a "New issue" action (`proto:EpicDetail.tsx:316-330`).

## 2. Current state

- `EpicPage` (`ui/src/features/epics/EpicPage.tsx:55-211`) renders the header (`:92-153`), a `SplitView` with
  `EpicMain` in main (`:166-191`) and `EpicProperties` in the aside (`:192-199`). The issue list is `ProjectIssues`
  with an `epicId` filter as `EpicMain` children (`:176-189`). The empty state is an `EmptyState` with a title and a
  description, no action (`:181-187`). `newIssue` opens `createIssue` with the epic preset (`:62-64`).
- `EpicMain` (`ui/src/features/epics/EpicMain.tsx`, 60 lines) has the title, `DocumentEditor` and
  `<EpicProgress epic={epic} className="mt-6" />` (`:56`), then `children` (`:57`).
- `EpicProgress` (`EpicProgress.tsx:1-20`) wraps kit `ProgressBar` (`packages/kit/src/components/app/progress-bar.tsx`)
  with `completed_issues` of `counted_issues`. It is the only caller of `ProgressBar` in this repo. `EpicRow` uses
  `ProgressRing` since list parity.
- `EpicView` (`src/actions/epics.rs:60-102`) carries `counted_issues` and `completed_issues`, from one grouped query
  over live issues (`epic_rows`, `:130-158`, `FILTER` per category). Every issue status or epic change already emits
  an `epics` Update (`epic_write_changes`, `:320-335`).
- `EpicProperties` (`EpicProperties.tsx:28-81`): read-only State row (`:38-44`), Lead, Start, Target (`:68`, no
  overdue color), Color. `dayLabel` (`:12-19`) formats a date row.
- There are no tabs, no epic activity and no epic comments. The route
  (`ui/src/routes/$workspace/projects.$key.epics.$epic_id.tsx`) has no search params.
- Storage: `activity` (`database/migrations/0001_01_01_000011_create_activity_table.rs`) has a nullable `issue_id`
  and no epic column. `comments` (`..._000012_...`) has `issue_id NOT NULL`; files (`..._000015_...:14-16`), links
  (`..._000028_...:26-42`), reactions and replies hang off it. `record_activity` takes `issue_id: Uuid`
  (`src/actions/activity.rs:35-57`). `create_epic` and `update_epic` (`src/actions/epics.rs:194`, `:230-275`) take no
  actor and write no activity; their callers are `src/http/handlers/epics.rs:53,69`,
  `src/http/mcp/epics.rs:128,155` and the tests in `tests/epics.rs` (`:83,336,346,358,376,385,394,488`).
- Live: the hub loads rows per model in `src/hub.rs:194-245`; `"activity"` (`:221-226`) uses `ActivityView`, which
  already serializes `issue_id: Option<Uuid>` (`src/actions/activity.rs:10-19`).
- Client feed pattern: `useIssueFeed` (`ui/src/features/issues/issue-feed-data.ts:33-89`), rendered by
  `IssueActivity` (`IssueActivity.tsx:38-174`) with kit `FeedEvent`, `CommentCard` (`packages/kit/src/components/app/activity.tsx:13,114`) and
  `CommentBox` (`ui/src/features/issues/CommentBox.tsx:20`). `CommentBox` is not exported from
  `features/issues/index.ts`.
- Issues and statuses with `category` are loaded on the epic page already: `useProjectIssues` returns `issues`
  (soft-deleted dropped) and `statuses` (`ui/src/features/issues/issues-data.ts:172-238`).

What this plan adds: one migration (`activity.epic_id`, `epic_comments`), epic activity written by
`create_epic` and `update_epic`, four routes (epic activity; epic comments list, create, delete), per-category
counts on `EpicView`, a kit `StackedBar`, `CategoryBar` and `CategoryLegend` in `features/epics`, the tabs with
`?tab=activity`, `EpicActivity`, the overdue tint, and the empty-state action. `EpicProgress` is deleted; kit
`ProgressBar` stays (the kit is a library other apps reuse by path).

## 3. Dependencies (measured on the tree, 2026-12-09)

1. **Shell header S.1 and S.4 (dn-dof.1, dn-dof.4)** rewrite `EpicPage.tsx:92-153` and its state branches. ED.2 and
   ED.4 edit the same file and start after dn-dof.4.
2. **Epic state picker** (no bead found): edits the State row of `EpicProperties.tsx:38-44` and likely
   `EpicChange` in `src/actions/epics.rs:117-127`. ED.1a and ED.2 touch the same files; the second to land rebases.
   The overdue rule reads `epic.state !== "done"`; if the picker renames the states, ED.2 uses the new "done" value.
   A field the picker adds to `EpicChange` joins the `epic.changed` list in 4.3 (one line).
3. **Uncommitted tree.** `src/actions/epics.rs` (the `epic_pages` change in `delete_epic`),
   `src/http/handlers/epic_pages.rs`, `src/http/handlers/epics.rs`, `src/http/handlers/mod.rs` and
   `src/routes/web.rs` are uncommitted (E.1, dn-nr0.1, in progress); ED.1a and ED.1b edit the last three. ED.1a
   starts after the lead commits them.
4. **E.2 (dn-nr0.2) owns the pages list.** `docs/plans/pages.md:393` ports `proto:EpicDetail.tsx:571-603` as
   `EpicPages`, title "Pages" (not "Linked pages": GLOSSARY "Link" is the `[[kind:id]]` token, and the attachment
   is "Epic pages", `pages.md:198`), "+" opens `PagePicker`, rows through `pageLink`, with the edited time
   (`proto:EpicDetail.tsx:602`). The API exists (`src/http/handlers/epic_pages.rs:20-33`). Nothing here duplicates
   it. ED.2 and E.2 both add a group to the aside in `EpicPage.tsx`; the second rebases.
5. **No AI exists** (`FEATURES.md` has no AI line; no internal agent). "Draft update" in the spec is an AI summary
   (`docs/spec/assistant.md:62`, `ai-and-internal-agents.md:84`). The user decided 2026-12-09: no Draft update
   button until agents exist (struck 10.9).
6. Framework facts used, read in `laravel-rust-0.2.0/docs`: none beyond what the codebase already uses
   (migrations, `#[model]`, `create!`, `record_change`).

## 4. Architecture

### 4.1 Schema (approved by the user as written, 2026-12-09)

```sql
-- database/migrations/0001_01_01_000029_add_epic_activity_and_comments.rs
ALTER TABLE activity ADD COLUMN epic_id uuid NULL REFERENCES epics (id) ON DELETE CASCADE;
ALTER TABLE activity ADD CONSTRAINT activity_subject_check CHECK (num_nonnulls(issue_id, epic_id) = 1) NOT VALID;
ALTER TABLE activity VALIDATE CONSTRAINT activity_subject_check;
CREATE INDEX activity_epic_feed_index ON activity (epic_id, created_at, id) WHERE epic_id IS NOT NULL;

CREATE TABLE epic_comments (
    id           uuid        PRIMARY KEY,
    workspace_id uuid        NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    epic_id      uuid        NOT NULL REFERENCES epics (id) ON DELETE CASCADE,
    author_id    uuid        NOT NULL REFERENCES users (id),
    body         text        NOT NULL CONSTRAINT epic_comments_body_check CHECK (char_length(body) BETWEEN 1 AND 100000),
    created_at   timestamptz NOT NULL,
    updated_at   timestamptz NOT NULL
);
CREATE INDEX epic_comments_epic_id_created_at_index ON epic_comments (epic_id, created_at);
```

Why: an epic row is deleted for good (`delete_epic`, `src/actions/epics.rs:277-307`), so its feed and comments go
with it. Every existing `activity` row has an `issue_id` (`record_activity` takes `Uuid`), so the check holds on
existing data; ED.1a runs `SELECT count(*) FROM activity WHERE issue_id IS NULL` on dev before migrating and stops
if it is not 0 (on prod the `VALIDATE` fails the migration instead). `NOT VALID` then `VALIDATE` keeps the long scan
off the `ACCESS EXCLUSIVE` lock; the approved columns, keys and index are unchanged. `epic_comments` is its own table because `comments.issue_id` is `NOT NULL` and files, links,
reactions, replies, MCP and Linked from all assume an issue (struck 10.1).

### 4.2 Glossary edits (approved by the user as written, 2026-12-09; the lead writes them before ED.1a)

```
**Comment**
: A message on an issue or an epic. A comment on an issue has one level of replies; a comment on an epic has none.

**Activity**
: The append-only record of every change: the actor (a user; an agent is a user) and, for agent
  actions, the human it acted for (`on_behalf_of`), when, and what changed. The issue feed and the epic feed
  show it.
  _Avoid_: history, audit log
```

No new term. "Status update" is UI text for a comment posted from the update editor (`docs/spec/assistant.md:62`:
"Posting it is a real epic comment"). The bar is named `CategoryBar`, not `BreakdownBar`: "breakdown" already
means splitting an epic into issues (`docs/spec/issues-and-epics.md:26-27`).

### 4.3 Rust (copy as written)

```rust
// src/models/activity.rs: one field added after issue_id
pub epic_id: Option<Uuid>,

// src/models/epic_comment.rs (new; export from src/models/mod.rs)
#[model(table = "epic_comments")]
pub struct EpicComment {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub epic_id: Uuid,
    pub author_id: Uuid,
    pub body: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

// src/actions/activity.rs
pub struct ActivityView { /* existing fields */ epic_id: Option<Uuid>, }   // set from activity.epic_id

pub async fn record_epic_activity(
    workspace_id: Uuid,
    epic_id: Uuid,
    actor_id: Uuid,
    kind: &str,
    data: Value,
) -> laravel::Result<Change>;          // create!(Activity { workspace_id, epic_id, actor_id, kind, data }), Change { model: "activity", Insert }

// src/actions/epics.rs: per-category counts on EpicView (ED.2); EpicRow gains backlog_count, unstarted_count,
// canceled_count, duplicate_count, each one more `count(i.id) FILTER (WHERE s.category = '…')` in epic_rows.
// Cost: four aggregates on the scan the query already does; no new join or query.
#[derive(Serialize)]
pub struct CategoryCounts { backlog: i64, unstarted: i64, started: i64, completed: i64, canceled: i64, duplicate: i64 }
pub struct EpicView { /* existing fields */ category_counts: CategoryCounts, }

// src/actions/epics.rs: both gain the actor, after workspace_id
pub async fn create_epic(workspace_id: Uuid, user_id: Uuid, project_id: Uuid, input: NewEpic) -> laravel::Result<EpicView>;
pub async fn update_epic(workspace_id: Uuid, user_id: Uuid, project_id: Uuid, epic_id: Uuid, change: EpicChange) -> laravel::Result<EpicView>;
// create_epic: record_epic_activity(.., "epic.created", json!({})) pushed into its changes.
// update_epic: for each changed field, record_epic_activity(.., "epic.changed", json!({ "field", "from", "to" })),
//   fields in this order, compared before update!: title, lead_id, start_date, target_date, hue.
//   description is not recorded, as issue.changed does not record it (src/actions/issues.rs:640-650).
// Callers pass user.id (handlers/epics.rs) and caller.user_id (mcp/epics.rs). A PATCH that changes nothing, or
// fails validation, writes no row.

// src/actions/epic_comments.rs (new)
const COMMENTS_PER_EPIC: u64 = 500;
const MAX_BODY_CHARS: usize = 100_000;

#[derive(Serialize)]
pub struct EpicCommentView {
    comment_id: Uuid,
    epic_id: Uuid,
    author_id: Uuid,
    body: String,
    created_at: Timestamp,
}
impl From<EpicComment> for EpicCommentView { /* field by field; comment_id = id */ }

#[laravel::input]
#[validate(authenticated)]
pub struct NewEpicComment {
    #[validate(required)]
    pub body: String,
}

pub async fn epic_comments(workspace_id: Uuid, epic_id: Uuid) -> laravel::Result<Vec<EpicCommentView>>;      // newest 500, returned oldest first
pub async fn create_epic_comment(workspace_id: Uuid, user_id: Uuid, project_id: Uuid, epic_id: Uuid, input: NewEpicComment) -> laravel::Result<EpicCommentView>;
// trims; empty or over MAX_BODY_CHARS → InvalidInput "body": "The comment must be 1 to 100000 characters."
// transaction: lock_workspace, find_epic_in_project, create!, record_change epic_comments Insert.
pub async fn find_epic_comment(workspace_id: Uuid, epic_id: Uuid, comment_id: Uuid) -> laravel::Result<Option<EpicComment>>;
// epic_comments::destroy authorizes as src/http/handlers/comments.rs:64-77: transaction, lock_workspace, epic in
// project, find_epic_comment else 404, author or MemberPolicy::manage, delete, Change epic_comments Delete.
```

Endpoints (codebase style: `/api` prefix, bare arrays, `active_membership` else 404, as `handlers/activity.rs`):

| Method and path | Handler | Body | Response | Errors |
|---|---|---|---|---|
| `GET /api/workspaces/{slug}/projects/{project_id}/epics/{epic_id}/activity` | `epic_activity::index` (new file) | | `200 [ActivityView]`, newest 500, oldest first | 404 not a member, epic not in project |
| `GET …/epics/{epic_id}/comments` | `epic_comments::index` (new file) | | `200 [EpicCommentView]` | 404 |
| `POST …/epics/{epic_id}/comments` | `epic_comments::store` | `{ "body": string }` | `201 EpicCommentView` | 404; 422 `body` |
| `DELETE …/epics/{epic_id}/comments/{comment_id}` | `epic_comments::destroy` | | `204` | 404; 403 not author and not manager |

Routes go in `epic_routes` (`src/routes/web.rs:24-36`). `src/hub.rs` `load` gains
`"epic_comments" => EpicComment::first_where(workspace_id & id) … EpicCommentView::from`. Epic activity rides the
existing `"activity"` arm.

### 4.4 Decided

- **Comments on an epic are flat**: no replies, reactions, files, mentions or `[[` links (struck 10.1).
- **Activity kinds**: `epic.created` (`{}`) and `epic.changed` (`{ field, from, to }`). Text, ported from
  `proto:mock/epics-extra.ts:153-172`: "created the epic"; title "renamed the epic to “X”"; lead_id "set the lead to
  Ana Kim" / "removed the lead"; start_date "set the start date to Dec 3" / "removed the start date"; target_date
  the same with "target"; hue "changed the color". Unknown kind: the kind itself (as `activity-text.ts:58-59`).
- **No Draft update.** Hidden until agents exist (the user, 2026-12-09; struck 10.9). Status updates are written by
  hand.
- **Two composers, as approved**: the status update above the feed and `CommentBox` below it. Both post an epic
  comment. The status update is a private `StatusUpdateBox` in `EpicActivity.tsx` (4.5): heading "Status update",
  `CommentEditor` (`@denrei/editor`, as `CommentBox.tsx:1`) with placeholder "Write a status update…", and a
  `Button` "Post update" (default variant, disabled while the trimmed text is empty or a post is in flight). Success
  clears the editor and toasts "Update posted"; failure toasts the server message and keeps the text. Its text state
  is its own, so typing re-renders only it. `CommentBox` gets no `upload` (epic comments have no files).
- **Comment cards without reactions.** Kit `CommentCard` (`packages/kit/src/components/app/activity.tsx:102-142`)
  requires `reactions`, `onReact` and `choices` and always renders "Add reaction". ED.3 makes the three optional and
  renders the reaction menu and the reaction row only when `onReact` is given; a kit story `WithoutReactions` shows
  it.
- **The legend is static.** Rows show the status icon, the label and the issue count. No percent (derivable from
  the counts), no click-to-filter (struck 10.3). Categories with no issues are hidden; with no issues at all the
  Progress group is hidden. The bar has no numbers, so the legend does not repeat it; still, the Progress group and
  the empty-state "New issue" are exceptions to `docs/ui/design/detail-pages.md` rule 5 (`:17-20`) and the
  empty-state rule (`:31-32`), both asked for by the user (scope 1.3, 1.6). ED.2 and ED.4 add one line each to
  `detail-pages.md` naming the exception. The counts beside the legend rows ("Completed 4") are a user-approved exception to the AGENTS.md no-counters
  rule (the user, 2026-12-09; OQ-3).
- **Categories and order** (furthest along first, `proto:parts.tsx:306-313` minus triage, which Denrei lacks, plus
  duplicate): completed "Completed", started "In progress", unstarted "Todo", backlog "Backlog", canceled
  "Canceled", duplicate "Duplicate". Bar colors come from a literal `Record<StatusCategory, string>` of
  `bg-status-*` classes (Tailwind sees only whole class names), duplicate uses `bg-status-canceled` (as `StatusIcon`,
  `issue-icons.tsx:8-15`). The counts come from the server (`EpicView.category_counts`), so they are exact past the
  newest 1000 issues the page loads (`ISSUES_PER_PROJECT`, `src/http/handlers/issues.rs:15`) and match the list
  ring. Soft-deleted issues are not counted (`epic_rows` joins `deleted_at IS NULL`).
- **Overdue**: `epic.state !== "done" && epic.target_date !== null && epic.target_date < localToday()`. Only the
  Target row in `EpicProperties` is tinted (`text-error` on the icon and the date, `proto:EpicDetail.tsx:514,519`).
  The color sits beside the calendar icon and the date text, so it is never the only signal.
- **Tabs**: `?tab=activity` selects Activity; no param is Issues. Kit `Toolbar` + `ResponsiveTabs`
  (`packages/kit/src/components/app/chrome.tsx:118`, `responsive.tsx:175`), aria-label "Epic sections". No
  "New issue" button in the tab bar: the header has one (`EpicPage.tsx:136-138`, and S.4 keeps it).
- **Empty state**: title "No issues in this epic", description kept ("Set the epic on an issue to add it here.",
  `docs/plans/epics.md:1237`), action `<Button variant="ghost"><Plus /> New issue</Button>` calling `newIssue`.
- **Library first**: the segmented bar is a kit `StackedBar` (props in, no domain words; ported from
  `proto:parts.tsx:333-360` (`BreakdownBar`)); `CategoryBar` in `features/epics` maps the counts onto it.
- **Viewer**: `EpicPage` takes the existing `IssuePageViewer` and `MANAGER_ROLES` (`IssuePage.tsx:42-44`), exported
  from `features/issues/index.ts`; no third copy.
- **Deleted**: `EpicProgress.tsx`, `EpicProgress.stories.tsx`. Kit `ProgressBar` stays (struck 11).

### 4.5 TypeScript (copy as written)

```ts
// ui/src/features/issues/issue-feed-data.ts: ActivityData widens
export type ActivityData = {
    activity_id: string
    issue_id: string | null
    epic_id: string | null
    actor_id: string
    on_behalf_of?: string | null
    kind: string
    data: Record<string, unknown>
    created_at: string
}

// ui/src/features/epics/epic-feed-data.ts (new; the type in ED.3, the hook in ED.4; mirrors issue-feed-data.ts:33-89,
// models "epic_comments" and "activity", scope epic_id)
export type EpicCommentData = { comment_id: string; epic_id: string; author_id: string; body: string; created_at: string }
export function useEpicFeed(slug: string, project_id: string, epic_id: string): {
    comments: EpicCommentData[]
    activity: ActivityData[]
    isLoading: boolean
    isError: boolean             // either GET failed: isLoadingError || isSyncError of the two collections
    post: (body: string) => Promise<EpicCommentData>
    remove: (comment_id: string) => Promise<void>
}

// ui/src/features/issues/epics-data.ts: EpicData gains
export type CategoryCounts = Readonly<Record<StatusCategory, number>>
category_counts: CategoryCounts

// packages/kit/src/components/app/stacked-bar.tsx (new)
export type StackedBarSegment = { value: number; className: string; label: string }
export type StackedBarProps = { segments: readonly StackedBarSegment[]; className?: string }
// role="img", aria-label = "label value" joined with ", "; zero segments skipped; widths value / total; 1px gaps;
// empty track when the total is 0

// ui/src/features/epics/CategoryBar.tsx (new)
const CATEGORY_ORDER: readonly { category: StatusCategory; label: string }[]   // order and labels of 4.4
const CATEGORY_BAR_CLASS: Readonly<Record<StatusCategory, string>>             // literal bg-status-* classes
export type CategoryBarProps = { counts: CategoryCounts; className?: string }  // StackedBar in CATEGORY_ORDER
export type CategoryLegendProps = { counts: CategoryCounts }                     // rows: StatusIcon, label, count; zero rows hidden

// ui/src/features/epics/epic-activity-text.ts (new)
export function describeEpicActivity(entry: Pick<ActivityData, "kind" | "data">, people: readonly PersonOption[]): string

// ui/src/features/epics/EpicActivity.tsx (new block)
export type EpicActivityProps = {
    activity: readonly ActivityData[]
    comments: readonly EpicCommentData[]
    people: readonly PersonOption[]
    currentUserId: string
    canManage: boolean
    isLoading: boolean
    isError: boolean             // shows the fixed line "Could not load activity."
    onPost: (body: string) => Promise<unknown>
    onDelete: (comment_id: string) => void
}
type StatusUpdateBoxProps = { onPost: (body: string) => Promise<unknown> }   // private, in EpicActivity.tsx (4.4)

// packages/kit/src/components/app/activity.tsx: CommentCardProps changes
reactions?: readonly Reaction[]
onReact?: (emoji: string) => void   // the reaction menu and row render only when given
choices?: readonly string[]

// ui/src/features/epics/epic-detail-search.ts (new)
export type EpicTab = "issues" | "activity"
export type EpicDetailSearch = { tab?: "activity" }
export function parseEpicDetailSearch(search: Record<string, unknown>): EpicDetailSearch   // any other tab value → {}
export const EPIC_TABS: readonly TabItem<EpicTab>[]   // [{ value: "issues", label: "Issues" }, { value: "activity", label: "Activity" }]

// ui/src/features/epics/EpicPage.tsx
export type EpicPageProps = {
    workspace: string
    projectKey: string
    epic_id: string
    viewer: IssuePageViewer
    search: EpicDetailSearch
    onSearchChange: (search: EpicDetailSearch) => void
}

// ui/src/lib/dates.ts
export function localToday(): string   // YYYY-MM-DD in the viewer's zone, from getFullYear, getMonth + 1, getDate with padStart(2, "0")
```

`features/issues/index.ts` additionally exports `CommentBox`, `StatusIcon`, `timeAgo`, `type StatusCategory`,
`type CategoryCounts`, `MANAGER_ROLES` and `type IssuePageViewer` (features import each other only through
`index.ts`; `IssuePage.tsx:42` gains `export`).

### 4.6 How the pieces connect

`EpicPage` passes `epic.category_counts` to `EpicMain` (which renders `CategoryBar` where `EpicProgress` was) and
to the aside (`EpicProperties`, then a `PropGroup title="Progress"` with `CategoryLegend` when the total is above
0). `EpicMain` children become the tab bar and
either `ProjectIssues` (tab Issues) or `EpicFeed` (tab Activity). `EpicFeed` is a private container in
`EpicPage.tsx` (as `IssueFeed`, `IssuePage.tsx:370-388`) that calls `useEpicFeed` and renders `EpicActivity` with `canManage={MANAGER_ROLES.includes(viewer.role)}`.
`EpicActivity` merges `activity` and `comments` by `created_at`
(as `IssueActivity.tsx:56-67`), draws activity with `FeedEvent` + `describeEpicActivity` and comments with
`CommentCard` (no `onReact`, so no reaction menu), and owns the delete `ConfirmDialog`. Writes from
`update_epic` and `create_epic` produce `activity` changes with `epic_id`; the epic's live `activity` collection
accepts `entry.epic_id === epic_id`, the issue collections keep accepting by `issue_id`. The route passes `viewer`
from `Route.useRouteContext()` (as the issue route does) and `search` from `validateSearch:
parseEpicDetailSearch`.

## 5. Phase 1 facts (what the source can feed)

| Field | Source | Present | Absence |
|---|---|---|---|
| Category counts | `EpicView.category_counts`, server, all live issues | always | 0 issues: empty bar, no Progress group |
| Activity actor name | `useWorkspacePeople` | members, also removed ones | "Former member" (as `IssueActivity.tsx:70`) |
| Epic activity before this change | none | epics created before ED.1a have no `epic.created` row | feed shows only comments, or the empty line |
| Target date | `epic.target_date` | optional | "Target date" placeholder, never overdue |

## 6. Mockups (states first; ASCII, 1280 wide, aside right)

Issues tab, epic with issues, overdue:
```
 Offline sync                                         | Properties
 [description…]                                       |  ◔ In progress
 ███████████▒▒▒▒▒▒░░░░░░  (one 6px bar, 420px max)    |  (A) Ana Kim
 ( Issues )  Activity                                  |  ▭ Start Nov 3
 ─────────────────────────────────────────────────    |  ▭ Target Dec 1      <- icon and date in error red
 ● In progress                                        |  ● Indigo
   MOB-12  Sync conflicts on reconnect                |
 ○ Todo                                               | Progress
   MOB-14  Retry queue                                |  ✓ Completed     4
                                                      |  ◔ In progress   2
                                                      |  ○ Todo          1
```
Issues tab, empty: bar track only, no Progress group, centered `EmptyState` "No issues in this epic" /
"Set the epic on an issue to add it here." / [+ New issue].

Activity tab, loaded:
```
 Issues  ( Activity )
 Status update
 ┌──────────────────────────────────────────────┐
 │ Write a status update…                        │
 └──────────────────────────────────────────────┘
 [Post update]  (disabled while empty)
 (A) Ana Kim created the epic · 3d
 (J) Jonas Berg set the target date to Dec 1 · 2d
 ┌ (A) Ana Kim · 1d ─────────────────────── ⋯ ┐
 │ Blocked on the retry design.                │
 └─────────────────────────────────────────────┘
 [ Leave a comment…                        ↑ ]
```
Activity states: loading (three skeleton rows under the composer), error (`role="alert"` line "Could not load
activity." under the composer; composers stay), empty (composers and "No activity yet."), long comment (wraps,
no clip), a former member's entry ("Former member"), post in flight (Post update disabled), post failed (toast,
text kept), delete confirm open. Mobile 375: tabs fold into the `ResponsiveTabs` menu, aside stacks first
(`asideFirstWhenStacked`), the bar spans the width.

Status bar states: no issues (empty track), one category (one fill), all six (six fills with 1px gaps), all done
(one green fill).

## 7. Flows

1. **Open Activity.** Click "Activity" → `onSearchChange({ tab: "activity" })` → URL `?tab=activity` →
   `EpicFeed` mounts → two GETs (activity, comments) → merged feed. Reload keeps the tab.
2. **Post a status update.** Type in the update editor → Post update →
   `POST …/comments` → `writeUpsert` → the comment shows at the end of the feed → toast "Update posted" → editor
   clears. Another tab gets `epic_comments` Insert through live sync.
3. **Comment.** `CommentBox` submit → same POST → box clears.
4. **Delete a comment.** ⋯ → Delete → `ConfirmDialog` "Delete comment?" / "The comment is removed for everyone." →
   `DELETE` → `writeDelete`; failure toasts and the comment stays.
5. **Change a property.** Lead, dates, color or title change → `PATCH` epic → `update_epic` writes one
   `epic.changed` row per changed field → the open Activity tab shows the lines live.
6. **Progress.** An issue in the epic moves status anywhere → `epic_write_changes` emits `epics` Update → the live
   `epics` collection reloads the row → bar and legend update.
7. **Empty epic.** "New issue" in the empty state → `openOverlay("createIssue", { epic: preset })` → create → the
   issue appears in the list and in the bar.

## 8. Acceptance criteria

```
AC-1  As a member, I want Issues and Activity tabs, so that I can read the epic's history without leaving it.
      GIVEN an epic page WHEN I select Activity THEN the URL has ?tab=activity, the feed shows, and a reload keeps it;
      selecting Issues removes the param; ?tab=bogus shows Issues. The tabs work with arrow keys and fold into a menu
      below the panel's @3xl.
      Verify by: Epic.page story `ActivityTab` (play: click, URL, reload state); `epic-detail-search.test.ts`; live check.
AC-2  As a member, I want epic edits recorded, so that I see who changed what.
      GIVEN an epic WHEN I change the lead, the target date and the color in one PATCH THEN three epic.changed rows
      exist with field, from, to and my user id; a description change, a PATCH that changes nothing and a rejected
      PATCH write none; create writes one epic.created. GIVEN an agent WHEN it calls MCP epic_update with a new
      target THEN the row's actor is the agent. GIVEN a socket on the workspace WHEN the PATCH commits THEN it
      receives the activity row with epic_id. A row with both issue_id and epic_id, or neither, is rejected.
      Verify by: tests/epic_activity.rs; tests/mcp_epics.rs; tests/live.rs; tests/schema.rs.
AC-3  As a member, I want the epic feed only for that epic.
      GIVEN epics A and B and an issue in A WHEN I GET A's activity THEN only A's epic rows return, oldest first, at
      most 500; an epic of another workspace or project is 404; a non-member gets 404.
      Verify by: tests/epic_activity.rs.
AC-4  As a member, I want to comment on an epic.
      GIVEN an epic WHEN I POST "  Blocked  " THEN 201 with body "Blocked", and another open client receives it live;
      an empty or 100001-character body is 422 on "body"; an epic of another workspace is 404.
      Verify by: tests/epic_comments.rs; tests/live.rs (the epic_comments delta); EpicActivity story `PostComment`.
AC-5  As a member, I want to delete my comment, and managers any comment.
      GIVEN Ana's comment WHEN Jonas (member) deletes it THEN 403; WHEN Ana or an admin deletes it THEN 204 and it is
      gone for every client; a comment id of another epic is 404; deleting the epic deletes its comments and
      activity.
      Verify by: tests/epic_comments.rs; EpicActivity story `DeleteConfirm`.
AC-6  As a member, I want to post a status update, so that the team reads where the epic stands.
      GIVEN the Activity tab WHEN I type "Retry design done; sync next" in the update editor and press Post update
      THEN it is posted as an epic comment, the toast reads "Update posted" and the editor clears; Post update is
      disabled while the editor is empty. No Draft update button exists.
      Verify by: EpicActivity story `PostUpdate`.
AC-7  As a member, I want the progress by status category, so that I see where the work is.
      GIVEN issues completed 4, started 2, unstarted 1, canceled 1, and one soft-deleted THEN the bar has four fills in
      the order completed, started, unstarted, canceled with widths 4/8, 2/8, 1/8, 1/8, its accessible name lists the
      counts, and the aside's Progress group lists those four rows with counts; with no issues the bar is an empty
      track and the Progress group is absent. GIVEN 1001 issues in the project THEN the counts include the oldest.
      Verify by: tests/epics.rs (category_counts); StackedBar, CategoryBar and CategoryLegend stories; Epic.page
      `Loaded` and `NoIssues`.
AC-8  As a member, I want an overdue target date marked.
      GIVEN target date yesterday and state in_progress THEN the Target row's icon and date are error red; with state
      done, or target today, or no target, they are not.
      Verify by: EpicProperties stories `Overdue`, `OverdueDone`; inspection in both themes.
AC-9  As a member, I want to create an issue from the empty epic.
      GIVEN an epic with no issues THEN the empty state shows "New issue", which opens the create dialog with the epic
      preset; the created issue shows in the list.
      Verify by: Epic.page story `NoIssues` (play clicks New issue, dialog shows the epic pill); live check.
AC-10 As a member, I want the activity tab to handle failure.
      GIVEN the activity GET or the comments GET fails THEN "Could not load activity." shows with role alert and the
      composers still work;
      GIVEN a POST fails THEN a toast shows the server message and the text stays.
      Verify by: EpicActivity stories `LoadError`, `PostFails`.
AC-11 Performance: typing in either composer re-renders only that composer and reaches the next frame within 8.3 ms
      p95.
      Verify by: EpicActivity `Perf` story.
AC-12 Performance: switching tabs reaches the next frame within 8.3 ms p95.
      Verify by: Epic.page `Perf` story.
```

## 9. Review record

Written by Claude (opus) 2026-12-09 from the tree and the prototype. The user approved 4.1 and 4.2 the same day.

Review 2026-12-09, by a fresh Claude reader (Plan agent, read-only, given the plan, the repo and the prototype but
not the author's reasoning). It checked about 30 citations and found 1 blocker, 11 should-fix and 10 nits. All are
applied:

- Blocker: kit `CommentCard` requires `reactions`, `onReact`, `choices`. Fixed: ED.3 makes them optional (4.4, 4.5).
- Wrong `EpicProperties.tsx` and `activity-text.ts` lines; `tests/epics.rs` missing from ED.1a. Fixed.
- Client counts stop at the newest 1000 issues. Fixed: server `category_counts` on `EpicView` (4.3, 4.4).
- Deleting kit `ProgressBar` and writing the bar in a feature. Fixed: kit `StackedBar`, `ProgressBar` stays.
- Legend and empty-state action against `detail-pages.md`. Fixed: named as user-asked exceptions, the doc gets a
  line; the legend counts went to the user, who approved them as an exception (OQ-3).
- The spec edit was conditional. Fixed: ED.1b and ED.2 edit `docs/spec/issues-and-epics.md`.
- The status-update composer was undefined. Fixed: `StatusUpdateBox` (4.4, 4.5).
- Tab-switch perf sat in ED.3. Fixed: AC-12 in ED.4.
- `error` had no reader and a failed comments GET was uncovered. Fixed: `isError` over both GETs (AC-10).
- ED.3 over 400 lines. Fixed: the `useEpicFeed` hook moves to ED.4.
- Live delivery had no test. Fixed: `tests/live.rs` in AC-2, AC-4.
- Nits: more uncommitted files listed (3.3); missing AC cases (bad tab, no-op PATCH, foreign comment, schema check);
  `NOT VALID` then `VALIDATE`; `From<EpicComment>` and handler-side authorization; `localToday` without a locale;
  literal bar classes; `IssuePageViewer` and `MANAGER_ROLES` reused; `CategoryLegend` stories; wording; FEATURES.md
  goes to Building in ED.1a. All applied.

## 10. Struck

1. ~~Epic comments in the `comments` table~~ (nullable `issue_id` + `epic_id`): every comment path reads
   `comment.issue_id` (19 uses in `src/actions/comments.rs`, `handlers/comments.rs`, `comment_reactions.rs`), and
   files, links and Linked from assume an issue. A separate flat table touches none of them.
2. ~~Replies, reactions, files, mentions and `[[` links on epic comments~~: not in the prototype's epic feed
   (`proto:EpicDetail.tsx:432-452`); each would pull its issue machinery along.
3. ~~Click a legend row to filter the issue list by category~~ (`proto:parts.tsx:362-405`, the "X only" chip
   `EpicDetail.tsx:294-302`): a one-off filter outside the standard filter bar (`list-filters` skill, hard rule).
4. ~~Percent column in the legend~~: derivable from the counts.
5. ~~"New issue" in the tab bar~~ (`proto:EpicDetail.tsx:303-310`): the header has it.
6. ~~Critical path strip, env rollup, release rows, Break down~~ (`proto:EpicDetail.tsx:268-275,338-349,526-569`):
   not in the approved scope; Denrei has no releases, environments or AI.
7. ~~"issue added to the epic" lines in the epic feed~~: recorded on the issue (`issue.changed` `epic_id`); reading
   them per epic needs a jsonb scan without an index. The Issues tab shows membership. The user agreed 2026-12-09.
8. ~~Recording description changes~~: `issue.changed` does not record them either.
9. ~~"Draft update"~~ (`proto:EpicDetail.tsx:405-412`, `proto:mock/ai-suggest.ts:277-290`) and its gate
   (`useAiGate`): hidden until agents exist (the user, 2026-12-09).
10. ~~Overdue tint in the stacked aside summary and the epic list~~: not in scope (`proto` tints only the aside row).
11. ~~Deleting kit `ProgressBar`~~: the kit is a library other apps reuse by path; this repo dropping its last
    caller does not make it dead there.
12. ~~Counting categories on the client from the loaded issues~~: the page loads only the newest 1000.

## 11. Open questions

- ~~OQ-1 Draft update as a template?~~ No: hidden until agents exist (the user, 2026-12-09; struck 9).
- ~~OQ-2 "MOB-12 joined the epic" lines in the epic feed?~~ No (the user, 2026-12-09; struck 7).
- ~~Linked pages: here or in E.2?~~ E.2 (dn-nr0.2), title "Pages" (3.4).
- ~~Comments table or a new one?~~ New `epic_comments` (struck 1).
- ~~Who may delete an epic comment?~~ Its author or a manager, as issue comments.
- ~~Percent in the legend?~~ No (struck 4).
- ~~OQ-3 Counts in the legend?~~ Yes, "Completed 4": a user-approved exception to the no-counters rule (the user,
  2026-12-09).

## 12. Self-consistency check

- Every type in prose is in a code block: `EpicComment`, `EpicCommentView`, `NewEpicComment`, `ActivityView.epic_id`,
  `record_epic_activity`, `find_epic_comment`, `CategoryCounts` (Rust and TS), `EpicView.category_counts`,
  `StackedBar(Props)`, `StackedBarSegment`, `CATEGORY_ORDER`, `CATEGORY_BAR_CLASS`, `CategoryBar(Props)`,
  `CategoryLegend(Props)`, `describeEpicActivity`, `EpicActivity(Props)`, `StatusUpdateBoxProps`, `EpicCommentData`,
  `useEpicFeed`, `EpicDetailSearch`, `EPIC_TABS`, `parseEpicDetailSearch`, `localToday`, `CommentCardProps`.
  `EpicFeed` is a private container (4.6), no exported type.
- Every code-block field has a reader: `epic_id` on `ActivityData` (collection `accepts`), `category_counts`
  (bar, legend), `isLoading` and `isError` (AC-10 states), `viewer.role` (`canManage`), `search` (AC-1).
- Kinds `epic.created`, `epic.changed` match 4.3, 4.4, AC-2 and `describeEpicActivity`.
- Endpoints in 4.3 match flows 1-4 and AC-3..5.

## 13. Tasks

Each task stays under ~400 changed lines; tests and stories follow the `testing` and `write-stories` skills; every
builder runs `just fmt` and `just verify`.

- **ED.1a (dn-88t.1) Epic activity: schema and writes** (sonnet). Migration 4.1 (whole file: both changes, as approved);
  `Activity.epic_id`; `ActivityView.epic_id`; `record_epic_activity`; actor parameter on `create_epic` and
  `update_epic` and their callers; `epic.created` / `epic.changed`; `epic_activity::index` + route; tests;
  `FEATURES.md` line "Epic detail: tabs, activity and comments, status bar, overdue date" as Building.
  - Files: `database/migrations/0001_01_01_000029_add_epic_activity_and_comments.rs` (migrations are found by file
    name; no list to edit), `src/models/activity.rs`, `src/actions/activity.rs`, `src/actions/epics.rs`,
    `src/http/handlers/epics.rs`, `src/http/mcp/epics.rs`, `src/http/handlers/epic_activity.rs` (new),
    `src/http/handlers/mod.rs`, `src/routes/web.rs`, `tests/epic_activity.rs` (new), `tests/mcp_epics.rs`,
    `tests/epics.rs`, `tests/live.rs`, `tests/schema.rs`, `FEATURES.md`.
  - ACs: AC-2, AC-3. Source: 4.1, 4.3, 4.4 "Activity kinds"; `proto:mock/epics-extra.ts:153-189`.
  - Depends on: the lead's commit of E.1 (dn-nr0.1) files and of the approved 4.2 glossary text.
- **ED.1b (dn-88t.2) Epic comments API** (sonnet). `EpicComment` model, `src/actions/epic_comments.rs`,
  `src/http/handlers/epic_comments.rs` (index, store, destroy), routes, hub `epic_comments` arm, tests; the spec
  gains epic comments (flat; author or manager deletes).
  - Files: `src/models/epic_comment.rs` (new), `src/models/mod.rs`, `src/actions/epic_comments.rs` (new),
    `src/actions/mod.rs`, `src/http/handlers/epic_comments.rs` (new), `src/http/handlers/mod.rs`,
    `src/routes/web.rs`, `src/hub.rs`, `tests/epic_comments.rs` (new), `tests/live.rs`,
    `docs/spec/issues-and-epics.md`.
  - ACs: AC-4, AC-5. Source: 4.3; `src/actions/comments.rs:90-160`, `src/http/handlers/comments.rs:23-90` as the
    pattern.
  - Depends on: ED.1a.
- **ED.2 (dn-88t.3) Category bar, legend, overdue** (sonnet). `category_counts` on `EpicView` + test; kit
  `StackedBar` + stories (Empty, OneSegment, AllSegments, Dark); `CategoryBar.tsx` (bar and legend) + stories
  (CategoryBar NoIssues, OneCategory, AllCategories, AllDone; CategoryLegend AllCategories, OneRow, ZeroRowsHidden;
  Dark, Mobile); `EpicData.category_counts`; `EpicMain` renders `CategoryBar` (`counts` prop), `EpicPage` adds the
  Progress group; `EpicProperties` overdue tint + stories; `localToday`; delete `EpicProgress*`; export
  `StatusIcon`, `StatusCategory`, `CategoryCounts`; spec §4.4 (the bar shows every category; overdue tint);
  `detail-pages.md` line for the Progress group exception.
  - Files: `src/actions/epics.rs`, `tests/epics.rs`; `packages/kit/src/components/app/stacked-bar.tsx`,
    `stacked-bar.stories.tsx` (new); `ui/src/features/epics/CategoryBar.tsx`, `CategoryBar.stories.tsx` (new);
    `EpicMain.tsx`, `EpicMain.stories.tsx`, `EpicPage.tsx`, `EpicProperties.tsx`, `EpicProperties.stories.tsx`,
    `Epic.page.stories.tsx`; `ui/src/features/issues/epics-data.ts`, `ui/src/features/issues/index.ts`, every
    `EpicData` fixture (`ui/src/test/sample-data.ts` and the stories that build one); `ui/src/lib/dates.ts`;
    `docs/spec/issues-and-epics.md`, `docs/ui/design/detail-pages.md`; deleted `ui/src/features/epics/EpicProgress.tsx`,
    `EpicProgress.stories.tsx`.
  - ACs: AC-7, AC-8. Source: 4.3 `CategoryCounts`, 4.4 "legend", "Categories", "Overdue", "Library first";
    `proto:features/epics/parts.tsx:301-405`; `proto:EpicDetail.tsx:267,485,513-524,552-559`.
  - Depends on: ED.1a (same `src/actions/epics.rs`), dn-dof.4 (S.4 rewrites `EpicPage.tsx`). Coordinates with the
    epic state picker (same `EpicProperties.tsx`).
- **ED.3 (dn-88t.4) Epic activity block** (sonnet). Kit `CommentCard` optional reactions + story
  `WithoutReactions`; `EpicCommentData` in `epic-feed-data.ts`; `epic-activity-text.ts` + test; `EpicActivity.tsx`
  with `StatusUpdateBox` + stories (Loaded, Empty, Loading, LoadError, LongComment, FormerMember, PostUpdate,
  PostComment, PostFails, DeleteConfirm, Dark, Mobile, Perf); `ActivityData` widening; export `CommentBox`, `timeAgo`
  from `features/issues/index.ts`.
  - Files: `packages/kit/src/components/app/activity.tsx`, `activity.stories.tsx`;
    `ui/src/features/epics/epic-feed-data.ts`, `epic-activity-text.ts`, `epic-activity-text.test.ts`,
    `EpicActivity.tsx`, `EpicActivity.stories.tsx` (new);
    `ui/src/features/issues/issue-feed-data.ts`, `ui/src/features/issues/index.ts`.
  - ACs: AC-4, AC-5, AC-6, AC-10, AC-11. Source: 4.4, 4.5, 6 "Activity states"; `proto:EpicDetail.tsx:382-456`
    (without `:405-412`); `ui/src/features/issues/IssueActivity.tsx:38-174` as the pattern.
  - Depends on: ED.1b (wire types).
- **ED.4 (dn-88t.5) Tabs and wiring** (sonnet). `useEpicFeed`; `epic-detail-search.ts` + test, route
  `validateSearch` and props, `EpicPage` tab bar, `EpicFeed` container, `viewer: IssuePageViewer` and
  `MANAGER_ROLES` exported from issues, empty-state action; Epic.page stories `ActivityTab`, `NoIssues` (action),
  `Perf` (tab switch), MSW handlers for the two GETs and the POST; `detail-pages.md` line for the empty-state
  exception.
  - Files: `ui/src/features/epics/epic-feed-data.ts`, `epic-detail-search.ts`, `epic-detail-search.test.ts` (new),
    `EpicPage.tsx`, `Epic.page.stories.tsx`, `index.ts`; `ui/src/features/issues/IssuePage.tsx` (`export` on
    `:42`), `ui/src/features/issues/index.ts`; `ui/src/routes/$workspace/projects.$key.epics.$epic_id.tsx`;
    `docs/ui/design/detail-pages.md`.
  - ACs: AC-1, AC-9, AC-12. Source: 4.4 "Tabs", "Empty state", "Viewer"; 4.6; `proto:EpicDetail.tsx:252-258,277-335`.
  - Depends on: ED.2, ED.3, dn-dof.4.
- **ED.5 (dn-88t.6) Live test and ship** (sonnet). Flows 1-7 on `just dev` in light and dark at 375 and 1280, screenshots;
  `just deploy-dev` and the same on https://dev.denrei.dev; the `FEATURES.md` line goes to Built.
  - Files: `FEATURES.md`. ACs: all, live. Source: 7. Depends on: ED.4.

Estimated size: Rust ~550 (ED.1a ~300, ED.1b ~250), ED.2 ~380 (Rust ~60, kit ~90, UI ~230), ED.3 ~380 (kit ~40,
UI ~340), ED.4 ~320. Tests and stories included.
