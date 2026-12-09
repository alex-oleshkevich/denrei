# Page nesting: subpages replace the index page

Beads: epic dn-hhnz; N.1 dn-hhnz.1, N.2 dn-hhnz.2, N.3a dn-hhnz.3, N.3b dn-hhnz.8, N.3c dn-hhnz.9, N.4 dn-hhnz.4, N.5
dn-hhnz.5, N.6 dn-hhnz.6, N.7 dn-hhnz.7.

Status: **approved. The user approved the schema, migration and glossary in sections 5 and 6 on 2026-12-09.** User decisions of 2026-12-09:

> "ok, get back page nesting as in the prototype, so this replaces our index page"

They come with these points from the shell-header answers: bring back parent pages, port the prototype's nesting in
full (ancestor crumbs, `PageCrumbMenu`, Subpages rows, "Add subpage"), and choose a parent in Move to.

Prototype root: `../tasktracker/ui/src` (written `proto:`). Denrei paths are from the repo root. Line numbers are
from the working tree of 2026-12-09. `docs/plans/shell-header.md` holds the header pieces (ancestor crumbs and
`PageCrumbMenu`). Its S.5 depends on this plan.

## 1. Scope

In scope:

- A parent page and an order among siblings, in the database and the API. The MCP tools accept a parent too.
- Removal of the index page: the column, the endpoint, the screen, the routes and the placeholder.
- A new Pages landing for each home, which is the list, as in `proto:features/pages/PagesHome.tsx:32-105`.
- The tree in the list's "All" tab, with expand and collapse, "Add subpage", drag to reorder among siblings, and
  "New subpage", "Move up" and "Move down" on each row (`proto:features/pages/PageList.tsx:116-140,233-283`,
  `proto:features/pages/PageListRow.tsx:100-184`, `proto:features/pages/actions.tsx:24-65`).
- Subpage rows and "Add subpage" under the page body (`proto:features/pages/Subpages.tsx:19-75`, mounted at
  `proto:features/pages/PageView.tsx:317` and `proto:features/pages/PageDocument.tsx:24,67`).
- "New subpage" in ⌘K on a page (`proto:commands/registry.ts:1040-1048`).
- Choosing a parent in Move to.

In `docs/plans/shell-header.md` (S.5):

- the ancestor crumbs (`proto:features/pages/PageView.tsx:94-131`);
- `PageCrumbMenu` on each crumb (`proto:features/pages/PageCrumbMenu.tsx:24-106`).

## 2. Decisions this reverses

The user approved all of these on 2026-12-08 and 2026-12-09. Each one changes. Line numbers are in
`docs/plans/pages.md` unless named otherwise.

| Where | What it says today | Becomes |
|---|---|---|
| `:7` | "Pages are flat and linked … no tree, no ordering" | Pages nest under a parent in the same home and have an order among siblings. They also link. |
| `:11` | 2026-12-08 decisions: "flat pages with an index page per home" | Nested pages; each home opens its page list. |
| `:15`, `:19`, `:700` (P.12, built) | Index page title "Overview" | Moot: no index page. P.12's icon rule stays. |
| `:59`, `:62`, `GLOSSARY.md` "Page", "Index page" | "Pages are flat … never nest"; the "Index page" term | Section 6 |
| `:73`, `:84-85`, `:125` | `is_index`, `pages_index_check`, `pages_index_page_unique` | Dropped (section 5) |
| `:131` | "Not added: `parent_id`, `sort_order` (flat)" | Both added (section 5) |
| `:168`, `:171-172` | Index pages canonical at the home URL; `pageLink` sends an index summary home | Every page lives at `/pages/<ref>`. The home URL is the list. |
| `:174`, `:793-794`, `:804` | Index page created on first read; its title; a read-only GET may write it | Removed |
| `:235`, `:238`, `:424-437` | `is_index` in `PageSummary`, `PageLinkTarget`, `PageSummaryData`; the `pageLink` index branches | Removed; `parent_id` and `sort_order` added |
| `:343`, `:354` | `GET pages/index`; "The index page cannot be moved or trashed." (422) | Endpoint and message removed |
| `:393`, `:396`, `:697` (P.9) | `HomeIndex`; routes `wiki.index.tsx` (index page), `wiki.all.tsx`, `projects.$key.pages.all.tsx` | `HomeIndex` removed; `wiki.index.tsx` and a new `projects.$key.pages.index.tsx` render the list; both `all` routes removed |
| `:503`, `:513` | Index page header mockup; index page address | Section 8 mockup |
| `:522` (flow 1) | "Open a home → `HomeIndex` → `GET pages/index`" | Open a home → the list |
| `:538` | A read-only key's GET may create the index page | Removed |
| AC-1 `:544-548` | A home opens its index page "Overview" | N-AC-7 |
| AC-5 `:563-569` | "The index page cannot be trashed or moved (422)" | Removed; trash takes the subtree (N-AC-6) |
| AC-6 `:570` | "All pages, newest edited first" | The "All" tab shows the tree in sibling order. Search, "Created by me" and Trashed are flat, newest edited first (N-AC-3). |
| AC-7 `:576` | Move a page to another home | Its subtree moves with it, and a parent can be chosen (N-AC-5) |
| AC-18 `:637`, A.2 `:718` (built) | MCP page tools | `page_create` and `page_move` take an optional `parent` (N-AC-8) |
| AC-21 `:651` | The database refuses a second index page | Replaced by N-AC-1 |
| AC-25 `:667-670`, AC-26 `:672-677` | "the home URL for an index page"; "a chip to an index page shows the home URL" | Removed |
| `:737` and `docs/spec/pages-wiki.md:8-9` | "each home opens its index page"; "no tree, nesting or ordering" | Section 6 |
| `:745` | Struck: "Tree, nesting, subpages, drag ordering, tabs" | Tree, nesting, subpages and drag ordering are in (OQ-2). |
| `:760` | Struck: `is_index` on `LinkTarget` | Moot |
| `:816`, `:819` | Self-check: `useIndexPage` (`HomeIndex`); the "Overview" title | Removed |
| `FEATURES.md:25` | "flat linked pages with an index page per project" | Section 6 |

