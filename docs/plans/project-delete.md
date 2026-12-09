# Delete a project

Status: **built 2026-12-09, awaiting live check on dev.** Scope decided by the user 2026-12-09 (section 1). No schema
change. About 260 non-test lines in 2 tasks. Prototype root: `../tasktracker/ui/src` (`proto:` below).

## 1. Scope (from the user, 2026-12-09)

1. Project settings get a "Danger zone" group with one row, "Delete project". The delete is permanent: every row
   of the project and every stored file goes, with no trash and no undo.
2. Only owners and admins can delete (`MemberPolicy::manage`, `src/models/workspace_member.rs:26`). Agents and
   plain members cannot.
3. The confirm dialog enables "Delete project" only when the typed text, trimmed, equals the project name. It names
   what is lost ("its issues, epics, pages and files") with no counts.
4. After the delete, the user is on the workspace home and sees a toast.

## 2. Current state (measured 2026-12-09)

- Routes: `src/routes/web.rs:218-220` has `GET`, `POST` and `PATCH /api/workspaces/{slug}/projects[/{project_id}]`.
  There is no delete. The path parameter is `{project_id}` (a UUID), not the key.
- `projects::update` (`src/http/handlers/projects.rs:105-138`) locks the workspace, finds the project with
  `find_project` (`src/actions/projects.rs:26`), writes, and calls `record_change`. It has no policy.
- Policy precedent: `manager` (`src/actions/members.rs:105-112`) and `files::destroy`
  (`src/http/handlers/files.rs:145`) call `user.authorize(MemberPolicy::manage, &membership)`.
- Agents join with role `member` (`src/actions/runners.rs:335`), so `MemberPolicy::manage` refuses them. A human's
  API key or OAuth connection authenticates as that human (`src/http/principal.rs:24-62`, `src/http/guards.rs:24`), so
  the policy alone lets an owner's key delete.
- Hard-delete precedent: `delete_page_forever` (`src/actions/pages.rs:448-462`): transaction, `lock_workspace`,
  delete, `record_change` last.
- Cascades from `projects` (migrations `0001_01_01_0000NN_*.rs`): statuses (09:7), issues (10:21), labels (13:17),
  epics (24:22), facts/agent_memories (25:32), pages (27:20), reference_targets.project_id (17:45). From issues:
  activity (11:9), comments (12:8) and on to comment_reactions (12:29), issue_labels (13:42), issue_relations both
  sides (14:6, 14:8), reference_targets.issue_id (17:40), links source and target (28:21, 28:36). From epics:
  activity.epic_id (29:4), epic_comments (29:19), epic_pages (27:71). From pages: page_favorites (27:62), epic_pages
  (27:72), links (28:16, 28:31). `issues → statuses` is NO ACTION (10:25-27); Postgres checks it at the end of the
  statement, after both cascades ran.
- SET NULL, not cascade: `files.issue_id`, `files.comment_id` (15:9-17), `files.page_id` (27:83-86),
  `issues.parent_id` (10:29), `agent_memories.source_issue_id/source_comment_id/source_epic_id` (25:14-27).
  `issues.epic_id` references `epics (project_id, id)` (24:46), so an issue can only point at an epic of its own
  project: no cross-project case.
- Files: a file belongs to an issue, a comment or a page through those three columns, or to a reference through
  `references.file_id` (17:9). The hourly `sweep_files` (`src/actions/files.rs:257`, scheduled in
  `src/console/mod.rs:17`) marks unclaimed rows, and `purge_deleted_files` (`:333-356`) purges rows marked more than
  `DELETED_FILE_RETENTION_DAYS` (1) ago with `purge_file` (`:360-374`). `purge_file` re-checks the mark under
  `lock_workspace`, then calls `storage::disk(&file.disk)?.delete(&file.path)` (`:368`, the same call as
  `src/http/handlers/files.rs:181`) and deletes the row. The sweep finds objects only through file rows, plus the
  `uploads/` prefix (`:380`); an object under `files/` with no row is never found.
- Live sync: `record_change` (`src/sync.rs:27`) must be the last statement of the transaction. The hub sends `data:
  null` for a Delete (`src/hub.rs:147-150`). In the SPA, a collection applies a Delete only to rows it holds
  (`ui/src/lib/live/index.ts:61-71`). Issues, statuses and epics are collections scoped per project
  (`ui/src/features/issues/issues-data.ts:82-107`, `epics-data.ts:43`); labels are one workspace collection
  (`labels-data.ts:32`); page lists, favorites and links are `useLiveFetch` queries that refetch on a `pages` change
  (`ui/src/features/pages/pages-data.ts:60-166`, `ui/src/features/issues/links-data.ts:53-61`).
