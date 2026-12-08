# Plan: project epics

Status: approved for slicing. Idea and scope decided by the user 2026-12-08; schema approved by the user 2026-12-08 (`bd memories epics-schema-approved`); DatePicker packages approved 2026-12-08 (`bd memories epics-datepicker-deps-approved`). No code.

Epic: dn-0rv. Branch: `issues/10-epics` (`FEATURES.md:24`).

## Goal

A member groups the issues of a project into epics. Each project gets an Epics section with a list and a "New epic" dialog. Each epic gets a page that shows its issues and one progress bar. Every issue gets an "Epic" property, set from the issue page and from the peek. The project issue list can group by epic.

Nobody sets the state of an epic. Denrei works it out from the epic's issues.

## User answers (2026-12-08, also `bd memories epics-direction`)

- Core only:
  - an Epics section in the project, with a list and a "New epic" dialog;
  - an epic page that shows the epic's issues and a progress bar;
  - an "Epic" property on the issue: an issue is in at most one epic, set from the issue page and the peek with a picker;
  - grouping the project issue list by epic.
- Epic fields: title, description, lead (a person), start date, target date, color. The description uses the shared editor `@denrei/editor` (`DocumentEditor`), the same one the issue description uses. Reuse it; do not fork it.
- The state is derived from the epic's issues. There is no state picker. The rules (`docs/spec/issues-and-epics.md` §4.4):
  - Canceled and duplicate issues do not count.
  - **Planned**: no counted issue has started or completed. This includes an epic with no issues.
  - **In progress**: a counted issue has started or completed, and a counted issue is still open.
  - **Done**: the epic has issues and none is open.
  - The prototype's manual Active, Planned, Paused, Completed picker is not ported.
- Progress bar: completed issues out of counted issues. No numbers beside it (repo rule: no counters, no tally badges). A number for accessibility goes in aria only.
- Later: linked pages, planned releases, the critical path, agent breakdown.

## Dependencies measured (2026-12-08)