Built tests whose criterion blocks state index-page behavior: OQ-3 lists them. They are deleted with the behavior.

## 3. Current state

- **Table.** `pages` has `is_index` with a check and a partial unique index, and no parent or order
  (`database/migrations/0001_01_01_000027_create_pages_tables.rs:9,27-37`). The model is `src/models/page.rs:6-21`.
- **Index page code.** `find_index_page` and `index_page` create "Overview" on first read
  (`src/actions/pages.rs:232-302`). `update_page` and `trash_page` refuse the index page (`:380-386`, `:415-419`).
  The endpoint is `GET /workspaces/{slug}/pages/index` → `handlers::pages::home` (`src/routes/web.rs:59`,
  `src/http/handlers/pages.rs:88-100`).
- **Order and trash.** Lists order by `updated_at DESC` (`src/actions/pages.rs:133-182`). Trash and restore touch
  one row (`:411-446`). Delete forever deletes one row (`:448-462`). Purge and discard go through
  `delete_expired_pages` (`:495-529`). Every write takes `lock_workspace` (`src/actions/members.rs:115-122`).
- **UI.** `HomeIndex`/`IndexById` (`ui/src/features/pages/PageScreen.tsx:79-101`), the index branch of the page
  header (`:194-210`), `INDEX_PLACEHOLDER` (`ui/src/features/pages/PageDocument.tsx:16,112`), `PageMenu`
  `isIndex` (`ui/src/features/pages/PageMenu.tsx:7,16-23`), `useIndexPage` (`ui/src/features/pages/pages-data.ts:72-75`),
  `is_index` in `PageSummaryData` (`pages-data.ts:16`) and `pageLink` (`ui/src/lib/page-path.ts:22-28`).
- **Routes.** `ui/src/routes/$workspace/wiki.index.tsx:9-10` renders `HomeIndex`.
  `projects.$key.$section.tsx:83` renders `HomeIndex` for "pages". `wiki.all.tsx` and `projects.$key.pages.all.tsx`
  render the list (`HomePages`, `ui/src/features/pages/HomePages.tsx:27-121`).
- **List.** `PageList` is flat (`ui/src/features/pages/PageList.tsx`, 183 lines), and `PageRow` has no menu
  (`ui/src/features/pages/PageRow.tsx:21-35`). Tabs are "All" and "Created by me"; the filters are Trashed and author
  (`ui/src/features/pages/pages-search.ts:3-15`).
- **MCP.** `page_create` takes `home`; `page_move` takes `page` and `home` (`src/http/mcp/pages.rs:52-81,147-157`).
  No tool text names the index page. `update_page` refused it only through the 422.
- **Dependencies.** `@dnd-kit/core` 6.3.1 is installed in `ui/package.json:18` (used by
  `ui/src/features/issues/IssueBoard.tsx:13-19`) and `packages/kit/package.json:18` (used by
  `packages/kit/src/components/app/board-column.tsx:1`). `@dnd-kit/utilities` 3.2.2 is in `pnpm-lock.yaml` only as
  a dependency of core. `@dnd-kit/sortable` is not installed. The user approved it on 2026-12-09 at the prototype's
  `^10.0.0`; the prototype's lockfile resolves 10.0.0 against core 6.3.1 (`proto:pnpm-lock.yaml:4888`).

The prototype model (measured in `proto:mock/pages.ts`):

- A page has an optional `parentId` in the same project (`:82-97`).
- Sibling order is the position in one array (`:141`). `movePage` reorders only among siblings (`:1165-1177`), and
  `shiftPage` is "Move up" and "Move down" (`:1179-1185`).
- Trashing marks one page, and a page under a trashed ancestor is hidden with it (`isOrphaned`, `:820-829`).
- `restorePage` also restores trashed ancestors (`:1195-1209`). `purgePage` deletes the page and its descendants
  (`:1211-1235`).
- New pages go to the end of their siblings, under an optional parent (`:1048-1086`).
- There is no index page. The Pages landing is the list, with a tree in "All" and flat tabs (`PagesHome.tsx:1-2`).
- There is no sidebar tree (measured: `usePageChildren` is used only in `features/pages`).

## 4. Choices

- **Trash takes the subtree.** Trashing a page sets the same `deleted_at` on it and on every live descendant. Every
  live read (lists, search, favorites, links, epic pages, MCP) keeps its plain `deleted_at IS NULL` filter. The
  prototype instead hides descendants with a recursive "orphaned" walk on every read (`mock/pages.ts:820-829`). The
  user sees the same thing:
  - The Trash lists only the topmost trashed page: a trashed page whose parent is null or live.
  - **Restore** brings back the page, the descendants trashed at the same moment, and each trashed ancestor (that row
    alone), as the prototype does (`mock/pages.ts:1195-1209`).
  - **Delete forever** and the 30-day purge delete the subtree.
- **Order is `sort_order double precision`**, the local pattern (`statuses.sort_order`,
  `database/migrations/0001_01_01_000009_create_statuses_table.rs:10`).
  - A new page goes to max + 1 among its siblings. Reads order by `sort_order, created_at, id`.
  - A drop, "Move up" and "Move down" all send one field, `after_page_id`: the sibling the page goes after, or null
    for first. The server reads the next sibling itself under the lock and sets the midpoint, or that sibling's
    value + 1 when it is last, or the first sibling's value − 1 for null. The client sends one id, so a drop needs
    no "before" neighbor and cannot send a stale pair.
  - When the midpoint equals a neighbor (about 50 drops into the same gap), the server first renumbers the siblings
    1..n in the same transaction.
  - A reorder changes neither `updated_at` nor `version`, so an open editor sees no conflict.