- UI: `ui/src/routes/$workspace/settings/projects.$key.tsx:60-91` renders `ProjectGeneralSettings` and an "Issues"
  group. Settings routes read the role as `user.workspaces.find(...).role` and gate with `MANAGER_ROLES`
  (`ui/src/routes/$workspace/settings/agents.tsx:18,33`, `ui/src/lib/roles.ts:1`). The kit has `DialogShell`
  (`packages/kit/src/components/app/dialog-shell.tsx`: `width`, `onSubmit`, `primary.tone: "danger"`,
  `primary.disabled`), `SettingsGroup/SettingsBox/SettingsRow` with `icon` and `control`
  (`packages/kit/src/components/app/settings/layout.tsx:21-110`), `ConfirmDialog` (an `AlertDialog` with no input),
  `Input` and `Label` (`packages/kit/src/components/ui/`). No type-to-confirm dialog exists.

## 3. Prototype (the approved mockups)

- Danger zone: `proto:features/project-settings/OverviewSettings.tsx:239-265`: `SettingsGroup "Danger zone"` >
  `SettingsBox` > `SettingsRow` with icon, title, description and a ghost button as `control`. It has Archive only;
  Denrei shows Delete only.
- Dialog: `DeleteWorkspaceDialog`, `proto:features/settings/GeneralSection.tsx:150-225`: `DialogShell` titled
  "Delete {name}?", width 480, a danger primary disabled until `typed.trim() === name`, the label "Type **name** to
  confirm", an autofocused input with `autoComplete="off"`. Drop on the way in: the 30-day text, the Undo toast and
  the workspace switch line.

## 4. Architecture

### 4.1 Endpoint

`DELETE /api/workspaces/{slug}/projects/{project_id}` → **204 No Content** (as `files::destroy`).

| Case | Answer |
|---|---|
| Not an active member of `{slug}` | 404 (`active_membership`) |
| Request carries an API key or OAuth token (a `Principal`) | 403 |
| Member that is not owner or admin, agents included | 403 (`MemberPolicy::manage`) |
| `{project_id}` not in this workspace | 404 (`find_project`) |
| Owner or admin, own session | 204 |

The policy check runs before the project lookup, so a member learns nothing about other workspaces' ids.

```rust
// src/routes/web.rs, beside :220
route.delete("/workspaces/{slug}/projects/{project_id}", projects::destroy);

// src/http/handlers/projects.rs
pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(ProjectParams { slug: SlugParam(slug), project_id }): Params<ProjectParams>,
    request: Request,
) -> laravel::Result<NoContent> {
    let (workspace, membership) = active_membership(&slug, user.id).await?.ok_or_else(|| laravel::abort(404))?;
    // An owner's key in an agent's hands must not wipe a project: deletes need a person's session.
    if request.extension::<Principal>().is_some() {
        return Err(laravel::abort(403));
    }
    user.authorize(MemberPolicy::manage, &membership).await?;

    delete_project(workspace.id, project_id).await?;

    Ok(NoContent)
}
```

`request: Request` as the last argument with `Params` is measured in `src/http/handlers/live.rs:41-45`.

### 4.2 Action

```rust
// src/actions/projects.rs
// purge_file re-checks deleted_at < cutoff, so the cutoff must sit after the mark.
const PURGE_AFTER_MARK_SECONDS: i64 = 1;

pub async fn delete_project(workspace_id: Uuid, project_id: Uuid) -> laravel::Result<()>;

// src/actions/files.rs, beside has_targets (:134), because they use the private is_referenced (:122)
pub async fn project_reference_ids(project_id: Uuid) -> laravel::Result<Vec<Uuid>>;
pub async fn mark_project_files(project_id: Uuid, marked_at: Timestamp) -> laravel::Result<Vec<File>>;
pub async fn drop_orphaned_references(reference_ids: &[Uuid], marked_at: Timestamp) -> laravel::Result<Vec<File>>;
```

- `project_reference_ids`: `reference_id` of every `reference_targets` row with `project_id = P` or `issue_id` in
  the project's issues.