- Postgres is 18 (`compose.yaml:4`, `image: postgres:18-alpine`). `ON DELETE SET NULL (column_list)` exists since Postgres 15. (measured: the image tag; the clause: Postgres documentation, assumed, checked by the schema test in task 1.1)
- Laravel Rust 0.2 has `table.date(...)` mapped to `laravel::time::civil::Date` (`docs/schema.md:171`, `docs/models.md:164-192` in the crate). (measured: crate docs)
- The schema builder's `null_on_delete()` sets every column of the key to NULL (`docs/schema.md:395-398`). On the composite key `(project_id, epic_id)` that would null `issues.project_id`, which is `not null`. So the foreign key is raw SQL in the migration, as the partial indexes already are (`0001_01_01_000010_create_issues_table.rs:42-44`). (measured: crate docs)
- `civil::Date` reads and writes JSON as `"YYYY-MM-DD"` through serde, and `#[laravel::input]` accepts `Sometimes<Option<Date>>`. (assumed, checked in task 2.2 with a request test)
- An input field of an `Enum`-derived type accepts only the variants' serde names and "fails validation" otherwise (crate `docs/validation.md:179-200`); `Hue` derives `Enum` (`src/models/project.rs:7-9`). (measured: crate docs; that the 422 names `hue` is assumed, checked by a request test in task 2.2; the fallback is `hue: String` with `#[validate(one_of(...))]` over the nine names, parsed after validation)
- `db::FromRow` decodes the `Hue` enum from a `text` column in a raw query, as `#[model]` does. (assumed, checked in task 2.1; the fallback is a `String` field parsed with `Hue`'s serde)
- No new crate. Three new npm packages in `packages/kit`, approved by the user 2026-12-08: `chrono-node`, `date-fns`, `react-day-picker`. Task 3.2 names the versions; they go in `packages/kit/package.json`, never in the stack docs. The prototype uses the same three (`../tasktracker/ui/package.json:49,54,59`). None of them is in Denrei now: `packages/kit/package.json` and `ui/package.json` do not list them. (measured)
- The prototype `DatePicker` (`../tasktracker/ui/src/components/app/pickers/DatePicker.tsx`, 174 lines) imports `chrono-node`, `date-fns`, `lucide-react`, `Calendar` from `@/components/ui/calendar`, `Command`, `CommandItem`, `CommandList`, and `PickerBaseProps`, `PickerInput`, `PickerPopover`, `PickerTrail`, `pickerItem`, `usePickerOpen` from `./PickerList` (lines 1-7). Its props are `PickerBaseProps & { value: string | undefined; onChange: (date: string | undefined) => void; placeholder?: string; clearLabel?: string }` (lines 9-16); `value` is `YYYY-MM-DD`. It shows a text input parsed by `chrono.parseDate(text, today, { forwardDate: true })` (line 84), five quick rows (lines 21-27), a clear row when a date is set (lines 117-124), "Can’t read “…” as a date" when nothing matches (lines 127-135), and a `Calendar` with `mode="single"` and `weekStartsOn={1}` outside `Command` (lines 137-147). The prototype epic surfaces pass only `value`, `onChange`, `clearLabel` and a trigger child (`NewEpicDialog.tsx:171-184`, `EpicDetail.tsx:493-525`). (measured)
- The prototype `Calendar` (`../tasktracker/ui/src/components/ui/calendar.tsx`, 188 lines) is the shadcn `calendar` with one local addition, `labelDayButton` (lines 9-17), which starts each day button name with the visible day number. It imports `react-day-picker` and `@/components/ui/button` (lines 3-7). (measured)
- The shadcn registry item `@shadcn/calendar` depends on `react-day-picker` and `date-fns` and the registry `button` (shadcn MCP, 2026-12-08). The kit runs the shadcn CLI 4.24.0 (`packages/kit/package.json`) with style `base-nova` (`packages/kit/components.json`); the prototype ran 4.22 with the same style (`../tasktracker/ui/package.json:62`, `../tasktracker/ui/components.json`). The kit has `button.tsx` with `buttonVariants` and a `ghost` variant (`packages/kit/src/components/ui/button.tsx:15,57`), `command.tsx` and `popover.tsx`. (measured; that `shadcn add calendar` in the kit gives the prototype file minus `labelDayButton` is assumed, checked by a diff in task 3.2)
- `@base-ui/react` 1.9.0 has `date-fns ^4.0.0` as an optional peer (`pnpm-lock.yaml:396-406`); `date-fns` 4.4.0 fits it. (measured)
- The kit `PickerList.tsx` keeps `PickerInput` (lines 98-120) and `pickerItem` (lines 133-134) private, and has no `PickerTrail`: `PickerItem` writes the trail inline (lines 263-269). The prototype exports all three (`../tasktracker/ui/src/components/app/pickers/PickerList.tsx:108,138,290-301`). (measured)

## Current state (checked 2026-12-08)

Schema and backend: nothing for epics exists yet.

- No `epics` table and no `epic_id` column: `rg -i epic database src` finds nothing. The 23 migrations end at `0001_01_01_000022_seed_denrei_cli_client.rs`.
- "Issue data model for later epics" (`FEATURES.md:34`) added activity, comments, labels, relations and files. It added nothing for epics.
- `GLOSSARY.md:35-41` defines **Epic** ("an issue is in at most one epic") and **Epic state** (`planned`, `in_progress`, `done`). The Epic state entry says only "Canceled issues do not count"; the user and the spec also leave out duplicate issues (see "Contradictions").
- `projects`: `(workspace_id, id)` is unique (`0001_01_01_000008_add_issue_numbering_to_projects.rs:8`), and labels and issues reference it as a composite key (`0001_01_01_000013_create_labels_tables.rs:16-19`, `0001_01_01_000010_create_issues_table.rs:20-23`). The color column is `hue` with nine values (`0001_01_01_000006_create_projects_table.rs:16-19`), read into `models::Hue` (`src/models/project.rs:7-19`). Projects have no soft delete.
- `issues`: soft delete through `deleted_at` (`0001_01_01_000016_add_deleted_at_to_issues.rs:5-12`). The status reference is the composite `(project_id, status_id)` (`0001_01_01_000010_create_issues_table.rs:24-28`). The delegate column shows the partial-index pattern for a nullable reference (`0001_01_01_000019_add_agents_to_users_and_issues.rs:24-37`).
- `statuses.category` is one of `backlog`, `unstarted`, `started`, `completed`, `canceled`, `duplicate` (`0001_01_01_000009_create_statuses_table.rs:17-20`). No code path changes a status's category: statuses are seeded per project (`src/http/handlers/projects.rs:15-22`) and only read after that.
- Issue writes go through `src/actions/issues.rs`: `IssueChange` (lines 43-56), `IssueView` (59-76, `IssueView::new` 79-98), `update_issue` (523-619, field diff into `issue.changed` activity at 580-589 and 610-613), `set_deleted_at` (374-405). `ensure_status_in_project` (284-293), `ensure_active_member` (295-309) and `ensure_user_kind` (311-323) are the validation helpers. `ensure_user_kind`'s messages name the assignee and the delegate (lines 314-317).
- A second path changes an issue's status: marking a duplicate moves the issue to the Duplicate status (`src/http/handlers/issue_relations.rs:114-127`). The MCP tool builds an `IssueChange` literal (`src/http/mcp.rs:432-442`), so a new field must be added there.
- Live sync: `record_change` (`src/sync.rs:27`) runs as the last statement of the transaction; `hub::load` (`src/hub.rs:191-238`) is a closed `match` on the model name. A new model needs an arm.
- Authorization of projects and issues: any active member, else 404, through `active_membership` (`src/http/handlers/workspaces.rs:119`), used in `src/http/handlers/projects.rs:50-58` and `src/http/handlers/issues.rs:36-55`. Only managers delete other people's comments (`src/http/handlers/comments.rs:75-77`, `MemberPolicy::manage` in `src/models/workspace_member.rs:22-29`). Writers take `lock_workspace` (`src/actions/members.rs:115`).
- Project API routes: `src/routes/web.rs:147-186`. The issue list caps at `ISSUES_PER_PROJECT` 1000 (`src/http/handlers/issues.rs:15`).

UI:

- The Epics section exists as a placeholder: `projectSections` has `{ id: "epics", label: "Epics", icon: Layers }` (`ui/src/features/projects/project-sections.ts:5`), and `ui/src/routes/$workspace/projects.$key.$section.tsx:58-65` shows "Nothing here yet" for every section except issues. `ProjectSection.page.stories.tsx:17-28` checks the Epics title and the active nav link. `FEATURES.md:22` says "Epics and Pages are placeholders".
- Issue data: `IssueData` (`ui/src/features/issues/issues-data.ts:15-32`) and `IssueChange` (54-68) have no `epic_id`. Live collections come from `createWorkspaceCollection` (`ui/src/lib/live/index.ts:30`); issue saves of whole values run in order through `saveInOrder` and `isLatestSave` (`issues-data.ts:79-84`).
- The issue description editor: `DocumentEditor` in `ui/src/features/issues/IssueMain.tsx:83-93`. Its props are in `packages/denrei-editor/src/types.ts:23-35`; `upload`, `resolveFile` and `references` are optional. Without `upload` the slash menu offers no media items (`packages/denrei-editor/src/slash-items.tsx:207`). The editor commits on blur and on unmount (`packages/denrei-editor/src/editor-impl.tsx:122`, `:133`).
- Grouping: `GROUP_BY` (`ui/src/features/issues/view-search.ts:2`), `groupIssues` (`issue-groups.ts`), `groupDisplayOf` (`group-display.tsx`), the select in `DisplayOptions.tsx:21-27`. The board shares the same `GROUP_BY`; its `groupChange` (`IssueBoard.tsx:58-66`) falls through to the assignee for an unknown group, so a new group needs its own arm there.
- Issue aside: `IssueProperties.tsx` (groups Properties, Reporter, Parent, Labels). Peek: `IssuePeekBody.tsx` (chips). `PropertyPicker` (`use-issue-properties.ts:5`) lists the pickers that one `open` state controls.
- Activity text: `FIELD_NAMES` (`ui/src/features/issues/activity-text.ts:14-20`) names fields of `issue.changed`; an unknown field reads as its raw name.
- Kit pieces that exist (`packages/kit/src/components/app/`): `ListRow`, `List`, `GroupBand` (`list.tsx`, no count slot), `PropGroup`, `PropRow` (`properties.tsx:6-24`), `PersonPicker`, `PickerPopover`, `PickerList`, `usePickerOpen` (`pickers/`, `PickerOption.group` at `PickerList.tsx:29-36`), `HuePicker` (`hue-picker.tsx`, inline radio group), `HueDot` (`pills.tsx:68-72`), `Chip` (`pills.tsx:46-66`), `DialogShell` (`dialog-shell.tsx:10-39`), `ConfirmDialog` (`confirm-dialog.tsx:14-25`), `RowMenu` (`row-menu.tsx`), `SplitView` (`responsive.tsx:34-52`), `EmptyState`, `ViewHeader`, `Breadcrumb` (`chrome.tsx`), `NotFoundState` (`route-states.tsx:56`), `Input` (`components/ui/input.tsx`), `Command` (`components/ui/command.tsx`), `Button` (`components/ui/button.tsx`). The kit has no progress bar, no `Calendar` and no `DatePicker`: `packages/kit/src/components/ui/` has no `calendar.tsx` and `pickers/index.ts:1-4` exports only `LabelPicker`, `PersonPicker`, `PickerList`, `PickerPopover` and `usePickerOpen`. `ProgressRing` is private to `collapsible-section.tsx:75-77`.
- Prototype (`../tasktracker/ui/src/features/epics`): `parts.tsx` (state labels and icon 28-56, the manual state picker 58-92, `EpicMark` 96-101, `EpicRow` 161-299, `BreakdownBar` 333-359), `EpicList.tsx` (toolbar, grouping, list, context menu), `NewEpicDialog.tsx` (dialog with hue, name, `DocumentEditor`, state, lead and date chips), `EpicDetail.tsx` (`EpicMain` 207-337, `EpicTitle` 352-391, `EpicAside` 460-609). The issue picker for epics is `../tasktracker/ui/src/components/app/pickers/EpicPicker.tsx`; the issue aside places it in a group "Epic" (`../tasktracker/ui/src/containers/IssuePropertiesContainer.tsx:215-226`). The prototype has no group-by-epic.

This plan adds: the `epics` table and `issues.epic_id`; epic actions, handlers and a `hub::load` arm; `epic_id` on issue reads and writes; a `ProgressBar`, the shadcn `Calendar` and a ported `DatePicker` in the kit; an epics data layer and `EpicPicker` in `features/issues`; the Epics section and the epic page in a new `features/epics`; the Epic property on the issue page and peek; group by epic in the issue list and board.

## Glossary changes (to `GLOSSARY.md` before code)

- **Epic state**: replace "Canceled issues do not count toward its progress." with "Canceled and duplicate issues do not count toward its state or its progress." The values stay `planned`, `in_progress`, `done`.
- **Epic**: add "It has a title, a description, a lead, a start date, a target date and a color." No other new term: lead, start date and target date are plain words.

## Architecture

```text
 browser                                          Denrei host
┌─────────────────────────────┐                 ┌──────────────────────────────────────────────┐
│ Epics section ─ useProjectEpics ─ GET/POST ──►│ handlers/epics.rs ─► actions/epics.rs        │
│ Epic page ──── PATCH/DELETE epic ────────────►│   one aggregate query per list or epic       │
│ Issue aside, peek ─ PATCH issue {epic_id} ───►│ actions/issues.rs update_issue               │
│ Issue list "Group by epic" (client only)      │   + epic_changes(old, new) on status/epic    │
│                                               │ record_change ─► NOTIFY ─► hub::load("epics")│
│ ◄── delta "epics" (EpicView) ◄────────────────│   recomputes state and counts for one epic   │
└─────────────────────────────┘                 └──────────────────────────────────────────────┘
```

How the pieces connect:

- The browser holds one `epics` collection per project (`createWorkspaceCollection`, model `epics`, scope `project_id`). The Epics list, the epic page, the `EpicPicker` and group by epic all read it.
- `EpicView` carries `state`, `counted_issues` and `completed_issues`. The server computes them in the SQL that builds the view. The browser never counts issues for an epic.
- An issue write that can change an epic's counts adds `Change { model: "epics", action: Update }` for each epic it touches, from `epic_changes(before, after)`. That happens when the issue's `status_id` or `epic_id` changes, when the issue is deleted or restored, and when a duplicate mark moves it to the Duplicate status. `record_change` sends those changes with the issue's own. `hub::load("epics", id, workspace_id)` then runs the aggregate for that one epic, so every open tab gets the new state and bar.
- The epic page's issue list reads the project `issues` collection that the Issues section already uses (`useProjectIssues`) and filters it by `epic_id`. Setting an epic on an issue is a normal issue `PATCH` with `epic_id`.
- Deleting an epic deletes the row. The foreign key sets `epic_id` to NULL on its issues. The action sends `issues` Update changes for those issues and an `epics` Delete change.

### Decided

- **State is computed on read, never stored.** Cost: the list is one query per page (`project_epics`, below); one epic is one query (`epic_view`), used for the `POST` and `PATCH` responses and by `hub::load`. Both join `issues` through the new partial index on `epic_id` and `statuses` by primary key. No N+1: the list reads the epics and their counts in one `GROUP BY`. An issue change in an epic costs one extra `hub::load` query for that epic. An issue with no epic costs nothing extra. A stored state would need the same triggers plus a write, and could go stale; no measurement says it is needed.
- **A fully canceled epic reads Done.** "Done: the epic has issues and none is open" is checked first. An epic whose issues are all canceled or duplicate has issues and none open, so it is Done. Its bar is empty because no issue counts, and its aria text says "No issues count toward progress". This follows §4.4 word for word.
- **Soft-deleted issues do not count and are not listed.** The aggregate joins `issues` with `deleted_at IS NULL`. A deleted issue keeps its `epic_id`, so a restore brings it back into the epic.
- **Hard delete for epics.** Projects have no soft delete; issues have it to restore work. An epic only groups issues; deleting it keeps every issue. A confirm dialog guards it.
- **Any active member may list, view, create, edit and delete epics.** That is the projects and issues pattern (`active_membership`, else 404). Issue delete is open to any member too.
- **`hue` is the color column, as on projects and labels.** It reuses `models::Hue`, the database check, `HuePicker` and `HueDot`. The UI word is "Color".
- **The epic's color shows as a `HueDot`** beside its title in rows, the picker, group bands and the epic page. The prototype's tinted `Layers` icon (`EpicMark`, `parts.tsx:96-101`) is not ported: the kit has a hue background class (`hueSolidClass`) and no hue text class, and the dot needs none.
- **Dates use the prototype `DatePicker`, ported into the kit now** (user 2026-12-08). The shadcn `Calendar` it needs is installed into the kit with the shadcn CLI (`shadcn add calendar` in `packages/kit`), and the generated file stays as generated. The prototype's `labelDayButton` (`calendar.tsx:9-17`) moves into `DatePicker`, which passes it through the `labels` prop, so the day buttons keep a name that starts with the visible number. The due-date epic (dn-2ou) reuses the kit `DatePicker`.
- **Picker rows carry a mark only when the mark identifies the value.** The kit `LabelPicker` gives each label option its color as `icon: <HueDot hue={label.hue} />` (`packages/kit/src/components/app/pickers/LabelPicker.tsx:39`), and `PersonPicker` gives each person an avatar. The `EpicPicker` follows `LabelPicker`: each epic option carries its `HueDot`, because the color is part of the epic, like a label's. The `DatePicker` rows are actions ("Today", "Remove start date"), and their prototype icons are decoration, so they are dropped. This is the menu-icon rule: no decorative leading icons.
- **The ported `DatePicker` keeps the prototype props except the ones no caller passes.** `value` and `onChange` keep `string | undefined` (`YYYY-MM-DD`); callers map `null` to `undefined` and back. `clearLabel` becomes required, because both epic fields pass it. `placeholder` is dropped: no caller passes it, and the text "Try “next friday” or “in 3 days”…" stays inline. The quick rows, the clear row and the parsed row are text only, without the prototype's leading `Sparkles`, `CalendarDays` and `CalendarX2` icons (see the picker-mark entry above).
- **`PickerInput`, `pickerItem` and `PickerTrail` become exports of the kit `PickerList.tsx`**, as in the prototype. `PickerTrail` is recomposed from the inline trail of `PickerItem` (lines 263-269) with a `meta` slot, and `PickerItem` uses it. That is one trail in the kit, not a second copy in `DatePicker`.
- **The lead must be an active member of kind `human`.** Same checks as the assignee. `ensure_user_kind`'s two messages become field-neutral: "Choose a person." and "Choose an agent." No test asserts the old text (`rg "must be a person|must be an agent" tests ui/src`: no hit).
- **The target date may not be before the start date.** The table has a check; the action returns 422 on `target_date` first.
- **The list reads at most 200 epics per project** (`EPICS_PER_PROJECT`, a `LIMIT` on `project_epics`), as the issue list reads at most `ISSUES_PER_PROJECT` (`src/http/handlers/issues.rs:15,53`). Create has no cap and no count. The list has no paging and no virtualization: 200 plain rows render in one pass. An epic past the limit is not in the collection, so the `EpicPicker` and group by epic do not show it (see the group-by-epic entry below).
- **No endpoint reads one epic.** The epic page, the picker and the bands read the project `epics` collection, so `GET …/epics/{epic_id}` has no caller and is not built. The list and the live delta carry the whole `EpicView`, the description included, because the epic page reads the description from the collection.
- **The epic page lists at most `ISSUES_PER_PROJECT` issues.** Its issue list filters the project `issues` collection, which holds the newest 1000 live issues of the project (`src/http/handlers/issues.rs:15,50-54`, ordered by number, newest first). In a project with more than 1000 issues, an epic's older issues do not show on its page, while its state and bar, counted on the server, still include them. A server `epic_id` filter is a follow-up (see "Not building now").
- **The epic's description gets no uploads, mentions or issue references in this epic.** `DocumentEditor` is used with no `upload`, `resolveFile` or `references`. `files` has only `issue_id` and `comment_id` owners (`0001_01_01_000015_create_files_table.rs:7-17`), and references are stored per issue. The slash menu then shows no media items.
- **The New epic dialog uses `DocumentEditor`** (port of `NewEpicDialog.tsx:144-152`, `handles={false}`). The description reaches the form on blur and on unmount; pressing Create blurs the editor first.
- **The epic page's issue list reuses `ProjectIssues`** with a new `epicId` filter. It renders `IssueList` grouped by status, and the peek. On the epic page `IssueList` gets an `empty` slot and no `onCreate`, so it shows no "New issue" buttons.
- **Group by epic is a client grouping**, like status, assignee and label. Groups follow the epics list order (target date, then title); "No epic" is last. An issue whose `epic_id` is not in the `epics` collection (past the list limit, or deleted and not yet cleared in this tab) goes to "No epic". On the board, dragging a card to an epic column sets `epic_id`; `groupChange` (`IssueBoard.tsx:58-66`) gets its own epic arm, because without it the drop falls through to the assignee.
- **A lead who is no longer an active member shows as no lead.** `lead_id` stays in the row (users are not deleted), but the people list holds only active members, so `EpicRow` and `EpicProperties` find no person and show the empty lead, as for an epic with no lead.
- **A failed `epic_id` save reverts like the other issue properties.** A non-text issue change runs `issues.update(...).when("settled")` (`ui/src/features/issues/issues-data.ts:198`); the collection's `onUpdate` sends the `PATCH` (`issues-data.ts:92-102`), and when it throws, the optimistic change is rolled back. The callers show the error as they do for status and assignee: inline on the issue page (`IssuePage.tsx:128-135`), a toast in the peek (`IssuePeek.tsx:33-38`) and on the list and board (`ProjectIssues.tsx:24-32`).
- **Setting an epic records `issue.changed` with field `epic_id`**, through the existing field diff in `update_issue`. The activity line reads "changed the epic" (`FIELD_NAMES`). Deleting an epic writes no activity on its issues.
- **Epic data lives in `features/issues`** (`epics-data.ts`, `epic-icons.tsx`, `EpicPicker.tsx`), as `labels-data.ts` does. The new `features/epics` (section and page) imports from `@/features/issues`; `features/issues` never imports `features/epics`. So no import cycle appears between the two features.
- **The save queue moves to `lib/live`.** Epic title and description saves send whole values, like issue descriptions. `saveInOrder` and `isLatestSave` (`issues-data.ts:79-84`) move to `ui/src/lib/live/save-queue.ts` as `createSaveQueue`, and both collections use it. The "second copy" rule applies: `issues-data.ts` is already touched for `epic_id`.

## Schema (approved by the user 2026-12-08)

```text
epics
  id uuid pk
  workspace_id uuid not null
  project_id uuid not null
  title text not null                check (char_length(title) between 1 and 255)
  description text not null default '' check (char_length(description) <= 100000)
  lead_id uuid null                  references users (id) on delete set null
  start_date date null
  target_date date null
  hue text not null                  check (hue in ('red','orange','amber','green','teal','blue','indigo','purple','pink'))
  created_at timestamptz not null
  updated_at timestamptz not null
  foreign key (workspace_id, project_id) references projects (workspace_id, id) on delete cascade
  unique (project_id, id)            -- target of the issues key below; its index also serves the project list
  check (start_date is null or target_date is null or start_date <= target_date)

issues (alter)
  epic_id uuid null
  foreign key (project_id, epic_id) references epics (project_id, id) on delete set null (epic_id)
  index issues_epic_id_index on issues (epic_id) where epic_id is not null
```

Why each part exists:

- `workspace_id` scopes every query to its workspace, as on `labels` and `issues`. The composite key to `projects` keeps an epic in a project of its own workspace and removes it with the project.
- `unique (project_id, id)` lets `issues` point at `(project_id, epic_id)`. The database then refuses an epic of another project. `ON DELETE SET NULL (epic_id)` clears only `epic_id` when an epic is deleted. It is raw SQL (see "Dependencies").
- `lead_id` references `users`, as `assignee_id` does. `on delete set null` matches `delegate_id`. The action checks active membership and kind.
- `start_date` and `target_date` are `date`: an epic plans by day, with no time zone.
- `description` has the same cap as `issues.description`.
- The partial index on `issues (epic_id)` serves the aggregate, the delete and the foreign-key check. Most issues have no epic, so the partial index stays small.
- Not added: `state` (derived), counts (derived), `deleted_at` (hard delete), `sort_order` (list ordered by target date), `created_by` (no screen reads it), an index on `target_date` (the sort covers one project's epics, found through the `(project_id, id)` index).

What exists and needs no change: `projects (workspace_id, id)` unique, `statuses.category`, `issues.deleted_at`, `activity` (issue-keyed; `epic_id` changes are issue activity), the `files` owners.

Rust model and views:

```rust
// src/models/epic.rs
#[model]
pub struct Epic {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub project_id: Uuid,
    pub title: String,
    #[default]
    pub description: String,
    pub lead_id: Option<Uuid>,
    pub start_date: Option<Date>,
    pub target_date: Option<Date>,
    pub hue: Hue,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

// src/models/issue.rs: Issue gains
pub epic_id: Option<Uuid>,
```

```rust
// src/actions/epics.rs
const EPICS_PER_PROJECT: i64 = 200;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum EpicState {
    Planned,
    InProgress,
    Done,
}

pub struct IssueCounts {
    pub total: i64,
    pub open: i64,
    pub started: i64,
    pub completed: i64,
}

pub fn epic_state(counts: &IssueCounts) -> EpicState {
    if counts.total > 0 && counts.open == 0 {
        return EpicState::Done;
    }
    if counts.started + counts.completed > 0 {
        return EpicState::InProgress;
    }
    EpicState::Planned
}

#[derive(db::FromRow)]
struct EpicRow {
    epic_id: Uuid,
    project_id: Uuid,
    title: String,
    description: String,
    lead_id: Option<Uuid>,
    start_date: Option<Date>,
    target_date: Option<Date>,
    hue: Hue,
    created_at: Timestamp,
    updated_at: Timestamp,
    issue_count: i64,
    open_count: i64,
    started_count: i64,
    completed_count: i64,
}

#[derive(Serialize)]
pub struct EpicView {
    epic_id: Uuid,
    project_id: Uuid,
    title: String,
    description: String,
    lead_id: Option<Uuid>,
    start_date: Option<Date>,
    target_date: Option<Date>,
    hue: Hue,
    state: EpicState,
    counted_issues: i64,
    completed_issues: i64,
    created_at: Timestamp,
    updated_at: Timestamp,
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewEpic {
    #[validate(required, max_length(255))]
    pub title: String,
    #[validate(max_length(100000))]
    pub description: Option<String>,
    pub lead_id: Option<Uuid>,
    pub start_date: Option<Date>,
    pub target_date: Option<Date>,
    pub hue: Hue,
}

#[laravel::input]
#[validate(authenticated)]
pub struct EpicChange {
    #[validate(required, max_length(255))]
    pub title: Sometimes<String>,
    #[validate(max_length(100000))]
    pub description: Sometimes<String>,
    pub lead_id: Sometimes<Option<Uuid>>,
    pub start_date: Sometimes<Option<Date>>,
    pub target_date: Sometimes<Option<Date>>,
    pub hue: Sometimes<Hue>,
}

pub async fn project_epics(workspace_id: Uuid, project_id: Uuid) -> laravel::Result<Vec<EpicView>>;
pub async fn epic_view(workspace_id: Uuid, epic_id: Uuid) -> laravel::Result<Option<EpicView>>; // hub::load, and the responses after a project-scoped find
pub async fn create_epic(workspace_id: Uuid, project_id: Uuid, input: NewEpic) -> laravel::Result<EpicView>;
pub async fn update_epic(workspace_id: Uuid, project_id: Uuid, epic_id: Uuid, change: EpicChange) -> laravel::Result<EpicView>;
pub async fn delete_epic(workspace_id: Uuid, project_id: Uuid, epic_id: Uuid) -> laravel::Result<()>;
pub async fn ensure_epic_in_project(project_id: Uuid, epic_id: Uuid) -> laravel::Result<()>;
pub fn epic_changes(before: Option<Uuid>, after: Option<Uuid>) -> Vec<Change>;
```

`EpicView` is built from `EpicRow`: `epic_id` is `epics.id`; `state` is `epic_state` of the row's four counts; `counted_issues` is `open_count + completed_count`; `completed_issues` is `completed_count`. `epic_changes` returns one `epics` Update for each distinct `Some` id.

`src/actions/issues.rs` changes:

```rust
// IssueChange gains
pub epic_id: Sometimes<Option<Uuid>>,
// IssueView gains (filled in IssueView::new)
epic_id: Option<Uuid>,
```

`NewIssue` does not change: the create dialog does not set an epic in this epic.

The aggregate (`project_epics`; `epic_view` is the same query with `e.id = {epic_id}` in place of `e.project_id = {project_id}`, and no `ORDER BY` or `LIMIT`):

```sql
SELECT e.id AS epic_id, e.project_id, e.title, e.description, e.lead_id, e.start_date, e.target_date, e.hue,
       e.created_at, e.updated_at,
       count(i.id) AS issue_count,
       count(i.id) FILTER (WHERE s.category IN ('backlog', 'unstarted', 'started')) AS open_count,
       count(i.id) FILTER (WHERE s.category = 'started') AS started_count,
       count(i.id) FILTER (WHERE s.category = 'completed') AS completed_count
FROM epics e
LEFT JOIN issues i ON i.epic_id = e.id AND i.deleted_at IS NULL
LEFT JOIN statuses s ON s.id = i.status_id
WHERE e.workspace_id = {workspace_id} AND e.project_id = {project_id}
GROUP BY e.id
ORDER BY e.target_date NULLS LAST, e.title, e.id
LIMIT {EPICS_PER_PROJECT}
```

Cost: one statement; it returns at most 200 epic rows and reads, through `issues_epic_id_index`, only the live issues that have one of those epics. Canceled and duplicate issues are in `issue_count` but in neither `open_count` nor `completed_count`, so they count for Done and not for progress.

## API

| Method and path | Who | Result |
|---|---|---|
| `GET /api/workspaces/{slug}/projects/{project_id}/epics` | any active member | `EpicView[]`, the aggregate order |
| `POST /api/workspaces/{slug}/projects/{project_id}/epics` | any active member | `201 EpicView`; `422` on bad input |
| `PATCH /api/workspaces/{slug}/projects/{project_id}/epics/{epic_id}` | any active member | `EpicView`; `404` if the epic is not in that project; `422` on bad input |
| `DELETE /api/workspaces/{slug}/projects/{project_id}/epics/{epic_id}` | any active member | `204`; `404` if the epic is not in that project |
| `PATCH /api/workspaces/{slug}/projects/{project_id}/issues/{issue_id}` with `{ "epic_id": "<uuid>" \| null }` | any active member (existing) | `IssueView` with `epic_id`; `422` if the epic is not in the issue's project |

Handlers live in `src/http/handlers/epics.rs` (`index`, `store`, `update`, `destroy`), routed beside the project routes in `src/routes/web.rs:147-186`. Each handler starts like `src/http/handlers/issues.rs:36-55`: `active_membership` or 404, then `find_project(workspace.id, project_id)` or 404. Every handler query filters by that `workspace_id` and `project_id`: `index` through `project_epics`, `update` and `destroy` by finding the epic by `(workspace_id, project_id, id)` first, so an epic of another project is 404. Only then does `epic_view(workspace_id, epic.id)` build the response, for the id that find returned. `hub::load` is the one caller of `epic_view` without a project, as it is for every model: it knows only the workspace and the id. Nothing is taken from the body.

Each write follows `update_issue` (`src/actions/issues.rs:523-619`): `db::transaction`, `lock_workspace`, find the row in the workspace and project or 404, validate, write, then `record_change` as the last statement.

- `create_epic`: `ensure_active_member` and `ensure_user_kind(Human)` on `lead_id` (with the field-neutral messages of "Decided"); dates in order, else 422 on `target_date` "The target date cannot be before the start date."; `create!`; change `epics` Insert.
- `update_epic`: the `Sometimes` merge of `update_issue` (lines 533-554); the same lead and date checks on the merged values, only for fields that changed; `update!`; change `epics` Update.
- `delete_epic`: `Issue::query().filter(Issue::epic_id.eq(epic.id)).pluck(Issue::id)`, then delete the epic (the foreign key clears `epic_id`); changes: `epics` Delete plus `issues` Update for each plucked id.
- `update_issue`: `epic_id` merges like `parent_id` (lines 573-578); a new non-null value runs `ensure_epic_in_project(issue.project_id, epic_id)` (422 on `epic_id`: "This epic does not belong to the project."); the field diff gains `("epic_id", old, new)`; when the status or the epic changed, the changes gain `epic_changes(old_epic_id, new_epic_id)`.
- `set_deleted_at`: when `is_change`, the changes gain `epic_changes(issue.epic_id, None)`.
- `issue_relations::update` (the duplicate mark, lines 114-127): when the status changed, the changes gain `epic_changes(issue.epic_id, None)`.
- `src/http/mcp.rs:432-442`: add `epic_id: Sometimes::Missing`. No MCP epic tool in this epic.
- `hub::load` gains `"epics" => epic_view(workspace_id, id)` serialized, or `None` if the epic is gone.

Input caps: title 1 to 255 chars, description at most 100 000 chars, dates parsed as `YYYY-MM-DD`, `hue` one of nine values, ids parsed as UUIDs. Every cap is also a table check.

## UI

### Library first

| Piece | Verdict | Where | Port from |
|---|---|---|---|
| `ProgressBar`: a 6 px track with one fill, `role="progressbar"`, `aria-valuenow`, `aria-valuemax`, `aria-valuetext`; no visible text | New | `packages/kit/src/components/app/progress-bar.tsx` + story per state | prototype `BreakdownBar` (`features/epics/parts.tsx:333-359`) with one fill instead of one per category |
| `PickerPopover`, `PickerList`, `usePickerOpen`, `PersonPicker` | Reuse | kit `pickers/` | (already ported) |
| `HuePicker`, `HueDot`, `Chip`, `ListRow`, `List`, `GroupBand`, `PropGroup`, `PropRow`, `DialogShell`, `ConfirmDialog`, `RowMenu`, `SplitView`, `EmptyState`, `ViewHeader`, `Breadcrumb`, `NotFoundState`, `Input`, `Skeleton`, `Popover` | Reuse | kit | (already ported) |
| `Calendar` | New (registry) | `packages/kit/src/components/ui/calendar.tsx` from `shadcn add calendar`, kept as generated; story per state, title `Primitives/Calendar` | shadcn `@shadcn/calendar` (prototype `components/ui/calendar.tsx`) |
| `DatePicker` | New | `packages/kit/src/components/app/pickers/DatePicker.tsx` + story per state, title `Components/Date picker`; exported from `pickers/index.ts` | prototype `components/app/pickers/DatePicker.tsx`, props as "Decided" |
| `PickerInput`, `pickerItem`, `PickerTrail` | Recompose | kit `pickers/PickerList.tsx`: export the first two; pull `PickerTrail` out of `PickerItem` | prototype `PickerList.tsx:108,138,290-301` |
| `EpicMark` | Not ported | (none) | `HueDot` covers it |

App pieces (`features/issues`, because the issue surfaces use them):

| Piece | Verdict | Where | Port from |
|---|---|---|---|
| `EPIC_STATES`, `EPIC_STATE_LABEL`, `EpicStateIcon` | New | `ui/src/features/issues/epic-icons.tsx` + story | `parts.tsx:28-56`: drop `paused`; `planned` draws `StatusIcon` category `unstarted`, `in_progress` `started`, `done` `completed`; labels "Planned", "In progress", "Done" |
| `EpicPicker` | New | `ui/src/features/issues/EpicPicker.tsx` + story | `components/app/pickers/EpicPicker.tsx`: "No epic" first, then epics grouped by derived state (In progress, Planned, Done), `HueDot` icons, placeholder "Add to epic…", empty "No epics found" |
| `useProjectEpics`, types | New | `ui/src/features/issues/epics-data.ts` | `issues-data.ts` collections |
| `createSaveQueue` | Recompose | `ui/src/lib/live/save-queue.ts` | `issues-data.ts:79-84` |
| `IssueList` | Extend | `empty?: ReactNode` slot; `onCreate` optional (no band "+" and no empty button without it); `epics` prop for group display | existing |
| `IssueBoard` | Extend | `epics` prop; `groupChange` epic arm | existing |
| `ProjectIssues` | Extend | `epicId?: string` filter; loads epics for grouping | existing |
| `IssueProperties`, `IssuePeekBody`, `IssuePeek`, `IssuePage` | Extend | Epic group in the aside, Epic chip in the peek; pass `epics` | prototype `IssuePropertiesContainer.tsx:215-226` |

The section and the page (`features/epics`, new feature with `index.ts`):

| Piece | Kind | Where | Port from |
|---|---|---|---|
| `EpicRow` | block | `ui/src/features/epics/EpicRow.tsx` | `parts.tsx:161-299`: `HueDot` + title link (row-cover link), state icon and word, lead, target date, `ProgressBar`; drop the issue count, the percentage, the inline pickers |
| `EpicList` | block | `EpicList.tsx` | `EpicList.tsx:303-367`: flat `List` of `EpicRow`, empty, loading, error; drop toolbar, tabs, filters, grouping, hotkeys, context menu |
| `NewEpicDialog` | block | `NewEpicDialog.tsx` | `NewEpicDialog.tsx:101-188`: `HuePicker` (inline, as `ProjectFields.tsx:63-70`), title input, `DocumentEditor`, lead chip with `PersonPicker`, start and target chips with `DatePicker` (`NewEpicDialog.tsx:171-184`); drop the state chip |
| `EpicMain` | block | `EpicMain.tsx` | `EpicDetail.tsx:352-391` (`EpicTitle`) and 268-270: `HueDot`, title textarea (saved on blur, Enter blurs), `DocumentEditor`, `ProgressBar` under the description; `children` for the issue list |
| `EpicProperties` | block | `EpicProperties.tsx` | `EpicDetail.tsx:476-543`: Properties group with a read-only State row, Lead (`PersonPicker` on a `PropRow`), Start date and Target date (`DatePicker` on a `PropRow`, `EpicDetail.tsx:493-525`, without the overdue color), Color (`PropRow` opening a `Popover` with `HuePicker`); drop release, progress legend, pages |
| `ProjectEpics` | container | `ProjectEpics.tsx` | `useProjectEpics` + people + `EpicList` + `NewEpicDialog` |
| `EpicPage` | container | `EpicPage.tsx` | `EpicDetail.page.stories.tsx` layout: header (`Breadcrumb`: project, Epics, title; `RowMenu` with "Delete epic"), `SplitView` with `EpicMain` (holding `ProjectIssues epicId`) and `EpicProperties`; `ConfirmDialog` for delete; `NotFoundState` for an unknown id |

Routes:

- `ui/src/routes/$workspace/projects.$key.$section.tsx`: the `epics` section renders `ProjectEpics` under a `ViewHeader` with the "New epic" button. The placeholder stays for `pages`.
- New `ui/src/routes/$workspace/projects.$key.epics.$epic_id.tsx`: path `/$workspace/projects/$key/epics/$epic_id`, renders `EpicPage`.

Before building each piece, the builder reads `docs/ui/components/porting.md` and follows the `port-component` skill: find, plan, write with container queries, story, then screenshots at 375 and 1280, light and dark.

Color: the state icon uses the status tokens through `StatusIcon` (`--status-unstarted`, `--status-started`, `--status-completed`), always beside its word or with its `aria-label`. The bar fill is `bg-status-completed` on a `bg-band` track. Epic colors use the existing hue tokens through `HueDot`.

No counters: no issue count column, no percentage, no number beside the bar, no count on group bands or tabs. Menu items are text only: "Delete epic".

Types (hand-written, like `issues-data.ts`):

```ts
// packages/kit/src/components/app/progress-bar.tsx
export type ProgressBarProps = { value: number; max: number; label: string; valueText: string; className?: string }

// packages/kit/src/components/ui/calendar.tsx: as generated by `shadcn add calendar` (upstream typing)

// packages/kit/src/components/app/pickers/DatePicker.tsx
export type DatePickerProps = PickerBaseProps & {
    value: string | undefined
    onChange: (date: string | undefined) => void
    clearLabel: string
}

// packages/kit/src/components/app/pickers/PickerList.tsx: new exports
export function PickerInput(props: PickerInputProps): ReactElement
export const pickerItem: string
export function PickerTrail(props: { selected?: boolean; shortcut?: string; meta?: ReactNode }): ReactElement

// ui/src/lib/live/save-queue.ts
export function createSaveQueue<T>(): {
    saveInOrder: (key: string | number, send: () => Promise<T>) => Promise<T>
    isLatestSave: (key: string, save: Promise<T>) => boolean
}

// ui/src/features/issues/epics-data.ts
export type EpicState = "planned" | "in_progress" | "done"
export type EpicData = {
    epic_id: string
    project_id: string
    title: string
    description: string
    lead_id: string | null
    start_date: string | null
    target_date: string | null
    hue: Hue
    state: EpicState
    counted_issues: number
    completed_issues: number
    created_at: string
    updated_at: string
}
export type EpicInput = Pick<EpicData, "title" | "hue"> &
    Partial<Pick<EpicData, "description" | "lead_id" | "start_date" | "target_date">>
export type EpicChange = Partial<
    Pick<EpicData, "title" | "description" | "lead_id" | "start_date" | "target_date" | "hue">
>
export function useProjectEpics(slug: string, project_id: string): {
    epics: EpicData[]
    isLoading: boolean
    error: Error | undefined
    retry: () => void
    createEpic: (input: EpicInput) => Promise<EpicData>
    updateEpic: (epic_id: string, change: EpicChange) => Promise<void>
    deleteEpic: (epic_id: string) => Promise<void>
}

// ui/src/features/issues/issues-data.ts: IssueData and IssueChange gain
epic_id: string | null

// ui/src/features/issues/view-search.ts
export const GROUP_BY = ["status", "assignee", "priority", "label", "epic", "none"] as const

// ui/src/features/issues/issue-groups.ts
export const NO_EPIC = "no-epic"
export type IssueGrouping = { /* existing fields */ epicIds?: readonly string[] }

// ui/src/features/issues/use-issue-properties.ts
export type PropertyPicker = /* existing */ | "epic"

// ui/src/features/issues/EpicPicker.tsx
export type EpicPickerProps = PickerBaseProps & {
    value: string | null
    epics: readonly EpicData[]
    onChange: (epic_id: string | null) => void
}

// ui/src/features/epics
export type EpicRowProps = { epic: EpicData; lead: PersonOption | undefined; link: ReactElement }
export type EpicListProps = {
    epics: readonly EpicData[]
    people: readonly PersonOption[]
    workspace: string
    projectKey: string
    isLoading?: boolean
    error?: string
    onRetry: () => void
}
export type NewEpicDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    projectName: string
    assignable: readonly PersonOption[]
    onCreate: (input: EpicInput) => Promise<EpicData>
    onOpenEpic: (epic_id: string) => void
}
export type EpicMainProps = { epic: EpicData; onChange: (change: EpicChange) => void; children?: ReactNode }
export type EpicPropertiesProps = {
    epic: EpicData
    assignable: readonly PersonOption[]
    people: readonly PersonOption[]
    onChange: (change: EpicChange) => void
}
export type ProjectEpicsProps = {
    workspace: string
    project: ProjectData
    isCreating: boolean
    onCreatingChange: (open: boolean) => void
}
export type EpicPageProps = { workspace: string; projectKey: string; epic_id: string }
```

`ProgressBar` values: `value` is `completed_issues`, `max` is `counted_issues`, `label` is "Progress". `valueText` is "`<completed>` of `<counted>` issues completed", or "No issues count toward progress" when `counted_issues` is 0. The fill width is `value / max`, 0 when `max` is 0. The numbers reach screen readers only.

The new-epic form uses `useApiForm` (string values: `title`, `description`, `lead_id`, `start_date`, `target_date`, `hue`, default `hue` "indigo" as `CreateProjectForm`). An empty string becomes `null` on submit. Each date chip opens a `DatePicker` with `value={start_date || undefined}` and `onChange={(date) => set(date ?? "")}`. `EpicProperties` passes `value={epic.start_date ?? undefined}` and sends `{ start_date: date ?? null }`; the target date works the same way. The clear labels are "Remove start date" and "Remove target date". Create closes the dialog; the user stays on the list; the new row appears in place through the collection; a toast "Created epic" carries an "Open" action.

Dates show as "Dec 5" with `Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" })`; the UTC zone keeps a `date` from moving to the day before.

### Mockup: Epics list, 1280 px

Glyphs: `●` `HueDot`, `◌` Planned, `◐` In progress, `✓` Done (status glyphs), `▰▱` the bar.

```text
┌ Sidebar ──────┬───────────────────────────────────────────────────────────────────────────────┐
│ Mobile app    │  Mobile app / Epics                                            [+ New epic]   │
│  Issues       │ ───────────────────────────────────────────────────────────────────────────── │
│ ▌Epics        │  ● Offline sync                 ◐ In progress   (JB) Jonas Berg   Dec 5   ▰▰▰▱▱▱ │
│  Pages        │  ● Single sign-on for every…    ◌ Planned       (AK) Ana Kim      Jan 20  ▱▱▱▱▱▱ │
│  Settings     │  ● Payments v2                  ◌ Planned                         —       ▱▱▱▱▱▱ │
│               │  ● Onboarding refresh           ✓ Done          (JB) Jonas Berg   Nov 30  ▰▰▰▰▰▰ │
└───────────────┴───────────────────────────────────────────────────────────────────────────────┘
```

### Mockup: Epics list, 375 px

Lead and target date hide below the `@md` container width; the state keeps its icon (with `aria-label`) and drops the word.

```text
┌──────────────────────────────┐
│ ☰  Mobile app / Epics    [+] │
│ ──────────────────────────── │
│ ● Offline sync      ◐ ▰▰▰▱▱▱ │
│ ● Single sign-on f… ◌ ▱▱▱▱▱▱ │
│ ● Payments v2       ◌ ▱▱▱▱▱▱ │
│ ● Onboarding refre… ✓ ▰▰▰▰▰▰ │
└──────────────────────────────┘
```

### Mockup: New epic dialog (1280 px; at 375 px it fills the width and the chips wrap)

```text
┌ Mobile app › New epic ──────────────────────────────────────┐
│  Color  ○ ○ ○ ○ ○ ○ ● ○ ○                                   │
│  [ Epic title                                             ] │
│  ┌──────────────────────────────────────────────────────┐   │
│  │ What outcome does this epic deliver?                 │   │
│  └──────────────────────────────────────────────────────┘   │
│  [(·) Lead]   [▣ Start date]   [▣ Target date]               │
│  The target date cannot be before the start date.           │
│                                         Cancel  [Create epic]│
└─────────────────────────────────────────────────────────────┘
```

`▣` is the chip's calendar icon. A date chip reads "Start Nov 3" or "Target Dec 5" once set. A click on a chip opens the `DatePicker` below it.

### Mockup: DatePicker open (the dialog chips and the epic aside rows open the same popover)

```text
┌──────────────────────────────────────┐
│ Try “next friday” or “in 3 days”…    │
├──────────────────────────────────────┤
│ Today                    Tue, Dec 8  │
│ Tomorrow                 Wed, Dec 9  │
│ End of this week        Fri, Dec 11  │
│ Next week               Mon, Dec 14  │
│ In two weeks            Tue, Dec 22  │
│ Remove start date                    │
├──────────────────────────────────────┤
│  ‹        December 2026           ›  │
│  Mo Tu We Th Fr Sa Su                │
│      1  2  3  4  5  6                │
│   7 [8] 9 10 11 12 13                │
│  ...                                 │
└──────────────────────────────────────┘
```

Typed text that chrono reads adds one row on top, for example "Friday, Dec 11   2026". Text it cannot read shows only "Can’t read “blorp” as a date" above the calendar. "Remove …" shows only when a date is set. No row has a leading icon.

### Mockup: Epic page, 1280 px

```text
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│  Mobile app › Epics › Offline sync                                                         ⋯  │
├──────────────────────────────────────────────────────────────────────┬────────────────────────┤
│  ● Offline sync                                                      │ Properties             │
│  Cache the last 7 days of issues so the app works on a plane.        │  ◐ In progress         │
│  ▰▰▰▰▰▰▰▰▰▰▱▱▱▱▱▱▱▱▱▱▱▱▱▱▱▱▱▱▱                                         │  (JB) Jonas Berg       │
│                                                                      │  Start   Nov 3         │
│  ◐ In Progress                                                       │  Target  Dec 5         │
│    MOB-12  Queue writes while offline              (AK)              │  ● Indigo              │
│    MOB-15  Conflict banner                         (JB)              │                        │
│  ◌ Todo                                                              │                        │
│    MOB-19  Sync settings page                                        │                        │
│  ✓ Done                                                              │                        │
│    MOB-9   Local database                          (JB)              │                        │
└──────────────────────────────────────────────────────────────────────┴────────────────────────┘
```

The `⋯` menu holds one text item, "Delete epic". The state row is not a button: nobody sets it.

### Mockup: Epic page, 375 px

`SplitView` stacks the aside first (`asideFirstWhenStacked`), collapsed to a summary line.

```text
┌──────────────────────────────┐
│ ☰ Epics › Offline sync    ⋯  │
│ ◐ (JB) Dec 5          [Show] │
│ ──────────────────────────── │
│ ● Offline sync               │
│ Cache the last 7 days of     │
│ issues so the app works on…  │
│ ▰▰▰▰▰▰▰▰▱▱▱▱▱▱▱▱▱▱▱           │
│ ◐ In Progress                │
│   MOB-12 Queue writes whil…  │
│   MOB-15 Conflict banner     │
│ ✓ Done                       │
│   MOB-9  Local database      │
└──────────────────────────────┘
```

### Mockup: issue aside and peek (1280 px; at 375 px the aside stacks as on the issue page today)

```text
 Parent                         Peek chips:
  ↰ None                        [◌ Todo] [— No priority] [Task] [(·) Unassigned] [labels +] [● Offline sync]
 Epic
  ● Offline sync                With no epic the chip reads [Epic].
 Labels
  [Sync] +
```

### Mockup: group by epic (list; the board uses the same bands as columns)

```text
  ● Offline sync
    MOB-12  Queue writes while offline
    MOB-15  Conflict banner
  ● Payments v2
    MOB-30  Card form
  No epic
    MOB-2   Fix login typo
```

### States (each has a story)

- Epics list: loading (skeleton rows), empty ("No epics yet", no button: the header has "New epic"), error with Retry, one row per state, an epic with no issues (Planned, empty bar), all issues done (Done, full bar), all issues canceled (Done, empty bar), no lead and no target date, a long title (truncates, full title in `title`), 200 rows.
- New epic dialog: open and empty (Create disabled), filled, server error on a field, target before start.
- Epic page: loaded, no issues ("No issues in this epic", "Set the epic on an issue to add it here."), all done, long title and long description, unknown epic (`NotFoundState`), delete confirm dialog open.
- Epic properties: with and without lead and dates, a lead who is no longer a member (no lead shows), color popover open.
- `EpicPicker`: open with epics in three states, with no epics ("No epics found"), current epic selected.
- Issue properties and peek: with an epic, with none, a failed epic save (the value reverts, the error shows).
- Group by epic: list and board, with an epic group, a "No epic" group, an epic whose issues are all filtered out by "hide completed", and an issue whose epic is not in the collection (in "No epic").
- `ProgressBar`: 0 of 0, 0 of 5, 3 of 8, 8 of 8.
- `Calendar`: no selection, a selected day, today marked, dark theme.
- `DatePicker`: open with no date (no clear row), open with a date (selected row checked, clear row), typed text that parses ("next friday"), typed text that does not parse, pick a quick row, clear the date, pick a day in the calendar.
- `EpicStateIcon`: each state.

Stories live under the roots in `AGENTS.md`: `Components/Progress bar` (kit, autodocs), `Primitives/Calendar` (kit, autodocs), `Components/Date picker` (kit, autodocs), `Blocks/Issues/Epic picker`, `Blocks/Issues/Epic icons`, `Blocks/Epics/Epic row`, `Blocks/Epics/Epics list`, `Blocks/Epics/New epic dialog`, `Blocks/Epics/Epic main`, `Blocks/Epics/Epic properties`, `Pages/Epics/Epics` (`ProjectEpics.page.stories.tsx`) and `Pages/Epics/Epic` (`Epic.page.stories.tsx`), both mounted with `ui/src/test/screen-story.tsx` and mocked with MSW. `ui/src/docs/BlocksOverview.mdx` and `PagesOverview.mdx` gain the Epics area.

Perf stories (tags `["perf", "!dev"]`, `p95ToFrameReady`, `INTERACTION_BUDGET_MS`, as `SignInScreen.stories.tsx:57-70`): open the `EpicPicker` from the issue aside; open the `DatePicker`; open the New epic dialog; type in the dialog title (only the title field re-renders); open the lead picker on the epic page.

## Flows

1. **Create an epic.**
   1. A member opens a project, then Epics. `ProjectEpics` reads `GET …/epics` into the `epics` collection.
   2. The member clicks "New epic". `NewEpicDialog` opens with the title focused and color indigo.
   3. The member types a title and a description, picks a lead and dates, and clicks "Create epic".
   4. `createEpic` sends `POST …/epics`. `create_epic` takes `lock_workspace`, checks the lead and the dates, inserts the row and records `epics` Insert.
   5. The dialog closes. The member stays on the list; the row appears in its target-date place; a toast "Created epic" offers "Open". Other tabs get the row through the hub.
2. **Open an epic.** A click on the row title goes to `/$workspace/projects/$key/epics/$epic_id`. `EpicPage` finds the epic in the project collection (loading the collection if needed) and the project issues through `useProjectIssues`. `EpicMain` shows the title, the description in `DocumentEditor`, the bar and `ProjectIssues epicId` grouped by status. A click on an issue row opens the peek, as on the Issues section.
3. **Edit an epic.** Title: blur or Enter saves. Description: the editor commits after 1 s idle or on blur. Lead, dates and color: each change saves at once. `updateEpic` sends `PATCH …/epics/{epic_id}` in order per epic (`createSaveQueue`). `update_epic` validates and records `epics` Update. A 422 shows its message in a toast and the field shows the saved value again.
4. **Put an issue in an epic.** On the issue page the member opens the Epic group (`PropRow` in `EpicPicker`) and picks an epic. `updateIssue` sends `PATCH …/issues/{issue_id}` with `epic_id`. `update_issue` checks the epic is in the issue's project, writes, records `issue.changed` with field `epic_id`, and adds `epic_changes(old, new)`. Open tabs update the issue row, the epic page lists the issue, and the hub sends the old and new epics with their new state and counts. "No epic" sends `epic_id: null`. The peek's Epic chip does the same.
5. **Work moves the state.** A member moves an issue of epic E from Todo to In Progress. `update_issue` sees the status change and adds `epic_changes(E, E)`. The Epics list and the epic page show In progress without a reload. The last open issue moving to Done turns E to Done and fills the bar. Marking an issue a duplicate, deleting it or restoring it updates E the same way.
6. **Group by epic.** In Issues, Display options, Grouping, the member picks "Epic". `groupIssues` buckets by `epic_id` (or `NO_EPIC`), ordered as the epics list, "No epic" last; each band shows the `HueDot` and the title. On the board, a drag to another epic column sends `{ epic_id }` (`null` for "No epic").
7. **Delete an epic.** On the epic page `⋯`, "Delete epic" opens `ConfirmDialog` ("Delete this epic?", "Its issues stay in the project, without an epic.", danger "Delete epic"). `deleteEpic` sends `DELETE`. `delete_epic` plucks the epic's issue ids, deletes the row (the key clears `epic_id`) and records `epics` Delete plus `issues` Update for each id. The page goes to the Epics list. Other tabs drop the epic and see its issues with no epic; a tab on the deleted epic's page shows `NotFoundState`.

## Security

- **Workspace scoping:** every handler resolves the workspace from the slug and the caller's active membership, then the project inside that workspace. Every handler query filters by `workspace_id` and `project_id`; `update` and `destroy` find the epic in the path's project before anything else. `epic_view` filters by `workspace_id` and is called by the handlers only with an id that find returned, and by `hub::load`. A member of B asking for A's epic, or for an epic id under another project's path, gets 404.
- **Cross-project links:** `ensure_epic_in_project` returns 422, and the composite foreign key refuses an `epic_id` of another project even if a code path skips the check.
- **Policy:** active member for every endpoint, as projects and issues. A removed member gets 404. A read-only token gets 403 on `POST`, `PATCH` and `DELETE` through the existing `/api` rule (dn-vn7).
- **Hostile text:** title and description are capped by input validation and table checks, stored as data, rendered as text (title) or through the editor's markdown parser (description), which already handles issue descriptions from the same users. Dates are parsed, never interpolated. Every value in the aggregate is a bound parameter.
- **Lead:** must be an active member of kind `human`; an agent or a stranger is 422.
- **Bounded reads:** the list returns at most 200 epics per project (`EPICS_PER_PROJECT`); the aggregate reads only those epics' live issues.

## Acceptance criteria

```text
AC-1  As a member, I want to create an epic in a project, so that I can group work toward one goal.
      GIVEN project MOB with no epics WHEN I click "New epic", type "Offline sync", pick lead Jonas, start
      Nov 3, target Dec 5, color teal, and click "Create epic" THEN the dialog closes, I stay on the Epics
      list, the row "Offline sync" shows Planned with an empty bar, Jonas and "Dec 5", a toast "Created epic"
      offers Open, and a second tab shows the row without reload.
      Verify by: Rust test of POST (201, row stored, `epics` Insert change); story with play; live check.
AC-2  Error: bad epic input stores nothing.
      GIVEN the dialog WHEN the title is empty THEN Create is disabled. GIVEN the API WHEN the title has
      256 chars, the description 100 001 chars, the target date is before the start date, the lead is an
      agent, a removed member or a user of another workspace, or the hue is "black" THEN 422 with the field
      named (`hue` for the hue), and no row and no change is recorded.
      Verify by: Rust test per case; story "server error on a field".
AC-3  As a member, I want the Epics list to show where each epic stands, so that I can scan a project.
      GIVEN epics with and without target dates THEN rows are ordered by target date, then title, with
      undated epics last; each row shows its color dot, title, state icon and word, lead, target date and
      a bar; no row, heading or band shows a count or a percentage. GIVEN 201 epics THEN the list
      returns the first 200 in that order.
      Verify by: Rust test of the order and the limit; stories; screenshots at 375 and 1280, light and dark.
AC-4  As a member, I want the state to follow the issues, so that nobody has to keep it current.
      GIVEN an epic with no issues THEN Planned. GIVEN issues only in Backlog or Todo THEN Planned. GIVEN
      one issue In Progress and one Todo THEN In progress. GIVEN one Done and one Todo THEN In progress.
      GIVEN all Done THEN Done. GIVEN one Done and one Canceled THEN Done. GIVEN only Canceled and
      Duplicate THEN Done with counted 0. GIVEN one Todo and one Canceled THEN Planned. GIVEN a Done issue
      that is soft-deleted and a Todo THEN Planned.
      Verify by: Rust table test of `epic_state`; Rust test that builds each case and reads `project_epics`.
AC-5  As a member, I want a progress bar, so that I see how far an epic is.
      GIVEN 3 Done, 1 In Progress, 4 Todo and 2 Canceled THEN `counted_issues` 8, `completed_issues` 3,
      the bar fills 3/8, and `aria-valuetext` reads "3 of 8 issues completed"; no number is visible.
      GIVEN counted 0 THEN the bar is empty and reads "No issues count toward progress".
      Verify by: Rust test of the counts; ProgressBar stories with axe; play function reads the aria text.
AC-6  As a member, I want an epic page that lists its issues, so that I can work through them.
      GIVEN epic E with 4 issues and the project with 10 WHEN I open E THEN the page shows E's title,
      description, bar and only its 4 live issues grouped by status; a row click opens the peek.
      GIVEN E with no issues THEN "No issues in this epic" and "Set the epic on an issue to add it here."
      GIVEN an unknown or deleted epic id THEN `NotFoundState` with a link home.
      Verify by: page story with MSW; live check.
AC-7  As a member, I want to edit an epic on its page, so that it stays accurate.
      GIVEN epic E WHEN I change the title, the description (editor), the lead, the dates and the color
      THEN each saves, the Epics list and a second tab show the change without reload, and two quick
      description edits land in typing order.
      Verify by: Rust test of PATCH per field and the `Sometimes` merge; story; live check in two tabs.
AC-8  Error: an invalid epic edit keeps the saved value.
      GIVEN start Dec 1 WHEN I set target Nov 20 THEN a toast shows "The target date cannot be before the
      start date." and the target field shows the saved value. GIVEN a title cleared to empty THEN the
      saved title comes back and nothing is sent.
      Verify by: Rust test (422); story with play.
AC-9  As a member, I want to put an issue in an epic from the issue page, so that the epic tracks it.
      GIVEN issue MOB-12 with no epic WHEN I pick "Offline sync" in the Epic group THEN the row shows the
      epic, the activity reads "changed the epic", the epic page lists MOB-12, and the epic's state and bar
      update in another tab. WHEN I pick "No epic" THEN `epic_id` is null and the epic drops it.
      Verify by: Rust test of PATCH with `epic_id` (activity row, `issues` and `epics` changes); story;
      live check.
AC-10 As a member, I want to set the epic from the peek, so that I do not leave the list.
      GIVEN the peek of MOB-12 WHEN I pick an epic on the Epic chip THEN the chip shows its dot and title
      and the list updates.
      Verify by: IssuePeek story with play.
AC-11 Error: a wrong epic id on an issue.
      GIVEN an epic of project PAY WHEN MOB-12 is patched with it THEN 422 on `epic_id` ("This epic does
      not belong to the project."). GIVEN a random UUID THEN 422. GIVEN a soft-deleted issue THEN 404.
      Verify by: Rust test.
AC-12 As a member, I want to group the issue list by epic, so that I see work per goal.
      GIVEN Grouping "Epic" THEN bands follow the epics list order with a color dot and the title, "No
      epic" is last, and no band shows a count. GIVEN the board grouped by epic WHEN I drag MOB-30 to
      "Offline sync" THEN its `epic_id` is set; to "No epic" THEN null; the assignee does not change.
      Verify by: `issue-groups.test.ts` cases; IssueList and IssueBoard stories with play.
AC-13 As a member, I want epic state to change live, so that the list is true without reload.
      GIVEN two tabs on the Epics list WHEN an issue of E moves Todo to In Progress THEN E reads In
      progress in the other tab. WHEN its last open issue moves to Done THEN Done and a full bar. WHEN an
      issue of E is marked a duplicate, deleted or restored THEN E's counts change. WHEN an issue with no
      epic changes status THEN no `epics` change is sent.
      Verify by: Rust live-socket test (mirrors tests/live.rs) for status, duplicate, delete and restore;
      live check.
AC-14 As a member, I want to delete an epic without losing its issues.
      GIVEN epic E with 3 issues WHEN I choose "Delete epic" and confirm THEN I am on the Epics list, E is
      gone in every tab, its 3 issues remain with no epic, and a tab on E's page shows `NotFoundState`.
      GIVEN I cancel THEN nothing changes.
      Verify by: Rust test (204, `epic_id` null, `epics` Delete and 3 `issues` Update changes); story;
      live check.
AC-15 Isolation: GIVEN workspaces A and B WHEN a member of B lists, edits or deletes an epic of A
      THEN 404 and nothing changes; GIVEN an epic id of project PAY under project MOB's path THEN 404; no
      `epics` delta of A reaches a socket of B. A removed member of A gets 404; a read-only token gets 403
      on a write.
      Verify by: Rust test.
AC-16 The Epics list, the dialog, the epic page, the picker and the issue surfaces show every state in
      "States" at 375 and 1280, light and dark, with no axe violations; the state is never color alone;
      long titles truncate with the full title on hover; no counters; the only menu item is text.
      Verify by: stories, `just verify`, screenshots.
AC-17 Opening the EpicPicker, opening the DatePicker, opening the New epic dialog, opening the lead picker
      on the epic page and a keystroke in the dialog title each reach the next frame within 8.3 ms p95; the
      keystroke re-renders only the title field.
      Verify by: Perf stories.
AC-18 Schema: the database refuses a target date before the start date, an empty title, a title over 255
      chars, a hue outside the nine, and an `epic_id` of another project; deleting an epic sets its issues'
      `epic_id` to null and keeps `project_id`; deleting a project deletes its epics.
      Verify by: tests/schema.rs.
AC-19 As a member, I want to set an epic date in words or on a calendar, so that I set dates fast.
      GIVEN the start date picker of an epic with no start date WHEN I type "next friday" THEN the first
      row shows that Friday, and Enter sets the start date to it as `YYYY-MM-DD`. WHEN I pick "Tomorrow" or
      a day in the calendar THEN that day is set and the popover closes. GIVEN a start date WHEN I open the
      picker THEN its row is checked and "Remove start date" shows; picking it sets the start date to null.
      Error: GIVEN the text "blorp" THEN "Can’t read “blorp” as a date" shows, no row is offered and nothing
      is set. No picker row has a leading icon; each day button name starts with its day number.
      Verify by: DatePicker and Calendar stories with play and axe; EpicProperties and New epic dialog
      stories with play.
```

## Phases and tasks

Estimated size: about 1 050 lines of Rust and TypeScript app code, 700 of tests and 1 050 of stories, plus the generated `calendar.tsx` and the lockfile. That is over the ~400-line mark of `AGENTS.md`, because the epic adds a table, an API, two pages and changes to four issue surfaces. Each task below stays at about 400 changed lines or fewer.

1. **Glossary and schema** (the user approved the schema 2026-12-08)
   - 1.1 Glossary edits above. Migration `0001_01_01_000024_create_epics_table.rs` (the table, `issues.epic_id`, the raw composite key with `ON DELETE SET NULL (epic_id)`, the partial index). `Epic` model, `Issue.epic_id`. Schema tests (AC-18). `FEATURES.md:24` to 🚧. Depends on: none (the epic starts after dn-dmp).
2. **API**
   - 2.1 Epic actions: `src/actions/epics.rs` (`EPICS_PER_PROJECT`, `EpicState`, `IssueCounts`, `epic_state`, `EpicRow`, `EpicView`, `NewEpic`, `EpicChange`, `project_epics`, `epic_view`, `create_epic`, `update_epic`, `delete_epic`, `ensure_epic_in_project`, `epic_changes`). `ensure_user_kind` messages to "Choose a person." and "Choose an agent.", because `create_epic` is its first caller for the lead. Confirm that `db::FromRow` decodes `Hue`. Tests that call the actions: the `epic_state` table, the counts, the order and the limit, the lead and date checks (AC-2 action cases, AC-3 order and limit, AC-4, AC-5 counts). Depends on: 1.1.
   - 2.2 Epic handlers, routes and live sync: `src/http/handlers/epics.rs` (`index`, `store`, `update`, `destroy`), the routes beside `src/routes/web.rs:147-186`, the `hub::load` arm. Confirm the `Date` serde and the `hue` field name in a 422. Request tests in `tests/epics.rs` (AC-1, AC-2, AC-7, AC-8, AC-14, AC-15). Depends on: 2.1.
   - 2.3 `epic_id` on issues: `IssueChange`, `IssueView`, `update_issue`, `set_deleted_at`, the duplicate path, `mcp.rs` literal. Tests (AC-9 API, AC-11, AC-13 live socket). Depends on: 2.2.
3. **Kit and blocks**
   - 3.1 `ProgressBar` in the kit with stories (AC-5 UI, AC-16). Depends on: none (the epic starts after dn-dmp).
   - 3.2 `Calendar` and `DatePicker` in the kit. Add `chrono-node` 2.10.3, `date-fns` 4.4.0 and `react-day-picker` 10.0.2 to `packages/kit/package.json` (approved 2026-12-08). Run `shadcn add calendar` in `packages/kit`, keep the file as generated, and diff it against the prototype `calendar.tsx`. Export `PickerInput` and `pickerItem` and recompose `PickerTrail` in `pickers/PickerList.tsx`. Port `DatePicker.tsx` with the props in "Decided", export it from `pickers/index.ts`. Stories for each `Calendar` and `DatePicker` state in "States", the `DatePicker` Perf story (AC-16, AC-17, AC-19). Depends on: none (the epic starts after dn-dmp).
   - 3.3 `createSaveQueue` in `lib/live`, `epics-data.ts`, `epic-icons.tsx`, `EpicPicker` with stories and the picker Perf story (AC-16, AC-17). Depends on: 2.2 (the TS types and the mocks follow the shipped `EpicView` and routes).
   - 3.4 `EpicRow` and `EpicList` with stories (AC-3, AC-16). Depends on: 3.1, 3.3.
   - 3.5 `NewEpicDialog` with stories and its Perf stories (AC-2 UI, AC-16, AC-17, AC-19). Depends on: 3.2, 3.3.
   - 3.6 `EpicMain` and `EpicProperties` with stories and the lead picker Perf story (AC-8 UI, AC-16, AC-17, AC-19). Depends on: 3.1, 3.2, 3.3.
   - The block stories of 3.4 to 3.6 are the mockups the user approves before wiring.
4. **Pages**
   - 4.1 The Epics section: `ProjectEpics`, the section route, page story (AC-1, AC-3, AC-16). Depends on: 3.4, 3.5.
   - 4.2 The epic page: `EpicPage`, the new route, `ProjectIssues epicId`, `IssueList` `empty` and optional `onCreate`, page story (AC-6, AC-7, AC-14, AC-16). Depends on: 2.3, 3.6.
   - 4.3 Epic property on the issue: Epic group in `IssueProperties`, Epic chip in `IssuePeekBody`, `epics` through `IssuePage`, `IssuePeek` and `ProjectIssues`, `FIELD_NAMES.epic_id` (AC-9 UI, AC-10, AC-16). Depends on: 2.3, 3.3, 4.2 (both change `ProjectIssues`).
   - 4.4 Group by epic: `view-search`, `issue-groups`, `group-display`, `DisplayOptions`, `IssueList`, `IssueBoard` (the `groupChange` epic arm), `issue-groups.test.ts` (AC-12, AC-16). Depends on: 4.3 (4.2, 4.3 and 4.4 all change `IssueList` or `ProjectIssues`, so they run in sequence).
5. **Live test**
   - 5.1 `just deploy-dev`; on https://dev.denrei.dev run flows 1 to 7 in two tabs, at 375 and 1280, light and dark (AC-1, AC-6, AC-7, AC-9, AC-13, AC-14, AC-19). Depends on: 4.1, 4.4.
   - 5.2 `FEATURES.md`: line 24 to ✅, line 22 to "(Pages is a placeholder)"; overview MDX pages. Depends on: 5.1.

The whole epic (dn-0rv) starts after the runner epic (dn-dmp). The tasks with no other dependency (1.1, 3.1, 3.2) depend on dn-dmp in beads, so they do not show as ready early.

## Not building now

Each line is one follow-up bead for the lead:

- Linked pages on the epic page and in its aside (needs Pages).
- Planned release of an epic and its release controls (needs Releases, dn-xne).
- Critical path and earliest release on the epic page (`issues-and-epics.md` §4.4, `releases.md` §4.8).
- Agent breakdown: "split this epic into issues" through an agent session or the Assistant card.
- Epic activity feed and comments on epics.
- MCP tools `epic_get`, `epic_list`, `epic_create`, `epic_update` (`docs/spec/mcp-server.md:14-15`).
- Breakdown by status category (stacked bar and legend, prototype `BreakdownBar` and `BreakdownLegend`).
- Epics list toolbar: tabs by state, lead filter, grouping and ordering options, J/K hotkeys, row context menu, inline pickers on rows.
- Overdue mark on the target date.
- Epic picker in the create-issue dialog and "New issue" from the epic page with the epic preset.
- Sub-issues inherit the parent's epic (`docs/spec/domain-model.md:54`).
- Uploads, mentions and issue references in epic descriptions (needs a file owner for epics).
- The epic name in the activity line ("added to Offline sync") instead of "changed the epic".
- Board layout on the epic page.
- Share the title-and-description block of `IssueMain` and `EpicMain` (the "second copy" rule; `IssueMain.tsx` is not otherwise touched here).
- Roadmap timeline of epics and releases (`docs/spec/roadmap.md`).
- Epic search in ⌘K.
- A server `epic_id` filter for the epic page's issue list, so an epic in a project with more than `ISSUES_PER_PROJECT` issues lists all its issues.

## Contradictions found while planning

- `GLOSSARY.md:39-40` says only canceled issues do not count. `issues-and-epics.md` §4.4 and the user leave out duplicate issues too. Task 1.1 fixes the glossary.
- `docs/spec/roadmap.md:10` defines progress as "done / total issues of the epic (canceled issues left out)", which keeps duplicates in. This plan follows §4.4; the roadmap line needs the same fix when the roadmap is planned. This plan does not edit it.
- `issues-and-epics.md` §4.4 asks for a "breakdown by status category" and an epic page with "list/board, linked pages, planned releases, activity". The user limited the core to the list, the bar and the issues (2026-12-08); the rest is in "Not building now".
- `docs/ui/components/pages.md:68-74` lists "Epic header stats" (`stat`) and a `data-table` with progress. Header stats are counters, which `AGENTS.md` forbids; the list is `List` rows, as the Issues section.
- The prototype route is `/$workspace/p/$key/epics/$epic`. Denrei routes projects under `/$workspace/projects/$key/…` (`projects.$key.$section.tsx`), so the epic route is `/$workspace/projects/$key/epics/$epic_id`.

## Open questions

- ~~Store the state or compute it?~~ Compute on read: one aggregate per page, one per changed epic (Decided).
- ~~Where does a soft-deleted issue go?~~ Out of the counts and the list; it keeps `epic_id` for a restore.
- ~~What does a fully canceled epic read?~~ Done with an empty bar, as §4.4 says.
- ~~Soft delete for epics?~~ No: hard delete; the issues stay, the key clears `epic_id`.
- ~~Who may delete an epic?~~ Any active member, as for issues, behind a confirm dialog. Confirmed by the user 2026-12-08.
- ~~`color` or `hue`?~~ `hue`, the repo's column and type; "Color" in the UI.
- ~~Which date control?~~ The prototype `DatePicker` and the shadcn `Calendar`, ported into the kit in task 3.2; the user approved their packages 2026-12-08. dn-2ou reuses them.
- ~~Can the lead be an agent?~~ No: a person, as the user said.
- ~~Uploads in the epic description?~~ Not in this epic: `files` has no epic owner.
- ~~Which feature owns epic data, given issues and epics import each other?~~ `features/issues`, like labels; `features/epics` imports it one way.
- ~~How does the epic page list issues?~~ `ProjectIssues` with an `epicId` filter over the project issues collection.
- ~~Does group by epic work on the board?~~ Yes: `GROUP_BY` is shared, and a drag sets `epic_id`.
- ~~Open for the user: the `epics` schema and `issues.epic_id`.~~ Approved as written by the user 2026-12-08.

## Self-consistency check (2026-12-08, run again after the review fixes)

- Table columns match `Epic`: `id`, `workspace_id`, `project_id`, `title`, `description`, `lead_id`, `start_date`, `target_date`, `hue`, `created_at`, `updated_at`. `Issue` gains `epic_id`, as the `issues` alter does.
- `EpicView` fields match `EpicData` one to one: `epic_id`, `project_id`, `title`, `description`, `lead_id`, `start_date`, `target_date`, `hue`, `state`, `counted_issues`, `completed_issues`, `created_at`, `updated_at`. `EpicRow` holds the same base fields plus `issue_count`, `open_count`, `started_count`, `completed_count`, which are the four `IssueCounts` fields (`total`, `open`, `started`, `completed`) and the four SQL aliases.
- `EpicState` has three variants; serde `snake_case` gives `planned`, `in_progress`, `done`, the TS `EpicState`, the glossary values and the `EPIC_STATE_LABEL` words "Planned", "In progress", "Done". `epic_state` checks Done first, as "Decided" and AC-4 say.
- `NewEpic` and `EpicChange` carry the six editable fields; `EpicInput` and `EpicChange` (TS) carry the same six. The form's six string values map to them.
- Functions named in prose all appear in the code block: `project_epics`, `epic_view`, `create_epic`, `update_epic`, `delete_epic`, `ensure_epic_in_project`, `epic_changes`, `epic_state`. Constant: `EPICS_PER_PROJECT` (prose: "200"), used as the `LIMIT` of the aggregate, in "Decided", "Security" and AC-3. No create cap and no count under `lock_workspace` remain. `epic_view` has two kinds of caller, named in "API" and "Security": the handlers after a project-scoped find, and `hub::load`.
- `IssueChange.epic_id` and `IssueView.epic_id` (Rust) match `IssueData.epic_id` and `IssueChange.epic_id` (TS). `PropertyPicker` gains `"epic"`, used by the aside group and the peek chip. `GROUP_BY` gains `"epic"`, `NO_EPIC` is the "No epic" bucket, `IssueGrouping.epicIds` gives the band order.
- Dates: `DatePickerProps` in the types block has `value`, `onChange` and `clearLabel`, as "Decided" says; `placeholder` is a prop nowhere; its text is inline in `DatePicker` and shows in the `DatePicker` mockup. `start_date` and `target_date` are `string | null` in `EpicData` and `string | undefined` in `DatePickerProps`; the UI notes state the mapping for `NewEpicDialog` and `EpicProperties`, the only two callers. The clear labels in the UI notes ("Remove start date", "Remove target date") are the ones AC-19 and the `DatePicker` mockup use. "Can’t read “…” as a date" is the prototype text (`DatePicker.tsx:132`).
- `PickerInput`, `pickerItem` and `PickerTrail` appear in "Decided", the Library table and the types block; `PickerTrail`'s `selected`, `shortcut` and `meta` each have a caller (`PickerItem` uses the first two, `DatePicker` the first and the third). `Calendar` keeps its generated typing; `DatePicker` passes `labels` with `labelDayButton`, named in "Decided" and AC-19.
- No native date input is left: the "Decided" entry, the New epic dialog mockup, the `NewEpicDialog` and `EpicProperties` rows and the open question all name the `DatePicker`. "Not building now" no longer lists a `DatePicker` port.
- TS props: every prop in `EpicRowProps`, `EpicListProps`, `NewEpicDialogProps`, `EpicMainProps`, `EpicPropertiesProps`, `ProjectEpicsProps`, `EpicPageProps`, `EpicPickerProps`, `ProgressBarProps`, `DatePickerProps` has a caller in "Flows" or the UI tables. `useProjectEpics` returns `createEpic`, `updateEpic`, `deleteEpic`, used in flows 1, 3 and 7. `createSaveQueue` is used by `issues-data.ts` and `epics-data.ts`.
- Error texts used in ACs: "The target date cannot be before the start date.", "This epic does not belong to the project." appear in "API"; "Choose a person." appears in "Decided". Empty and not-found texts in ACs appear in "States" or "Flows".
- API: the table, the handler list (`index`, `store`, `update`, `destroy`), the flows, AC-15 and the tasks name no `GET` of one epic. The 404 for an epic outside the path's project is in the table, "API" and AC-15.
- Review states: the epic not in the collection (Decided group-by entry, "States", group-by story), the lead who left (Decided, "States"), the failed `epic_id` save (Decided with `issues-data.ts:92-102,198`, `IssuePage.tsx:128-135`, `IssuePeek.tsx:33-38`, `ProjectIssues.tsx:24-32`; "States"), the bad hue (AC-2 names `hue`; "Dependencies measured"; task 2.2).
- Picker marks: the `EpicPicker` row (`HueDot`, as `LabelPicker.tsx:39`) and the `DatePicker` rows (no icons) follow the one "Decided" entry.
- Each AC maps to a task, and each task lists the same ACs: AC-1 to 2.2, 4.1, 5.1; AC-2 to 2.1, 2.2, 3.5; AC-3 to 2.1, 3.4, 4.1; AC-4 to 2.1; AC-5 to 2.1, 3.1; AC-6 to 4.2, 5.1; AC-7 to 2.2, 4.2, 5.1; AC-8 to 2.2, 3.6; AC-9 to 2.3, 4.3, 5.1; AC-10 to 4.3; AC-11 to 2.3; AC-12 to 4.4; AC-13 to 2.3, 5.1; AC-14 to 2.2, 4.2, 5.1; AC-15 to 2.2; AC-16 to 3.1 to 3.6 and 4.1 to 4.4; AC-17 to 3.2, 3.3, 3.5, 3.6; AC-18 to 1.1; AC-19 to 3.2, 3.5, 3.6, 5.1. Task 5.2 has no AC: it is the `FEATURES.md` and overview edit.
- Task dependencies in "Phases and tasks" match what each task reads: 2.x needs the table; 3.3 copies the shipped `EpicView` and routes; 3.4 to 3.6 compose 3.1 to 3.3; 4.2 needs `issues.epic_id` from 2.3; 4.2, 4.3 and 4.4 run in sequence because they share `IssueList` and `ProjectIssues`.

## Review record

- 2026-12-08: draft by an opus worker from the user's decisions (bd memory `epics-direction`).
- 2026-12-08: the user approved the schema as written (`bd memories epics-schema-approved`) and confirmed that any active member may delete an epic behind a confirm dialog.
- 2026-12-08: the user decided to port the prototype `DatePicker` and the shadcn `Calendar` into the kit now, not the native date input, and approved `chrono-node`, `date-fns` and `react-day-picker` (`bd memories epics-datepicker-deps-approved`). Changed: "Dependencies measured", "Current state", "Decided", the Library table, the dialog and `DatePicker` mockups, "States", AC-17, the new AC-19, tasks 3.2 to 3.4 (old 3.2 and 3.3 renumbered), "Not building now", the open questions and the self-consistency check.
- 2026-12-08: adversarial review by a sonnet reviewer, verdict "fix first"; the lead decided the scope points. Changed: `update` and `destroy` find the epic in the path's project before `epic_view`, and the scoping rule in "API" and "Security" says so; `GET` of one epic is cut (no UI caller), and the list and delta keep the description; the 200-epic create cap became a `LIMIT` (`EPICS_PER_PROJECT`) on the list, with AC-2 and AC-3 updated; delete, the board drag arm and `createSaveQueue` stay; 2.1 split into actions (2.1) and handlers (2.2), 3.4 into 3.4 to 3.6, 4.3 into 4.3 and 4.4, with 4.2 to 4.4 in sequence; the `ensure_user_kind` messages moved to 2.1; the `ISSUES_PER_PROJECT` limit of the epic page stated, with a follow-up for a server filter; states added for an epic outside the collection, a lead who left, a failed `epic_id` save and a bad hue; the picker-mark rule decided from `LabelPicker.tsx:39`; AC-11 lost its schema clause (AC-18 has it); `IssueView::new` cited at line 79.
- 2026-12-08: task 1.1 shipped the migration as `0001_01_01_000024_create_epics_table.rs` (commit d214408), because `000023` is `create_runners_table`. Changed: task 1.1.