- **Same home, no cycles, and a live parent are action checks** under `lock_workspace`, not database rules. A
  composite foreign key that includes the nullable `project_id` does not check Wiki rows (`MATCH SIMPLE`). A whole
  subtree moves home in one statement. A cycle check needs a recursive query. The database checks what it can do
  cheaply: the parent is in the same workspace (composite FK), and the parent is not the page itself.
- **No depth limit.** The prototype has none, and cycles are refused. A home list reads at most `PAGES_PER_LIST`
  (1000) pages (`src/actions/pages.rs:21`), a read limit, not a cap. The tree shows a page whose parent is not in
  the loaded list at the top level, so no page drops out of view.
- **Moving home moves the subtree.** The page and every descendant, trashed or not, get the new `project_id` in one
  `UPDATE` over the recursive subtree. Without a `parent_id` in the same request, the page becomes top-level in the
  new home, last among its siblings.
- **A page with a subpage is never discarded.** One helper, `keep_parent`, sets the parent's `discardable` to false
  (and records an Update change when it was true). `create_page` with a parent and `update_page` with a new parent
  call it. `discard_page` and `discard_blank_pages` (`src/actions/pages.rs:464-501`) then never cascade into
  children, with no new check.
- **The index pages on dev.** An untouched index page is deleted: body `''`, icon null, title `'Overview'` or
  `'Index'`, version 1, no inbound link and no epic attachment. Any other index page becomes a normal top-level page,
  first among its siblings. The prototype has no landing document, so an empty "Overview" in every home would be
  noise. Content someone wrote, linked to or attached stays.

## 5. Schema and migration: APPROVED 2026-12-09

```text
migration 0001_01_01_000030_nest_pages.rs                  (alter pages; data step; drop the index page)

pages (alter)
  parent_id  uuid null                          -- null = top level of its home
  sort_order double precision not null default 0  -- order among siblings; backfilled; the default keeps raw
                                                  -- test inserts (tests/links.rs:521, tests/pages.rs:700) valid
  unique pages_workspace_id_id_unique (workspace_id, id)                     -- target of the parent key
  foreign key (workspace_id, parent_id) references pages (workspace_id, id) on delete cascade
  check pages_parent_check (parent_id is null or parent_id <> id)
  index pages_parent_id_index on (parent_id) where parent_id is not null

  -- not in the database, checked by the actions under lock_workspace:
  --   the parent is live, in the same home (project_id equal, Wiki included), and not the page or a descendant

data step, in order, in the same migration
  1. add parent_id (null) and sort_order (not null default 0)
  2. delete index pages that are untouched:
       is_index and body = '' and icon is null and title in ('Overview', 'Index') and version = 1
       and no links.target_page_id = id and no epic_pages.page_id = id
  3. sort_order = row_number() over (partition by workspace_id, project_id
                                     order by is_index desc, created_at, id)
  4. drop pages_index_check, drop index pages_index_page_unique, drop column is_index
  5. add the unique key, the foreign key, the check and the index above

kept as they are: pages_home_index, pages_deleted_at_index, pages_discardable_index, pages_search_index, every
other column, page_favorites, epic_pages, links, files.page_id
```

ON DELETE CASCADE on the parent key means that deleting a page deletes its subtree. Delete forever and the purge rely
on it. The action first collects the subtree's ids with a recursive query, so that it records a pages `Delete` change
for each id. Files lose their `page_id` (`on delete set null`, unchanged), and the existing sweep handles them.

## 6. Glossary and spec: APPROVED 2026-12-09

`GLOSSARY.md` (on top of the uncommitted edit already in the working tree):

```text
**Page**
: A markdown document in a project or in the Wiki, with a title and an optional emoji icon. A page
  may sit under another page of the same home, and pages link to each other. Every member and
  agent can read and edit every page. A trashed page is deleted after 30 days.
  _Avoid_: doc, document, note

**Subpage**
: A page under another page, its parent, in the same home. Pages under one parent keep the order
  people give them. Trashing, restoring, deleting or moving a page takes its subpages with it.
  _Avoid_: child page, nested page

**Home**
: Where a page lives: one project or the Wiki. Moving a page changes its home and that of its
  subpages, nothing else.

(delete) **Index page**
```

- `docs/spec/pages-wiki.md:8` becomes: "Nested, linked pages in each project and in one workspace Wiki; each home
  opens its page list."
- `docs/spec/pages-wiki.md:9` becomes: "Favorites (personal); subpages in any order; recently viewed is P1."
- `FEATURES.md:25` becomes: "Pages and Wiki: nested linked pages in each project and a workspace Wiki, links and
  Linked from, epic pages, MCP page tools …"

## 7. API