- `mark_project_files`: files whose `issue_id` is an issue of P, whose `comment_id` is a comment on an issue of P, or
  whose `page_id` is a page of P (correlated `db::exists` conditions, as `is_referenced`/`has_targets` at
  `:122-136`), soft-deleted issues and trashed pages included. Sets `deleted_at = marked_at` and returns the rows.
- `drop_orphaned_references`: of `reference_ids`, the references with no target left (`!has_targets()`); deletes
  them, then marks and returns their files that no other reference holds (`!is_referenced()`) and that have no
  `issue_id`, `comment_id` or `page_id`.

### 4.3 Order of operations

Inside one `db::transaction`:

1. `lock_workspace(workspace_id)`.
2. `find_project(workspace_id, project_id)` or 404.
3. `project_reference_ids(project.id)`: before the cascade removes the targets.
4. `mark_project_files(project.id, marked_at)`: before the cascade nulls the file columns.
5. `Project::query().filter(Project::id.eq(project.id)).delete()`: one statement, every cascade and SET NULL in 2.
6. `drop_orphaned_references(&reference_ids, marked_at)`, appended to the file list.
7. `record_change(tx, workspace_id, &[Change { model: "projects", id, action: Action::Delete }])`, last.

After commit, for each collected file: `purge_file(file, cutoff)` with `cutoff = marked_at + PURGE_AFTER_MARK_SECONDS`.
On an error, log `error!(file_id, error, "file purge after project delete failed")` and go on; the data delete stands
and the request still answers 204. The row keeps its `deleted_at`, so `purge_deleted_files` retries it on the first
hourly sweep after one day. No object is left without a row, so nothing needs the sweep to find a bare object.

**Bound.** Nothing caps issues per project; the transaction's size is the project's own rows (comments ≤ 1000 per
issue, `src/actions/comments.rs:18`; references ≤ 200 per issue, `src/actions/references.rs:8`). It holds the
workspace row lock for its whole run, so other writes in that workspace wait. The reference id list is bound as
parameters; past 65,535 ids Postgres refuses it and the transaction rolls back with nothing deleted. The file purge
is one storage call per file, sequential, each in its own short locked transaction (local disk: microseconds; S3:
tens of ms, so a project with 1,000 files answers in tens of seconds). Upgrade when that hurts: mark the rows with a
`deleted_at` one retention period in the past and let the hourly sweep purge them.

### 4.4 Sync

Decision: **the server emits one `projects` Delete; the SPA invalidates every query of the workspace when it sees a
`projects` Delete.** Per-row Deletes would not be enough: the SPA applies a Delete only to rows a collection holds
(`index.ts:61-71`), and the rows that go stale in open tabs are in other projects (an issue's relations, a page's Linked from, a favorite), which would need extra Updates too. One
invalidation covers all of them and costs one refetch of the active workspace queries per project delete, which is
rare.

```ts
// ui/src/features/projects/projects-data.ts, inside createProjectCollection, beside the collection
const stopWatching = liveSync.register(
    slug,
    PROJECTS_MODEL,
    {
        queryKey: workspaceQueryKey(slug, PROJECTS_MODEL),
        apply: async (changes) => {
            if (changes.some((change) => change.action === "D"))
                void queryClient.invalidateQueries({ queryKey: workspaceQueryKey(slug) })
        },
    },
    "deleted",
)
collection.on("status:cleaned-up", stopWatching)
```

The scope `"deleted"` keeps this entry apart from the collection's own (`sync.ts:49`, key `slug/model/scope`); flush
matches both by prefix (`sync.ts:112-113`). A tab open on the deleted project then shows `NotFoundState`, because its
route finds no project in the list (`projects.$key.$section.tsx:33-40`, `settings/projects.$key.tsx:44`).

### 4.5 UI

| Piece | Path | Verdict |
|---|---|---|
| `TypeToConfirmDialog` | `packages/kit/src/components/app/type-to-confirm-dialog.tsx` | New, composes `DialogShell`, `Label`, `Input`; no domain words |
| `ProjectDangerZone` | `ui/src/features/projects/ProjectDangerZone.tsx`, exported from `index.ts` | New block, composes `SettingsGroup/Box/Row`, `Button variant="ghost"`, `TypeToConfirmDialog` |
| `deleteProject` | `ui/src/features/projects/projects-data.ts` | Extend `useWorkspaceProjects` actions |
| Route | `ui/src/routes/$workspace/settings/projects.$key.tsx` | Extend: render the block after "Issues" for `MANAGER_ROLES` only |