```rust
// src/models/page.rs: is_index removed
pub parent_id: Option<Uuid>,
pub sort_order: f64,

// src/actions/pages.rs
#[derive(db::FromRow, Serialize)]
pub struct PageSummary {                 // is_index removed
    pub page_id: Uuid,
    project_id: Option<Uuid>,
    parent_id: Option<Uuid>,
    sort_order: f64,
    pub home: String,
    pub title: String,
    icon: Option<String>,
    pub version: i32,
    author_id: Uuid,
    created_at: Timestamp,
    updated_at: Timestamp,
    deleted_at: Option<Timestamp>,
}

#[derive(db::FromRow, Serialize)]
pub struct PageCrumb { page_id: Uuid, title: String, icon: Option<String> }

pub struct PageDetail {                  // + two fields
    #[serde(flatten)] page: PageSummary,
    body: Option<String>,
    discardable: bool,
    epics: Vec<PageEpic>,
    ancestors: Vec<PageCrumb>,           // root first; one recursive query
    children: Vec<PageCrumb>,            // live, by sort_order
}

pub struct NewPage { /* existing fields */ pub parent_id: Option<Uuid> }       // home = the parent's when given

pub struct PageChange {                  // + two fields
    /* existing fields */
    pub parent_id: Sometimes<Option<Uuid>>,  // null = top level
    pub after_page_id: Sometimes<Option<Uuid>>,  // drop, "Move up", "Move down": go after this sibling; null = first
}
```

| Endpoint | Change |
|---|---|
| `GET pages` | Rows carry `parent_id` and `sort_order`. With `trashed=true`, only trashed pages whose parent is null or live. |
| `GET pages/{id}` | Adds `ancestors` and `children` |
| `GET pages/index` | Removed, with `handlers::pages::home`, `HomeVersion`, `index_page` and `find_index_page` |
| `POST pages` | `parent_id`: must be a live page of the workspace, else 422 "Pick a page in this workspace." When `project_id` is also sent, it must equal the parent's home, else 422 "A subpage stays in its parent's home." `keep_parent` runs on the parent. |
| `PATCH pages/{id}` | `parent_id`: same rules, plus 422 "A page cannot move under itself or its subpages." `keep_parent` runs on the new parent, and the page goes last among its new siblings. A `project_id` change moves the page and its whole subtree; a `parent_id` sent with it must be in the target home; without one the page becomes top-level. `after_page_id`: must be a live sibling under the resulting parent, else 422 "Pick a page beside this one."; it sets `sort_order` per section 4 and records an Update change (one per sibling when it renumbers), with `updated_at` and `version` unchanged. |
| `DELETE pages/{id}` (trash) | Trashes the live subtree with one `deleted_at`. Records an Update change per page. |
| `POST pages/{id}/restore` | Restores the page, its subtree with the same `deleted_at`, and each trashed ancestor. Records an Update change per page. |
| `DELETE pages/{id}/forever` | Collects the subtree ids, deletes the page (the cascade deletes the rest), and records a Delete change per id. |
| MCP `page_create` | Optional `parent` (page id), and `home` becomes optional. The home comes from the parent when given, and a `home` sent with it must be that home. |
| MCP `page_move` | `home` becomes optional, and an optional `parent` is added (page id, or `"none"` for the top level). An optional `after` is added (sibling page id, or `"none"` to go first); omitted, a moved page goes last, as the API does. A call with none of the three is refused. The same messages apply. |
| MCP `page_get` | The reply adds `children` (live subpages in order, `page_id`, `title`, `icon`). `parent_id` is in `page`. |
| MCP `page_search` | Each result adds `parent_id`. |

## 8. UI

- **Landing** (`proto:PagesHome.tsx:58-104`). `/$workspace/wiki` and `/$workspace/projects/$key/pages` render
  `HomePages`.
  - Crumbs: `<home> › Pages`. Actions: "New page" (top level).
  - Toolbar: the tabs "All" and "Created by me", search, and Filters (Trashed), unchanged.
  - The "All" tab with no search text and Trashed off shows the tree (`nested`). Otherwise the list is flat, newest
    edited first, and a live row shows "in Parent › Sub" (`proto:PageListRow.tsx:20-21,149`).
- **Routes.**
  - `ui/src/routes/$workspace/wiki.index.tsx` renders `HomePages` with `validateSearch: parsePagesSearch`.
  - A new `ui/src/routes/$workspace/projects.$key.pages.index.tsx` does the same. It is a static route, so it wins
    over `$section`, as epics did in list-parity T0.
  - `projects.$key.$section.tsx:83` loses its pages branch.
  - `wiki.all.tsx` and `projects.$key.pages.all.tsx` are deleted.
- **Tree** (`PageList` gets `nested: boolean`).
  - Children come from the home list (`useHomePages`) grouped by `parent_id` and sorted by `sort_order`, in one
    `useMemo`.
  - A page whose parent is not in the loaded list shows at the top level (section 4, "No depth limit").
  - Expanded ids are local `useState`, collapsed by default (`proto:mock/pages.ts:143-144`).
  - The visible rows (top-level pages, then the children of each expanded row, depth first) flatten into one array
    that the existing `useVirtualizer` renders (`ui/src/features/pages/PageList.tsx:80`), with each row's depth.
  - A row gets depth indent, a disclosure button (`aria-expanded`, "Expand <title>" / "Collapse <title>") when it has
    children, an "Add subpage to <title>" button revealed on hover and focus, and a `RowMenu` "Actions for <title>"
    with "New subpage", "Move up" and "Move down", text only (`proto:PageListRow.tsx:100-184`,
    `proto:actions.tsx:32-41`).
  - **Drag to reorder and nest** (`proto:features/pages/PageList.tsx:5-7,119-142,151-153,178,277-280`,
    `proto:mock/pages.ts:1166-1176`).
    - One `DndContext` with `PointerSensor` (`activationConstraint: { distance: 5 }`) and `pointerWithin`, mounted
      only when `nested`. Each row is a `useDraggable` and a `useDroppable`, and a `DragOverlay` chip follows the
      pointer. The droppable rects are measured with `getBoundingClientRect`, because the default measure ignores the
      virtualizer's transform.
    - The row's emoji is the drag handle (`setActivatorNodeRef` + `listeners`, `proto:PageListRow.tsx:35`).
    - The row under the pointer has three zones. The middle half is "inside": the page becomes the row's last
      subpage, and the row is highlighted. The top and bottom quarters are "before" and "after": the page goes
      beside the row, under the row's parent (any parent, or top level), and a line shows where.
    - A drop on the dragged page or on its own subtree shows no indicator and does nothing.
    - Hovering a collapsed row that has subpages for 600 ms while dragging expands it.
    - On a drop the client sends one `PATCH {parent_id, after_page_id}`. `parent_id` is left out when the parent does
      not change. `after_page_id` is the sibling before the drop position, or null for first. The list updates at
      once and rolls back with an error toast when the request fails.
  - **Keyboard path: "Move up" and "Move down" in the row menu**, as in the prototype (`proto:actions.tsx:40-41`),
    not `KeyboardSensor`. The prototype has no `KeyboardSensor` (`proto:PageList.tsx:178`). In a virtualized list a
    keyboard drag moves toward rows that are not mounted, and a menu item is announced by screen readers with no
    drag instructions. They send `after_page_id` (the sibling two above, or null; the next sibling). The first row
    has no "Move up" and the last no "Move down".