```ts
export type TypeToConfirmDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    title: string
    phrase: string
    confirmLabel: string
    onConfirm: () => Promise<unknown>
    children: ReactNode
}

export type ProjectDangerZoneProps = {
    projectName: string
    onDelete: () => Promise<unknown>
}
```

- `TypeToConfirmDialog`: width 480; the primary is `tone: "danger"` and disabled until `typed.trim() === phrase`, and
  while `onConfirm` runs. `children` is the body text. The label reads "Type **{phrase}** to confirm". On a rejected
  `onConfirm` it stays open with the primary enabled again; the caller reports the error.
- `ProjectDangerZone`: row icon `Trash2`, title "Delete project", description "Delete this project and everything in
  it", control "Delete…". The dialog: title "Delete {projectName}?", confirm "Delete project", body "Its issues,
  epics, pages and files are deleted for good. This cannot be undone."
- `deleteProject(project_id)`: `api("DELETE", .../projects/{project_id})`; no local write, the Delete delta removes
  the row (4.4).
- Route `onDelete`: `await deleteProject(project.project_id)`, then `navigate({ to: "/$workspace", params: { workspace } })`,
  then `toast.add({ title: "Deleted {name}" })`. On failure: `toast.add({ title: error.message, type: "error" })`
  (as `LabelsSettings.tsx:29`) and rethrow so the dialog stays open.

Stories:

- `packages/kit/src/components/app/type-to-confirm-dialog.stories.tsx` (`Components/TypeToConfirmDialog`, autodocs):
  `Empty` (primary disabled), `Mismatch`, `Matched` (play: typing the phrase enables the primary), `Pending`,
  `LongPhrase`, `Perf` (a keystroke within 8.3 ms, `packages/kit/src/test/perf.ts`).
- `ui/src/features/projects/ProjectDangerZone.stories.tsx` (`Blocks/Projects/ProjectDangerZone`): `Default`,
  `DialogOpen`.
- `ui/src/features/projects/ProjectSettings.page.stories.tsx` (`Pages/Projects/Project settings`), add:
  `DeletingTheProjectGoesHome` (MSW `http.delete("/api/workspaces/acme/projects/:project_id")` → 204; play types the
  name, confirms, expects the workspace home and the toast), `DeleteFailureKeepsTheDialog` (MSW 500),
  `MembersSeeNoDangerZone` (user with role `member`).

### 4.6 Docs

- `docs/spec/domain-model.md` §4.2 Projects: one bullet: owners and admins delete a project from project settings →
  Danger zone by typing its name; the delete is permanent and removes its issues, epics, pages, labels, statuses,
  memories and files; relations and links from other projects to it go.
- `FEATURES.md` Projects: "📋 Delete a project (plan `docs/plans/project-delete.md`)", then 🚧 and ✅.

## 5. Acceptance criteria