- **Page view.**
  - Spec correction (2026-12-09): the subpages list sits under the document body, as in Notion, not under the
    title. `PageDocument`'s `subpages` slot renders after the editor. `Subpages` renders `page.children`, in sibling
    order, as link rows (`PageIcon` and a wrapping title, `pageLink`), then an "Add subpage" row. With no children
    only the quiet "Add subpage" row shows. There are no chips and no hover reveal.
  - "Add subpage" creates "Untitled" under the page, `discardable`, and opens it (the `useNewPage` pattern,
    `ui/src/features/pages/use-new-page.ts`).
  - The command `new-subpage` ("New subpage", page scope) and a "New subpage" item in `PageMenu` do the same
    (`proto:PageView.tsx` page menu).
- **Move to.** `MoveToPicker` (`ui/src/features/pages/MoveToPicker.tsx:18-58`) lists the homes, then the live pages
  of the page's own home except the page and its subtree. Each page shows its "Parent › Sub" path as `meta`.
  - Picking a home sends `{ project_id, parent_id: null }`.
  - Picking a page sends `{ parent_id }`.
  - The page list loads only while the picker is open.
- **Gone.** `HomeIndex`, `IndexById`, `useIndexPage`, the index header branch, `INDEX_PLACEHOLDER`, `PageMenu`
  `isIndex`, `is_index` in `PageSummaryData` and `PageLinkTarget`, the `pageLink` index branches,
  `HomeIndex.page.stories.tsx`, and the index cases in `page-path.test.ts`, `ProjectSection.page.stories.tsx`,
  `PageScreen.page.stories.tsx`, `FavoritePages.stories.tsx`, `PageDocument.stories.tsx`, `PageMenu.stories.tsx`,
  `pages-sample.ts` and `pages-data.test.ts`.

```ts
// ui/src/features/pages/pages-data.ts
export type PageSummaryData = { /* existing, minus is_index */ parent_id: string | null; sort_order: number }
export type PageCrumbData = { page_id: string; title: string; icon: string | null }
export type PageDetailData = PageSummaryData & { body: string; discardable: boolean; epics: PageEpicData[];
                                                 ancestors: PageCrumbData[]; children: PageCrumbData[] }
export type PageChange = Partial<{ /* existing */ parent_id: string | null; after_page_id: string | null }>

// ui/src/lib/page-path.ts
export type PageLinkTarget = { page_id: string; title: string }    // home and is_index no longer used
```

Mockup:

```
[≡] [M] Mobile app › Pages                                              [+ New page]
    All   Created by me                                     [Search pages] [Filters]
    ▾ 🚂 Mobile handbook                                    2d    [+] ···
        🚨 On-call                                          6d    [+] ···
      ▸ 🗝️ SSO rollout                                      1d    [+] ···
      📄 Release checklist                                  3h    [+] ···

Page:  # Mobile handbook
       [🚨 On-call] [🗝️ SSO rollout] [+ Add subpage]
```

## 9. Flows

1. **Open a home.** Sidebar "Pages" → `/acme/projects/MOB/pages` → `HomePages` → `GET pages?project_id` → tree of
   top-level pages.
2. **Add subpage.** In a row, choose "+" or "New subpage", or "Add subpage" on the page, or ⌘K "New subpage". This
   sends `POST pages {parent_id}`, which makes the parent non-discardable, and navigates to the new page. Its crumbs
   show the parent (shell-header S.5), and the parent's chips list it.
3. **Reorder.** Drag "SSO rollout" by its emoji above "On-call", or choose "Move up" → `PATCH {after_page_id: null}`
   (now first under its parent). The pages change reaches every open list.
4. **Move.** Choose Move to → pick "SSO rollout" (same home) → `PATCH {parent_id}`. Picking "Wiki" sends `PATCH
   {project_id: null, parent_id: null}`, and the subtree goes too.
5. **Trash and restore.** Trash "Mobile handbook" → its subtree is trashed with one `deleted_at`, and the Trash
   shows one row. Undo or Restore brings all of it back.
6. **Delete forever.** Delete the trashed handbook forever → its subtree is deleted with a Delete change per page.
7. **Deploy.** The migration deletes the untouched index pages and keeps the edited ones as top-level pages.

## 10. Acceptance criteria

```
N-AC-1  Schema and rules: the database refuses a parent in another workspace and a page that is its own parent;
        the API refuses a trashed parent, a parent in another home and a move under the page's own subtree (422,
        messages in section 7).
        Verify by: tests/schema.rs and tests/pages.rs cases; tests/pages_api.rs 422 bodies.
N-AC-2  As a member, I want to add a subpage from the list, the page or ⌘K.
        GIVEN page P WHEN I add a subpage THEN "Untitled" opens under P, P's chips list it, and P is never
        discarded as blank.
        GIVEN a blank new page P WHEN I move page Q under P THEN P is never discarded, and Q survives.
        Verify by: Rust tests (create under parent and move under a blank parent: discardable false, discard
        sweep keeps both); Subpages stories; PageScreen page story.
N-AC-3  As a member, I want the All tab as a tree and the other views flat.
        GIVEN pages A › A1 › A2 and B WHEN I open Pages THEN A and B show, A has a collapsed disclosure; expanding
        A shows A1; typing in search shows matches flat with "in A › A1". Expanding a row with 1000 pages in the
        home reaches the next frame within INTERACTION_BUDGET_MS (p95).
        Verify by: PageList stories Tree, Expanded, FlatWithPath, Perf; HomePages page story.
N-AC-4  As a member, I want to order pages under one parent by drag, or by keyboard.
        GIVEN siblings A, B, C WHEN I drop C on the top edge of A THEN the order is C, A, B. WHEN I choose "Move
        down" on C THEN it is A, C, B. Each drop and each move reaches the next frame within INTERACTION_BUDGET_MS
        (p95).
        Verify by: Rust test (after_page_id first, middle, last; the renumber when the midpoint is used up;
        updated_at and version unchanged; 422 for a non-sibling); PageList stories DragReorder, MoveUp, MoveDown,
        PerfDragOver.
N-AC-13 As a member, I want to drag a page onto another page to nest it.
        GIVEN pages A, B and C, with D under A WHEN I drop C on the middle of B THEN C is B's last subpage and B
        expands. WHEN I drop C on the top edge of D THEN C is under A, before D. WHEN I hold a dragged page over a
        collapsed row for 600 ms THEN the row expands. WHEN I drop A on its own subpage D THEN no row is
        highlighted and nothing changes. WHEN the request fails THEN the list returns to its order and a toast says
        why.
        Verify by: Rust test (parent_id and after_page_id in one PATCH); PageList stories DropInside,
        DropBetweenRowsUnderOtherParent, DropOnOwnDescendantRefused, AutoExpandOnHover.
N-AC-5  As a member, I want Move to to change the parent or the home.
        GIVEN A › A1 and A › A2 (trashed) WHEN I move A to the Wiki THEN A, A1 and A2 are in the Wiki, A1 and A2
        stay under A, and A is top-level. WHEN I open Move to on A THEN neither A nor A1 is offered as a parent.
        Verify by: Rust test (subtree home with a trashed descendant, cycle 422); MoveToPicker stories.
N-AC-6  As a member, I want trash to take the subtree and give it back.
        GIVEN A › A1 WHEN I trash A THEN A1 leaves lists, search, favorites and links with it and the Trash shows
        only A; Restore brings both back; restoring A1 alone also restores A but not A's other subpages trashed
        with it; Delete forever on A removes both with a Delete change each; the 30-day purge removes both.
        Verify by: Rust tests (trash, restore, forever, purge, changes).
N-AC-7  As a member, I want a home to open its page list.
        GIVEN MOB WHEN I click Pages THEN the list shows, no "Overview" page is created, and /acme/projects/MOB/
        pages/all and /acme/wiki/all are not found. GIVEN dev data WHEN the migration runs THEN untouched index
        pages are gone and edited ones are top-level pages, first among their siblings.
        Verify by: HomePages page story; in N.7, before the deploy, the step 2 query as a read-only SELECT on
        dev (the ids it would delete, checked by hand); after it, the kept pages on dev.
N-AC-8  As an agent, I want to create and move subpages over MCP.
        GIVEN page P WHEN page_create {parent: P} and page_move {page, parent: "none"} run THEN the page is under
        P, then top-level; errors carry the API messages.
        Verify by: MCP tool tests.
N-AC-9  Isolation: GIVEN workspaces A and B WHEN B sends a parent_id or after_page_id of A THEN 422 and nothing
        changes.
        Verify by: Rust tests.
N-AC-10 Every new or changed block shows each state at 375 and 1280, light and dark, axe clean; Move to and the
        row menu open within OVERLAY_BUDGET_MS (p95).
        Verify by: stories, Perf stories, screenshots.
N-AC-11 Read API: GIVEN A › B › C and B's trashed subpage D WHEN GET pages/C THEN ancestors are [A, B], root first;
        WHEN GET pages/B THEN children are [C] in sort_order, without D; WHEN GET pages?trashed=true THEN D shows,
        and a trashed subtree shows only its top page.
        Verify by: tests/pages_api.rs.
N-AC-12 As an agent, I want to read the tree back and order siblings over MCP.
        GIVEN page P with subpages X, Y and Z WHEN page_get {P} THEN children are X, Y, Z in order; WHEN
        page_move {Z, after: "none"} and {Y, after: Z} THEN page_get {P} lists Z, Y, X; page_search results carry
        parent_id; a parent or after page of another workspace is an error with the API message.
        Verify by: MCP tool tests.
```

## 11. Struck

- ~~Drag a page under another parent~~: the prototype refuses it too (`proto:mock/pages.ts:1170`); Move to does it.
- ~~`KeyboardSensor`~~: "Move up" and "Move down" are the keyboard path (section 8 "Tree").
- ~~The "Subpages" count column~~ (`proto:PageList.tsx:263-265`): no counters.
- ~~The "In epics" tab~~ (`proto:PagesHome.tsx:20`): page summaries carry no epics (list-parity audit row 6).
- ~~Inline rename and list hotkeys (J/K, ←/→, N)~~: Denrei's list has neither today. F2 on the page stays.
- ~~Remembered tree expansion~~: local state, as the prototype's session store forgets on reload.
- ~~A sidebar page tree~~: the prototype has none.
- ~~Recursive "orphaned" reads~~: trash takes the subtree (section 4).
- ~~A depth limit~~ (section 4). ~~Database triggers for same home and cycles~~: action checks under the
  workspace lock.