```
AC-1  As an owner, I want to delete a project, so that its data is gone for good.
      GIVEN an owner session and project P WHEN DELETE .../projects/{P} THEN 204 and P is not in GET .../projects
      Verify by: tests/projects.rs an_owner_deletes_a_project

AC-2  As an admin, I want the same.
      GIVEN an admin session WHEN DELETE THEN 204
      Verify by: tests/projects.rs an_admin_deletes_a_project

AC-3  As a workspace, I want plain members kept out, so that one person cannot wipe shared work.
      GIVEN a member session WHEN DELETE THEN 403 and P still exists
      Verify by: tests/projects.rs a_member_gets_403_and_nothing_is_deleted

AC-4  As an owner, I want agents and keys kept out, so that an agent cannot wipe a project.
      GIVEN a write-scoped API key of an agent, and one of the owner (an_api_key, tests/common/http.rs:153)
      WHEN DELETE with each THEN 403 both times and P still exists
      Verify by: tests/projects.rs a_token_gets_403_even_for_an_owner

AC-5  As a tenant, I want other workspaces' projects invisible.
      GIVEN an owner of workspace A WHEN DELETE .../A/projects/{project of B} THEN 404 and B's project exists
      Verify by: tests/projects.rs a_project_of_another_workspace_is_404_on_delete

AC-6  As an owner, I want every dependent row gone.
      GIVEN P with a status, an issue with a comment, reaction, label, relation, activity, reference and link,
            a project label, an epic with activity, a comment and a page, a memory, a page with a favorite
      WHEN DELETE THEN 204 (this also proves issues → statuses NO ACTION does not block) and each of
            statuses, issues, activity, comments, comment_reactions, issue_labels, issue_relations,
            reference_targets, references, links, labels, epics, epic_comments, epic_pages, agent_memories,
            pages, page_favorites has zero rows for P
      Verify by: tests/projects.rs deleting_a_project_removes_every_dependent_row (one count per table)

AC-7  As an owner, I want its files gone from storage at once.
      GIVEN a fake disk (fake_default_disk, tests/common/http.rs:92) and files on an issue, a comment, a page
            and a reference of P WHEN DELETE THEN no files row remains for them and each path is missing on the disk
      Verify by: tests/projects.rs deleting_a_project_deletes_its_files_and_objects

AC-8  As a member of another project, I want my issue to survive.
      GIVEN issue Q in project R with a relation to and a link to an issue of P
      WHEN P is deleted THEN Q exists, its relation and link rows are gone
      Verify by: tests/projects.rs other_projects_keep_their_issues_and_lose_the_ties

AC-9  As a teammate with the app open, I want the project to vanish live.
      GIVEN a second socket on the workspace WHEN P is deleted THEN it receives a delta with
            {model: "projects", id: P, action: "D", data: null}; and in the SPA a projects "D" invalidates
            every ["workspaces", slug] query
      Verify by: tests/live.rs a_project_delete_reaches_other_sockets;
            ui/src/features/projects/projects-data.test.ts a_project_delete_refetches_the_workspace

AC-10 As an owner, I want a deliberate gate, so that I do not delete by accident.
      GIVEN the dialog open WHEN the input is empty or not the exact name THEN "Delete project" is disabled;
      WHEN the name is typed (surrounding spaces ignored) THEN it is enabled
      Verify by: kit stories Empty, Mismatch, Matched (play)

AC-11 As an owner, I want to land somewhere useful.
      GIVEN a successful delete THEN the workspace home shows and a toast says "Deleted {name}";
      GIVEN a failed delete THEN the dialog stays open and an error toast shows
      Verify by: page stories DeletingTheProjectGoesHome, DeleteFailureKeepsTheDialog; live check on dev
```

## 6. Tasks

1. **PD.1 Server** (~110 lines + tests): route, `projects::destroy`, `delete_project`, the three `files.rs` helpers;
   AC-1 to AC-9 server half. Source: 4.1-4.3.
2. **PD.2 SPA** (~150 lines + stories): `TypeToConfirmDialog` and stories, `ProjectDangerZone` and story,
   `deleteProject` and the sync invalidation with its Vitest, route wiring, page stories, spec bullet and FEATURES
   line; AC-9 client half, AC-10, AC-11. Source: 4.4-4.6. Runs beside PD.1 on MSW; live check after both.

## 7. Struck

- Archive / unarchive (the prototype's only Danger zone row): not asked.
- Soft delete, trash, undo, a 30-day grace: the user chose a permanent delete.
- Counts in the dialog ("12 issues"): the user said no counts.
- A queued job: none exist; one transaction is enough at today's sizes (4.3 bound).
- Per-row sync Deletes for issues, epics, pages, labels, statuses: more code and still stale across projects (4.4).
- Deleting with an API key or over MCP: session only (4.1). An MCP `project_delete` tool is not built.
- Leaving files to the sweep: up to two days of bytes after a "permanent" delete.

## 8. Open questions

- ~~Path by key or id?~~ By `{project_id}`, as the PATCH beside it (`web.rs:220`).
- ~~Can an owner's API key delete?~~ No: 403 for every token, so an agent using a person's key cannot wipe a project.
  Lead to confirm with the user.
- ~~Files left for the sweep or deleted now?~~ Now, after commit, with the sweep as the retry (4.3).

## Spec correction (2026-12-09)

`issues.parent_id` is checked at the app level to name an issue of the same project (422 "The parent must be an issue of this project"), and `issues.epic_id` is already same-project. So no issue of another project has a parent in the deleted one: the "their sub-issues lose the parent" clause in 4.6 and the `parent_id` part of AC-8 do not apply. AC-8 covers relations and links only; the domain-model bullet drops the parent clause. The SET NULL on `issues.parent_id` stays, for the deleted project's own issues, which the cascade removes anyway.

## 9. Review

Not reviewed yet.