- ~~Redirects from the removed `all` URLs~~: only dev links exist.
- ~~Parents from another home in Move to~~: move to the home first. This keeps the picker to one list.
- ~~Row menu "Open", "Rename", "Copy link" and "Move to trash"~~ (`proto:actions.tsx`): the page menu has them; the
  row menu keeps the tree actions.
- ~~"Move up" and "Move down" in the page menu~~: the tree has them.
- ~~"Go to page" on the landing~~: it is L.5 (dn-8vf.5), reachable with ⌘K.
- ~~Reveal the open page in a collapsed tree~~: the crumbs show where it is.
- ~~A page cap per home~~: the read limit stays; the tree promotes pages whose parent is not loaded.

## 12. Open questions

- ~~OQ-1 Approve sections 5 and 6.~~ Approved by the user 2026-12-09.
- ~~OQ-2 Drag reorder.~~ Approved by the user 2026-12-09: drag as in the prototype, `@dnd-kit/sortable` `^10.0.0`
  (section 8 "Tree").
- ~~OQ-3 Built tests whose criterion blocks describe the index page.~~ Approved by the user 2026-12-09: delete them
  with the behavior (N.2), and N-AC-1, 6 and 7 get new tests:
  - `tests/schema.rs:897-926` `a_home_has_one_index_page_and_the_wiki_is_a_home`, `:928-` 
    `an_index_page_is_never_trashed_or_discardable`, and the helper `an_index_page` (`:875`);
  - `tests/pages.rs:144-150`, `:176-180`, `:193-197`, `:214-218`, `:519-523`, `:959-963`;
  - `tests/pages_api.rs:75-81`, `:286-290`.

- ~~OQ-4 What happens to the existing index pages?~~ Resolved in section 4 ("The index pages on dev").
- ~~OQ-5 Where do crumbs and the crumb menu live?~~ Resolved: shell-header S.5, on top of N.2 and N.4.

## 13. Tasks

Each task stays under about 400 changed lines. No task starts before OQ-1 is approved. Do not deploy between N.2
and N.4: N.2 removes `GET pages/index`, which the UI calls until N.4.

- **N.1 Glossary, spec and plan notes.**
  - `GLOSSARY.md`, `docs/spec/pages-wiki.md` and `FEATURES.md` per section 6.
  - In `docs/plans/pages.md`, one line under its status that points to this plan for every row of section 2. Its
    text is not rewritten.
  - Source: sections 2 and 6.
  - Depends on: OQ-1 approved.
- **N.2 Migration and read API.**
  - `database/migrations/0001_01_01_000030_nest_pages.rs` per section 5, and `src/models/page.rs`.
  - `src/actions/pages.rs`: `PageSummary`, `PageCrumb`, `PageDetail` `ancestors`/`children`, the trashed-list
    filter, every `SELECT` without `is_index`, and `index_page`/`find_index_page` and the index refusals deleted.
  - `src/http/handlers/pages.rs` (`home` and `HomeVersion` deleted) and `src/routes/web.rs:59`.
  - Tests: `tests/schema.rs`, `tests/pages.rs`, `tests/pages_api.rs` (OQ-3 deletions; N-AC-1 schema part;
    N-AC-11).
  - ACs: N-AC-1 (schema), N-AC-11.
  - Source: sections 4, 5 and 7.
  - Depends on: N.1.
- **N.3a Parent, order and home move.**
  - `src/actions/pages.rs`: `keep_parent`; `create_page` with a parent; `update_page` with `parent_id`,
    `after_page_id` (midpoint and renumber) and the subtree home move.
  - Tests: `tests/pages.rs`, `tests/pages_api.rs`.
  - ACs: N-AC-1 (API), N-AC-2 (API), 4, 5, 9.
  - Source: sections 4 and 7, flows 2-4.
  - Depends on: N.2.
- **N.3b Subtree trash, restore, delete forever and purge.**
  - `src/actions/pages.rs`: `trash_page`, `restore_page`, `delete_page_forever` and the purge on subtrees, with a
    change per page.
  - Tests: `tests/pages.rs`, `tests/pages_api.rs`.
  - ACs: N-AC-6.
  - Source: sections 4, 5 (cascade) and 7, flows 5-6.
  - Depends on: N.3a (same file).
- **N.3c MCP.**
  - `src/http/mcp/pages.rs`: `parent` on `page_create` and `page_move`, `home` optional on both, `after` on
    `page_move`, `children` on the page reply (`page_get`) and `parent_id` on each `page_search` result.
  - Tests: the MCP tool tests.
  - ACs: N-AC-8, N-AC-12.
  - Source: section 7.
  - Depends on: N.3a.
- **N.4 Index page removal in the UI, and the new landing.**
  - Routes: `ui/src/routes/$workspace/wiki.index.tsx`, the new `projects.$key.pages.index.tsx`,
    `projects.$key.$section.tsx`, and the deleted `wiki.all.tsx` and `projects.$key.pages.all.tsx`.
  - `ui/src/features/pages/`: `HomePages.tsx` (crumbs `<home> › Pages`), `PageScreen.tsx` (no `HomeIndex`,
    `IndexById` or index branch), `PageDocument.tsx`, `PageMenu.tsx`, `pages-data.ts`, `index.ts` and the stories
    listed in section 8 "Gone".
  - `ui/src/lib/page-path.ts` and `page-path.test.ts`.
  - ACs: N-AC-7.
  - Source: sections 2 and 8 ("Landing", "Routes", "Gone").
  - Depends on: N.2, dn-dof.1 (shell-header S.1 touches the same files first).
- **N.5 Tree list.**
  - `ui/package.json` (`"@dnd-kit/sortable": "10.0.0"`, pinned like `@dnd-kit/core`) and `pnpm-lock.yaml`, through
    `just ui-install`.
  - `ui/src/features/pages/PageList.tsx` (tree, drag) and `PageRow.tsx` (drag handle, row menu), with their stories
    (Tree, Expanded, FlatWithPath, DragReorder, DropOnOtherParent, MoveUpDown, Long title, Dark, Mobile, Perf,
    DragPerf).
  - `HomePages.tsx` (`nested` when "All", no search, Trashed off).
  - `pages-data.ts` (`PageChange` fields, a reorder call in `usePageActions`).
  - ACs: N-AC-3, 4, 10.
  - Source: section 8 "Tree"; `proto:PageList.tsx:5-7,116-153,178,233-283`, `proto:PageListRow.tsx:35,100-184`,
    `proto:actions.tsx:40-41`.
  - Depends on: N.3a, N.4.
- **N.6 Subpages on the page, New subpage, and Move to with a parent.**
  - `ui/src/features/pages/`: `Subpages.tsx` with stories, `PageDocument.tsx` (the `subpages` slot), `PageScreen.tsx`
    (passes children and "Add subpage"), `PageMenu.tsx` ("New subpage") with stories, `use-new-page.ts` (optional
    parent), and `MoveToPicker.tsx` with stories.
  - `ui/src/commands/registry.ts` (`new-subpage`, and `page.newSubpage` in `CommandContext`).
  - ACs: N-AC-2, 5, 10.
  - Source: section 8 "Page view" and "Move to"; `proto:Subpages.tsx:19-75`, `proto:commands/registry.ts:1040-1048`.
  - Depends on: N.3a, N.4.
- **N.7 Live test.**
  - Before the deploy, run the section 5 step 2 condition as a read-only `SELECT` on dev and check the ids by hand
    (N-AC-7). Then `just deploy-dev`, which runs the migration.
  - Flows 1-7 in two tabs, at 375 and 1280, light and dark.
  - `FEATURES.md` line → ✅.
  - Source: sections 9 and 10.
  - Depends on: N.3b, N.3c, N.5, N.6, dn-dof.5 (crumbs).

## 14. Review record

- 2026-12-09: written by the planning agent after the user's decision to bring nesting back.
- 2026-12-09: reviewed with `docs/plans/shell-header.md` by an independent general-purpose agent that read the code
  and the prototype. Verdict: not ready until 6 major findings were fixed; no blockers. Applied:
  - moving a page under a blank discardable parent could lose it to the cascade: `keep_parent` on create and on a
    parent change, with a test (sections 4, 7, N-AC-2);
  - the home move takes trashed descendants too, and a home change without `parent_id` makes the page top-level
    (sections 4, 7, N-AC-5);
  - `PAGES_PER_LIST` is a read limit, not a cap: the tree promotes pages whose parent is not loaded (sections 4, 8,
    11);
  - no migration-test harness exists: the data step is checked with a read-only `SELECT` on dev in N.7 (N-AC-7);
  - `sort_order` gets `default 0`, so raw test inserts stay valid (section 5);
  - N.3 is split into N.3a, N.3b and N.3c;
  - minor: a read-API criterion (N-AC-11); the dropped prototype pieces are struck or planned ("New subpage" in
    `PageMenu`); the tree flattens into the existing virtualizer; "Move up" and "Move down" swap with a neighbor
    instead of midpoints; no deploy between N.2 and N.4.
- 2026-12-09: the user approved sections 5 and 6, drag reorder with `@dnd-kit/sortable` (OQ-2) and the OQ-3
  deletions. Drag needs any position, so `swap_with_page_id` became `after_page_id` again, with a renumber when the
  midpoint is used up. "Move up" and "Move down" stay as the keyboard path.

## 15. Self-consistency check

- Every field in section 7 has a user:
  - `parent_id`: tree, Move to, MCP, crumbs;
  - `sort_order`: tree order;
  - `ancestors`: shell-header S.5 crumbs;
  - `children`: `Subpages` rows;
  - `after_page_id`: drag, "Move up" and "Move down";
  - `PageCrumb`: both lists.
- `PageCrumbData` mirrors `PageCrumb`. `PageSummaryData` mirrors `PageSummary`: 12 fields after the change.
- Every 422 message in section 7 appears once and is cited by N-AC-1, 4 or 5.
- `keep_parent` is the only writer of `discardable = false` for a parent, called from create and update.
- Every file named in sections 7 and 8 is in a task. Every task names its ACs, and every AC has a task: N-AC-1 N.2
  and N.3a; N-AC-2 N.3a and N.6; N-AC-3 N.5; N-AC-4 N.3a and N.5; N-AC-5 N.3a and N.6; N-AC-6 N.3b; N-AC-7 N.2, N.4
  and N.7; N-AC-8 and N-AC-12 N.3c; N-AC-9 N.3a; N-AC-10 N.5 and N.6; N-AC-11 N.2.

## 16. Corrections

- 2026-12-09: the migration is numbered 000030, because 000029 is `add_epic_activity_and_comments`.
- 2026-12-09: N.3c also lets an agent read the tree and order siblings: `children` on the page reply, `parent_id` on
  search results, and `after` on `page_move` (N-AC-12). `after` takes a page id, or `"none"` to go first, as `parent`
  takes `"none"`; omitted, a moved page goes last, so a plain home move keeps its section 4 behavior.
