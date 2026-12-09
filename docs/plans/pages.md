# Plan: Pages and the Wiki

Status: reviewed 2026-12-09, findings applied. Nesting replaces the flat rules and the index page: see `docs/plans/page-nesting.md` for every row of its section 2. Idea and scope decided by the user 2026-12-08 (below). **The schema and the glossary entries were approved by the user exactly as written on 2026-12-09.** OQ-1 accepted by the user 2026-12-09. Amended 2026-12-09 for three user decisions (below); OQ-2 (new packages) and OQ-3 (criterion comments) accepted by the user 2026-12-09; no skin-tone selector. Commit this file (or `bd create --spec-id docs/plans/pages.md`) before slicing.

## Goal

Members and agents write markdown pages next to their work. Each project has Pages; the workspace has one Wiki. Pages are flat and linked, Obsidian-style: no tree, no ordering. A page links to pages, issues and epics with `[[kind:id]]` chips; every page shows what links to it. Epics list their pages. Agents read, search, create, update and move pages through MCP.

## User decisions (2026-12-08, final)

The user's decisions of 2026-12-08 are final: homes (project Pages and one Wiki), flat pages with an index page per home, New page with auto-discard, Move to, trash with a 30-day purge, everyone edits everything, markdown bodies with a version check, `[[page:<uuid>]]` links with a links index, page files, full-text search, the five MCP tools with title resolution, epic pages and `[[epic:]]` chips, icons and favorites, mentions that notify nobody, no Features switch, and the prototype pieces kept (Rename F2, New page N, Copy link, undo toast, "On this page", the aside's Created / Edited / author). Not ported: tree, tabs, subpages, templates, `LinkCounts`. Each one appears below in "Schema", "Decided", "Acceptance criteria" or "Not building".

## User decisions (2026-12-09, final)

1. The index page default title is "Overview", not "Index". The glossary term stays "Index page".
2. Page icons use the full emoji set with search, not the fixed list of 24.
3. Page URLs are `/$workspace/pages/$pageslug-$id`: a slug from the title plus the id, not `/$workspace/pages/$page_id`.

They change "Decided" (URLs, index page, icons), "Rust types", the TS block, "Acceptance criteria" (AC-1, 9, 23, 25, new AC-26) and the tasks (new P.12, P.13).

## Dependencies (2026-12-09)

- Postgres 18 (`compose.yaml:4`). `UNIQUE … NULLS NOT DISTINCT` (PG 15+), lookahead `(?=…)` in `regexp_matches`, a GIN expression index over `to_tsvector('simple', …)` and `INSERT … ON CONFLICT … WHERE is_index DO NOTHING` against a partial unique index all exist there. GIN `fastupdate` is on by default, so frequent body saves land in the pending list, not a full index rewrite. (measured: image tag; clauses and `fastupdate`: Postgres docs, assumed, checked by the schema test in P.1, the index-page test in P.2 and the search EXPLAIN test in L.1)
- Migrations compile into the app (`src/app.rs:17`, `laravel::db::migrations!`); the backfill stays plain SQL in `database/backfills/links.sql`, read with `include_str!` by both the migration and its test, so it never depends on app code. (measured: macro; `include_str!` from a migration file: assumed, checked by L.1)
- `regex` is only transitive (`Cargo.lock`, not in `Cargo.toml`), so token parsing runs in SQL (as `src/actions/mentions.rs:11` does) or by hand (as `body_file_ids`, `src/actions/files.rs:136-146`). No new crate, no new npm package. (measured)
- TipTap `Suggestion` accepts a two-character `char` (`"[["`), `allowSpaces`, and async `items` (our `onUpdate` already skips `props.loading`, `packages/denrei-editor/src/suggestions.ts:79`). (assumed, checked by an editor story in L.3; fallback: trigger `[` with `startOfLine: false` and a guard that the previous char is `[`)
- A Laravel Rust handler can return `(StatusCode::CONFLICT, Json(..))`. (assumed, checked by the 409 request test in P.4)
- The server reads only the `Authorization: Bearer` token under Clerk, never the `__session` cookie (`src/http/guards.rs:16`); self-hosted no-auth uses the session cookie. So a `pagehide` request needs a token it already holds. Clerk session tokens live about 60 s. (measured: guards; token life: Clerk docs, assumed)
- Emoji (2026-12-09): `unicode-segmentation` 1.13.3 is in `Cargo.lock` only through `comfy-table`, not in `Cargo.toml`. In `emojibase-data` 18.0.0 `en/data.json` the longest emoji, skin variants included, has 10 code points, and all 3 972 of them (the picker's set: entries with a `group`, plus skins) start with a char that `is_one_emoji` accepts. Each is one extended grapheme cluster (UAX #29 GB9, GB11, GB12–13). `frimousse` 0.4.0 fetches `https://cdn.jsdelivr.net/npm/emojibase-data@…` by default and takes a `resolveEmojiData` prop that replaces that fetch (`dist/index.d.ts:137-147`). (measured: lockfile, data scan with a script, frimousse dist; grapheme clusters: assumed, checked by the P.12 accepted table)
- TanStack Router 1.170.46 (`ui/package.json:24`) matches one dynamic segment per param; a slug may contain dashes, so `$pageslug-$id` is one param split by its fixed 36-char tail. Changing a param of the same route keeps the component mounted. (measured: version; mount behavior assumed, checked by the PageScreen play in P.9)
- `slugify(name)` exists (`ui/src/lib/slug.ts:3-11`, NFKD, ASCII `a-z0-9`, dashes, `MAX_SLUG_LENGTH` 48, tested in `slug.test.ts`). (measured)
- `@tanstack/react-virtual` is installed (`ui/src/features/issues/IssueList.tsx:8,131`). `copyToClipboard(text, what)` exists (`packages/kit/src/lib/clipboard.ts:27`). `SearchField` (`packages/kit/src/components/app/search-field.tsx`) and the filters popover pattern (`ui/src/features/issues/DisplayOptions.tsx`) exist. (measured)

## Current state (checked 2026-12-09 on `issues/02-editor`)

- No pages table, model, handler or route: `rg -i 'pages' database src` finds nothing. Committed migrations end at `0001_01_01_000025_create_facts_table.rs`; the Agent memories rename (dn-1ib.17) adds `0001_01_01_000026_rename_facts_to_agent_memories.rs`, in flight. This plan's two migrations take the next two free numbers when P.1 and L.1 start.
- The MCP split into `src/http/mcp/` and Facts are committed (`b9ac630`, `ad5e4f9`). dn-1ib.17 renames Facts to Agent memories everywhere (tools `memory_record`, `memory_list`, `memory_forget`, table `agent_memories`) and lands before Pages build starts; it edits `src/http/mcp/mod.rs`, `src/routes/web.rs` and `src/hub.rs`. Line numbers below are of the working tree on 2026-12-09; in files the rename touches, go by the symbol.
- The Pages section is a placeholder: `project-sections.ts:6`, rendered as "Nothing here yet" by `ui/src/routes/$workspace/projects.$key.$section.tsx:85-93`; the sidebar lists it per project (`ui/src/features/projects/ProjectTree.tsx:51-60`). `FEATURES.md` says "(Pages is a placeholder)".
- Token: `REFERENCE_TOKEN` `[[kind:id]]`, no whitespace in either part (`packages/denrei-editor/src/syntax.ts:5`); node, `[[`-free triggers and autolink in `reference-node.tsx:38-123`; `ReferenceSource.search` is synchronous (`types.ts:7-13`); `ReferenceChip` has `missing` (Unlink icon, struck) (`ReferenceChip.tsx:10-34`). The editor commits 1 s after the last keystroke and on blur (`editor-impl.tsx:13,120,122`) and ignores a new `value` while focused and dirty (`editor-impl.tsx:136-142`).
- App chips: `useReferenceSources` (`@` people, `#` issues of the open project, autolink of keys) and `useReferenceChips` (only the open project's issues resolve) in `ui/src/features/issues/issue-references.tsx:21-115`. Epic descriptions get neither: the `DocumentEditor` in `ui/src/features/epics/EpicMain.tsx:48-53` and `NewEpicDialog.tsx:104` has no `references` and no `renderReference`.
- Issue data paths: the issues collection, the hub `issues` arm (`src/hub.rs`, `"issues" => … issue_view`) and the description `PATCH` response (`ui/src/features/issues/issues-data.ts:177-190`, `writeUpsert`) all carry `issue_view`; comments load separately (`useIssueFeed`, `ui/src/features/issues/IssuePage.tsx:372`). So nothing that rides on `IssueView` stays fresh for comment bodies.
- Backlinks: `mentioned_in` scans every live description of the workspace for `[[issue:<id>]]` or the plain key, outside code (`src/actions/mentions.rs:8-15`), served at `…/issues/{issue_id}/mentioned-in` (`issue_link_routes` in `src/routes/web.rs`, `src/http/handlers/issue_mentions.rs:10-24`), shown by `ui/src/features/issues/MentionedIn.tsx:11-37` (a list, live on `issues`). Comments are not scanned. `tests/mentions.rs:30-35` reads the answer as a JSON array.
- Issues: `update_issue` has no concurrency check (`src/actions/issues.rs:575-680`); `claim_body_files` runs on create and when the description changes (`:558`, `:659-661`). Soft delete through `deleted_at`; `purge_deleted_issues` with `DELETED_ISSUE_RETENTION_DAYS` 30 (`:23`, `:456-495`) takes `lock_workspace` per workspace and emits `Delete` changes; scheduled daily with `sweep_files` hourly (`src/console/mod.rs:12-17`). Issue search is `ILIKE` through `contains_pattern` (`src/actions/relations.rs:81-92`, already `pub`; `search_issues` `:94-102`; `SEARCH_RESULTS` 20 and `SEARCH_QUERY_CHARS` 100 at `:17-18`, both private).
- Epics: `delete_epic` (`src/actions/epics.rs:277-300`) emits `epics` and `issues` changes only.
- Comments: created by `create_comment` (`src/actions/comments.rs:117-163`, body cap `MAX_BODY_CHARS` 100 000 at `:16`); hard-deleted with their replies (`src/http/handlers/comments.rs:79-84`); never edited.
- Files: owners `issue_id` and `comment_id` (`0001_01_01_000015_create_files_table.rs:8-17`). A file stays when its owner names it or another live issue description names it (`is_named_by_another_issue`, `src/actions/files.rs:126-130`, a leading-wildcard `LIKE`); `is_claimable_by` (`:148-155`), `claim_body_files` (`:157-184`), `delete_orphan_reference` (`:253-285`, marks a file deleted only when `issue_id` and `comment_id` are null), `mark_unclaimed_files` (`:287-303`), `purge_deleted_files` after 1 day (`:305-327`). The file delete handler emits `issues` / `comments` changes for the owner (`src/http/handlers/files.rs:163-175`).
- MCP: `src/http/mcp/mod.rs` composes routers in `Denrei::new` (`:242`, `issue_router + epic_router + relation_router + memory_router` after the rename); `Caller` carries `workspace_id` (`:118`); `pick` lists valid names on a miss (`:180`); `clearable` reads `CLEAR` = `"none"` as a clear (`:36`, `:146`); validation errors become tool errors (`:81-85`); read-only keys see and call only `read_only_hint` tools (`list_tools` and `call_tool`, `:255-289`). Markdown writers: `issue_create`, `issue_update`, `comment_create` (`mcp/issues.rs:303`, `:337`, `:364`), `epic_create`, `epic_update` (`mcp/epics.rs:108`, `:134`); tests in `tests/mcp.rs`, `tests/mcp_epics.rs`, `tests/common/mcp.rs`.
- Live sync: `record_change` last in the transaction (`src/sync.rs:59-80`); `hub::load` sends `None` data for a model without an arm (`src/hub.rs:147-148,194`). `useLiveFetch(slug, model, scope, fn)` invalidates on any change of one model (`ui/src/lib/live/index.ts:92-108`); `liveSync.register` takes one model (`ui/src/lib/live/sync.ts:49`). `createSaveQueue` runs whole-value saves in order (`ui/src/lib/live/save-queue.ts:1-12`).
- HTTP client: `api()` (`ui/src/lib/api.ts:30-48`) has no `keepalive` and awaits `getToken` before `fetch`; `toApiError` (`:19-25`) keeps only `message` and `errors`, so a 409 body is lost; `ApiError` (`packages/kit/src/lib/api-error.ts`) has `status`, `message`, `fields`.
- Access: any active member through `active_membership` (`src/http/handlers/workspaces.rs:120`); writers take `lock_workspace` (`src/actions/members.rs:115-122`); managers are owner/admin (`src/models/workspace_member.rs:24-29`). Read-only keys pass every `GET` (`src/http/principal.rs:109-110`). No Inbox backend, no project membership, no presence.
- UI shell: primary links Inbox, My issues, Views (`ui/src/layouts/sidebar-nav.tsx:7-11`), rendered by `WorkspaceNav` (`ui/src/layouts/Sidebar.tsx:69-83`) with projects as children (`ui/src/routes/$workspace/route.tsx:69-76`). ⌘K lists commands only (`ui/src/overlays/CommandMenu.tsx:30-74`); overlays are `"command" | "shortcuts" | "createIssue"` (`ui/src/commands/overlay-store.ts:4`); used hotkeys: G S, G M, Mod+K, Mod+Shift+L, ?, I, C (`ui/src/commands/registry.ts`). N and F2 are free. A feature is imported only through its `index.ts` (`ui/src/feature-boundaries.test.ts:96-106`); `features/issues/index.ts` exports no link pieces yet.
- Prototype (`../tasktracker/ui/src/features/pages`): `PageView.tsx` (header 155-230, trashed state 232-262, aside 402-475), `PageDocument.tsx` (title 63-90, `IconPicker` 97-155), `aside.tsx` (`OutlineMinimap` 18-66), `actions.tsx` (menu and undo toast 24-65), `LinkedFrom.tsx` (`LinkedItem` 9-21), `GoToPage.tsx`, `PagesHome.tsx` (header 59-79, empty 86-91), `PageListRow.tsx`; trash rows in `features/trash/TrashRow.tsx`; epic aside pages in `features/epics/EpicDetail.tsx:571-603`.
- Built, uncommitted, on `main` (checked 2026-12-09): P.1–P.6, L.1, L.3. What the 2026-12-09 decisions touch there: `index_page` inserts title `'Index'` (`src/actions/pages.rs:262-266`); `PAGE_ICONS` (`:24-27`) and `ensure_icon` "Pick an icon from the list." (`:232-238`); `tests/pages.rs` (`PAGE_ICONS` import `:11`, "Index" `:146,163`, icon tests `:566-600`) and `tests/pages_api.rs` (`PAGE_ICONS` `:9,439`, "Index" `:78,103`, `🍕` rejected `:421,444`); the kit `EmojiPicker` with an `options` list (`packages/kit/src/components/app/emoji-picker.tsx:6-12`). Migration `000027` checks only `char_length(icon) between 1 and 16` (`pages_icon_check`). No built file builds a page URL: `pages-data.ts` holds API paths only, and no page route exists.

This plan adds: tables `pages`, `page_favorites`, `epic_pages`, `links` and `files.page_id`; page, link and favorite actions, handlers and jobs; a link-target resolver by id; MCP page tools and title resolution; async `[[` suggestions and a struck chip in the editor; `OutlineMinimap` and the full-set `EmojiPicker` in the kit; `<slug>-<id>` page URLs (`ui/src/lib/page-path.ts`); `keepalive` and an error body in `api()`; a model list in `useLiveFetch`; `features/pages`; the Wiki and Favorites in the sidebar; Go to page in ⌘K; Pages on the epic page; chips in epic descriptions.

## Glossary (approved by the user 2026-12-09; to `GLOSSARY.md` in P.1)

- **Page**: A markdown document in a project or in the Wiki, with a title and an optional emoji icon. Pages are flat: they link to each other, never nest. Every member and agent can read and edit every page. A trashed page is deleted after 30 days. _Avoid_: doc, document, note
- **Wiki**: The pages of the workspace that belong to no project.
- **Home**: Where a page lives: one project or the Wiki. Moving a page changes its home and nothing else.
- **Index page**: The page a home opens with. Each home has exactly one; it cannot be trashed or moved.
- **Link**: A `[[kind:id]]` token in a page, issue description or comment that points at a page, issue or epic and shows as a chip. Not a Relation. _Avoid_: wikilink, backlink (say "Linked from")
- Edit: **Relation** keeps `_Avoid_: link`; **Workspace** adds "and its Wiki"; **File** becomes "on an issue, a comment or a page".

## Schema (approved by the user 2026-12-09)

```text
pages                                          migration <next>_create_pages_tables.rs
  id uuid pk
  workspace_id uuid not null                   references workspaces (id) on delete cascade
  project_id uuid null                         -- null = the Wiki
  is_index boolean not null default false
  title text not null                          check (char_length(title) between 1 and 255)
  icon text null                               check (char_length(icon) between 1 and 16)
  body text not null default ''                check (char_length(body) <= 100000)
  version integer not null default 1           check (version >= 1)
  discardable boolean not null default false
  author_id uuid not null                      references users (id)
  deleted_at timestamptz null
  created_at timestamptz not null
  updated_at timestamptz not null
  foreign key (workspace_id, project_id) references projects (workspace_id, id) on delete cascade
  check (not is_index or (deleted_at is null and not discardable))
  unique index pages_index_page_unique on (workspace_id, project_id) nulls not distinct where is_index
  index pages_home_index on (workspace_id, project_id, updated_at desc) where deleted_at is null
  index pages_deleted_at_index on (deleted_at) where deleted_at is not null
  index pages_discardable_index on (created_at) where discardable
  index pages_search_index using gin ((setweight(to_tsvector('simple', title), 'A') || setweight(to_tsvector('simple', body), 'B')))

page_favorites
  user_id uuid not null                        references users (id) on delete cascade
  page_id uuid not null                        references pages (id) on delete cascade
  workspace_id uuid not null                   references workspaces (id) on delete cascade
  created_at timestamptz not null              -- starred order
  primary key (user_id, page_id)

epic_pages
  epic_id uuid not null                        references epics (id) on delete cascade
  page_id uuid not null                        references pages (id) on delete cascade
  workspace_id uuid not null                   references workspaces (id) on delete cascade
  created_at timestamptz not null              -- order added
  primary key (epic_id, page_id)
  index epic_pages_page_id_index on (page_id)

files (alter)
  page_id uuid null                            references pages (id) on delete set null
  index files_page_id_index on (page_id) where page_id is not null

links                                          migration <next>_create_links_table.rs (+ backfill)
  workspace_id uuid not null                   references workspaces (id) on delete cascade
  source_page_id uuid null                     references pages (id) on delete cascade
  source_issue_id uuid null                    references issues (id) on delete cascade
  source_comment_id uuid null                  references comments (id) on delete cascade
  target_page_id uuid null                     references pages (id) on delete cascade
  target_issue_id uuid null                    references issues (id) on delete cascade
  check (num_nonnulls(source_page_id, source_issue_id, source_comment_id) = 1)
  check (num_nonnulls(target_page_id, target_issue_id) = 1)
  partial index on each of the five id columns (where <column> is not null)
```

Why each part exists:

- `workspace_id` on every table scopes every query; the composite key keeps a page's project in its workspace (as `epics`, `0001_01_01_000024_create_epics_table.rs:67-70`). Wiki rows have `project_id` null, which the key does not check.
- `is_index` plus the partial unique index: one index page per home, the Wiki included (`nulls not distinct`). The check stops trashing or discarding it.
- `icon` holds one emoji; the check caps it at 16 code points, above the longest emoji (10); the action checks that it is one emoji (`is_one_emoji`, "Decided").
- `version` is bumped only by a body change. `discardable` is true for a page created blank from the app and false after its first change.
- `author_id` drives the aside's author (named as `comments.author_id`). No `updated_by`: History records editors.
- `deleted_at` is the trash (same word as `issues.deleted_at`). The search index is an expression index, so the model has no generated column; queries repeat the same expression.
- `links` rows are replaced per source on every body save; cascades drop them with their source or target. No primary key: rows are only inserted by source and read by target. A target outside the workspace is never inserted.
- Not added: `parent_id`, `sort_order` (flat), `deleted_by`, `updated_by`, a `page_versions` table (History epic), epic targets in `links` (no epic backlinks), a project `features` column.

The `links` migration backfills issue descriptions and comments with the `mentions.rs:11` rules, so "Mentioned in" does not regress. `database/backfills/links.sql` strips fenced and inline code, then extracts candidates first and joins second: `[[issue:<id>]]` tokens matched as text against `issues.id::text` of the workspace, and plain keys by `regexp_matches(text, '(?:^|[^A-Za-z0-9-])([A-Z][A-Z0-9]{1,4})-([0-9]+)(?=$|[^A-Za-z0-9-])', 'g')` joined to `projects (workspace_id, key)` and `issues (project_id, number)`; self links skipped, distinct targets, at most `LINKS_PER_BODY` per source. Key shape from `docs/spec/domain-model.md:72`.

## Architecture

```text
 browser                                            Denrei host
┌──────────────────────────────────┐              ┌───────────────────────────────────────────────────┐
│ Page screen ─ GET page?known_version ────────────► handlers/pages.rs ─► actions/pages.rs           │
│   editor commit ─ PATCH body+base_version ───────►   update_page: lock_workspace, version check,     │
│   ◄─ 200 page │ 409 {message, version, body} ───    claim_page_files, write_links, record_change   │
│ Index / All pages ─ GET pages?project_id&trashed ►   page_summaries (≤ 1000)                        │
│ [[ picker, Go to page ─ GET link-targets/search ─►   search_pages (full-text) + epics by title      │
│ chips (pages, issues, epics) ─ GET link-targets?ids► link_targets(ids) (≤ 200)                     │
│ Linked from, Mentioned in ─ GET ─────────────────► actions/links.rs (links index)                  │
│                                                  │ update_issue / create_issue / create_comment     │
│                                                  │   also write_links                                │
│ every reader: useLiveFetch([models], …) ◄────────── NOTIFY "pages"/"page_favorites"/"epic_pages"    │
└──────────────────────────────────┘              │ MCP page_* ─► the same actions; resolve_page_titles│
                                                  │ jobs: purge_trashed_pages daily, discard_blank_pages hourly │
                                                  └───────────────────────────────────────────────────┘
```

How the pieces connect:

- Every page write runs in `db::transaction` → `lock_workspace` → find the page in the workspace or 404 → write → `claim_page_files` and `write_links(LinkSource::Page)` when the body changed → `record_change` with `Change { model: "pages", id, action }` last.
- `update_issue` (when `is_description_changed`, `src/actions/issues.rs:659`), `create_issue` (`:558`) and `create_comment` (`src/actions/comments.rs:154`) call `write_links` beside their file claims. Delete and purge need nothing: the foreign keys cascade.
- `write_links(workspace_id, source, text)` is one SQL statement with the backfill's extraction (code stripped, candidates first): delete the source's rows, then insert distinct targets: `[[page:<id>]]` joined to live-or-trashed `pages` of the workspace, `[[issue:<id>]]` and plain keys joined to `issues` of the workspace; self links skipped; at most `LINKS_PER_BODY`. Ids are matched as text (`p.id::text = m[1]`), so a malformed id never raises a cast error.
- `linked_from(page)` and `mentioned_in(issue)` read `links` by target, map a comment source to its issue, keep live sources only, dedupe, newest first, cap `LINKED_FROM_RESULTS`.
- Chips never ride on a page or issue payload. `useLinkChips(workspace, home, texts)` collects the `[[page:<id>]]` and `[[epic:<id>]]` ids of the markdown it is given (page body; issue description plus comment bodies; epic description), sorts and dedupes them, keeps the first `LINKS_PER_BODY`, and runs one `useLiveFetch(["pages", "epics"], ids.join(","))` on `GET link-targets?ids=<csv>`. `link_targets(workspace_id, ids)` answers the live and trashed pages and the epics of the workspace among those ids. A new chip is fresh after the editor commits; the hook keeps the previous answer while the next loads.
- Reads are `useLiveFetch` queries that refetch on their models' changes; `useLiveFetch` takes one model or a list (`liveSync.register` once per model). No `hub::load` arm and no collection for pages: a change frame carries only the model and id (`hub.rs:147-148`).
- The open page keeps `{ body, version }` as loaded into the editor. A save sends `base_version` = that version through `createSaveQueue`; success writes the `PATCH` answer into the page query and moves the version. The page query sends `known_version` = the cached version; when it equals the stored version the answer has `body: null` and the cached body stays, so the saving tab never downloads its own body again. A refetched newer page replaces the editor value only while the editor is not focused and no save is in flight; otherwise the next save conflicts and shows the banner.
- MCP tools call the same actions; `resolve_page_titles` runs on every markdown argument before validation.

### Decided

- **URLs.** A page lives at `/$workspace/pages/$page_ref`, where `page_ref` is `<slug>-<page_id>`, or `<page_id>` alone when the slug is empty. Only the id finds the page, so a move or a rename keeps every link working. Homes: `/$workspace/wiki` (index page) and `/$workspace/wiki/all`; `/$workspace/projects/$key/pages` (the existing section route) and `/$workspace/projects/$key/pages/all`. The trash is `…/all?trashed=1`; there is no trash route.
  - **Slug** = `slugify(title)` (`ui/src/lib/slug.ts:3`, reused as is): NFKD, combining marks and `'` dropped, lowercase, every run outside `a-z0-9` becomes one `-`, cut to `MAX_SLUG_LENGTH` 48, no `-` at either end. Non-Latin letters drop out: "Café: Q3 plan" → `cafe-q3-plan`; "Планы на Q3" → `q3`; "Планы" → empty (the URL is `/pages/<page_id>`).
  - **Parse.** `pageIdFromRef(page_ref)`: the last `PAGE_ID_CHARS` (36) chars, when they are a UUID and are either the whole ref or follow a `-`; otherwise `undefined`, and the screen shows `NotFoundState` without a request. The slug part is never read.
  - **Stale slug.** Any slug is accepted. When the loaded page's canonical link differs from the address (an old slug, a rename, a link to an index page), `PageScreen` navigates to it with `replace: true`: no history entry, no remount, so the editor keeps focus and the unmount discard does not fire. The server never sees a slug: the API, `known_version` and MCP stay id-only.
  - **Index pages** are canonical at their home URL: `/$workspace/wiki`, `/$workspace/projects/$key/pages`. `pageLink` returns that URL for a summary with `is_index`; a chip (a `LinkTarget` has no `is_index`) opens `/pages/<ref>`, and `PageScreen` then replaces it with the home URL.
  - **Tokens** stay `[[page:<page_id>]]`; a slug never enters a body. MCP `page` params take the id (the tool description says it is the last 36 chars of a page URL).
- **Index page is created on first read** by `index_page`: find it without a lock; on a miss, open a transaction, `lock_workspace`, `INSERT … ON CONFLICT (workspace_id, project_id) WHERE is_index DO NOTHING` (title "Overview", empty body, `author_id` = the reader), `record_change(pages, Insert)` only if a row was inserted, then find again. Opening an existing index page writes nothing and takes no lock. A read-only key's first `GET` may create the empty index page; accepted: it holds no content and the next reader would create the same row. No backfill and no hook in project or workspace creation.
- **Discard.** `POST …/pages/{id}/discard` deletes only when `discardable`, `author_id` = caller, title "Untitled", body "", no icon. The page screen calls it on unmount and on `pagehide` when the loaded page still has that shape. On `pagehide` it calls `api()` with `keepalive: true` and a token getter that returns the token `usePageActions` cached from its last call, so nothing awaits the network; best effort: under Clerk the cached token may have expired, and `discard_blank_pages` hourly deletes `discardable` pages older than `BLANK_PAGE_MAX_AGE_HOURS`. The job may delete a blank page that is still open and untouched for an hour; accepted: it holds nothing, and its first save then answers 404 and the screen shows the not-found state. Any successful `PATCH` clears `discardable`. MCP creates with `discardable` false.
- **Version.** A `PATCH` with `body` needs `base_version` (422 without it). A stale `base_version` answers 409 `PageConflict` with the current `version` and `body`; nothing is written. An unchanged body writes nothing and keeps the version; only a changed body bumps it. Title, icon and move need no version: a stale title-only or icon-only `PATCH` is last-write-wins, accepted because both are one short field the other tab sees at once.
- **Move.** `PATCH project_id` checks the project with `find_project(workspace_id, id)` and answers 422 on `project_id` when it is missing, so the composite foreign key never turns into a 500. The same check runs in `create_page`.
- **Icons.** The picker offers the full emoji set with search; the server accepts any one emoji. `ensure_icon` (`create_page`, `update_page`, and so MCP) calls `is_one_emoji` ("Rust types"); a miss is 422 on `icon`: "Pick one emoji." The rule: (1) the first char starts an emoji: `©`, `®`, `‼`, `⁉`, U+2122–U+2BFF, `〰`, `〽`, `㊗`, `㊙`, U+1F000–U+1FAFF, or `#`, `*`, `0`–`9` only when the icon ends with the keycap U+20E3; (2) at most `ICON_MAX_CHARS` (16) code points, the same cap as `pages_icon_check`; (3) exactly one extended grapheme cluster (`unicode-segmentation`, OQ-2). Rule 1 rejects letters, digits, spaces and bidi or zero-width controls as the first char; rule 3 rejects two emoji or an emoji followed by text. Ceiling: a few non-emoji symbols of those blocks pass (`→`, `★`, `⌘`); they are one harmless glyph, and the picker never offers them. Emoji newer than a reader's system font show as a box; accepted.
  - **Migration.** None. `pages_icon_check` (`char_length(icon) between 1 and 16`) already holds every emoji (longest 10 code points), and Postgres cannot count grapheme clusters, so the database keeps the length cap and the action keeps the shape. Had the check needed a change: a new migration, not an edit of `000027`, because dev has already run `000027` and an edited migration never reruns there; editing in place would leave dev and a fresh database with different checks.
  - **Data** ships with the app: the kit lazy-imports `emojibase-data/en/data.json` and `en/messages.json` as code-split chunks (about 100 KB gzip) on the first open of a picker, and passes them to frimousse through `resolveEmojiData`; nothing is fetched from a CDN, so self-hosted installs work offline. The mapping ports frimousse's own (groups except `component`, entries with a `group`, `label`, `tags`, `version`) and keeps `version <= MAX_EMOJI_VERSION` (15) to limit boxes on older systems. No skin-tone selector.
- **Save timing** reuses the editor's 1 s idle commit and blur (`editor-impl.tsx:13,122`), within the user's "~1.5 s"; no new editor prop.
- **Trash.** `DELETE` moves to the trash (sets `deleted_at`), `POST …/restore` clears it, `DELETE …/forever` deletes a trashed page now. `purge_trashed_pages` mirrors `purge_deleted_issues` (`issues.rs:456-495`): per workspace, `lock_workspace`, delete pages trashed longer than `TRASHED_PAGE_RETENTION_DAYS`, emit `pages` `Delete` changes. Foreign keys drop links, favorites and epic attachments and set `files.page_id` null, so `mark_unclaimed_files` then `purge_deleted_files` delete the files (≤ 2 days later). Writes to a trashed page answer 422 "This page is in the trash."
- **Files.** `claim_page_files` mirrors `claim_body_files` with `page_id`. `is_claimable_by`, `mark_unclaimed_files` and the file update in `delete_orphan_reference` (`files.rs:269-279`) also require `page_id is null`. The file delete handler (`src/http/handlers/files.rs:163-175`) also emits a `pages` `Update` change for `file.page_id`. `is_named_by_another_issue` becomes `is_named_by_another_body`: one more `EXISTS` over live page bodies with the same leading-wildcard `LIKE`. Its cost is measured in P.3 (EXPLAIN ANALYZE of `mark_unclaimed_files` on 10 000 pages of 20 KB on a dev database, recorded on the bead); ceiling: a sequential scan of page bodies per unclaimed file, hourly; upgrade path: look the file up through a body-files index.
- **Search.** `search_pages` keeps at most `SEARCH_TERMS` letter-or-digit words (split on `!char::is_alphanumeric`) of at least `SEARCH_MIN_WORD_CHARS` chars from the first `SEARCH_QUERY_CHARS` chars (`relations.rs:18`, made `pub`), joins them as `w1:* & w2:*`, and binds that to `to_tsquery('simple', …)`. It ranks only a window: the newest `SEARCH_RANK_WINDOW` matches by `updated_at`, then `ts_rank` (title weight A) over those, then `updated_at`; live pages only; cap `PAGE_SEARCH_RESULTS`. A query with no word left (empty, or one character) returns the newest edited live pages. `'simple'` because pages may be in any language; prefix match covers partial words. An optional home filter serves MCP.

  ```sql
  WITH hits AS (
    SELECT p.*, h.home FROM pages p … WHERE p.workspace_id = $1 AND p.deleted_at IS NULL [AND home filter]
      AND (setweight(to_tsvector('simple', p.title), 'A') || setweight(to_tsvector('simple', p.body), 'B')) @@ to_tsquery('simple', $2)
    ORDER BY p.updated_at DESC LIMIT 200)                 -- SEARCH_RANK_WINDOW
  SELECT … FROM hits ORDER BY ts_rank(<same expression>, to_tsquery('simple', $2)) DESC, updated_at DESC LIMIT 20
  ```
- **`[[` suggestions** use `GET link-targets/search?q=`: up to `PAGE_SUGGESTIONS` pages by `search_pages`, then up to `EPIC_SUGGESTIONS` epics of the workspace by `title ILIKE contains_pattern(q)` (`relations.rs:81`). They work in page bodies, issue descriptions, comments and epic descriptions. The source waits `SEARCH_DEBOUNCE_MS` after the last keystroke and drops a stale answer (a newer call has started); Go to page does the same. Picking inserts `[[page:<id>]]` or `[[epic:<id>]]`.
- **Chips.** Kinds `page` and `epic` read the `useLinkChips` answer: same home → title; Wiki → "Wiki / Title"; other project → "KEY / Title"; trashed → `ReferenceChip struck`; an id the latest answered request covered but did not return → `ReferenceChip missing` "Deleted page" (or "Deleted epic"); an id not covered yet → a plain `ReferenceChip` labelled "Page" or "Epic". Clicking a page chip opens the page. `user` and `issue` chips keep `useReferenceChips`. Epic descriptions (`EpicMain`) get the `[[` source and these chips, as `IssueMain` does; create dialogs stay as they are. Epics are not link sources: a page linked from an epic description shows no Linked from entry for it (OQ-1).
- **Freshness cost.** A page save makes each tab refetch the readers registered on `pages`: on a page screen the page (no body when the version is known), the list (≤ 1000 summaries), chips and Linked from; in every tab of the workspace, page screen or not, the sidebar Favorites. About five indexed queries per page tab and one per other tab, per save, at most one save a second per editor. Linked from and Mentioned in also refetch on `issues` and `comments`. Ceiling: large workspaces with many open tabs; upgrade path: a `hub::load` arm and a summaries collection.
- **Lists.** All pages reads at most `PAGES_PER_LIST` rows, virtualized like `IssueList.tsx:131`, per the list-filters pattern: a `SearchField` filters the loaded summaries by title on the client (`useDeferredValue`), and a Filters popover holds one `Switch` "Trashed" that sets `?trashed=1` (`parsePagesSearch`). No match shows `EmptyState` with "Clear filters". Older pages are found by search and links. `page_summaries` uses two query shapes, `project_id = $2` and `project_id IS NULL`, so both hit `pages_home_index`.
- **Favorites** list live pages only, starred order. Trashing hides the row; purge removes it.
- **Epic pages.** Any active member attaches any page of the workspace to an epic of a project; trashed pages stay listed, muted. Attachments emit `epic_pages` (id = epic); `delete_epic` also emits `epic_pages` for the epic. `page_detail` reads the page's epics from `epic_pages` from P.2 on (`PageDetail.epics`, empty until E.1 adds attach).
- **Title resolution (MCP)**, in every markdown write tool, epics included. `resolve_page_titles` skips fenced and inline code, collects every `[[page:<text>]]` whose text is not a UUID (at most `LINKS_PER_BODY`; more → 422 on the field), and resolves them in one query `lower(title) = ANY($2)` over live pages of the workspace: one page per title → `[[page:<id>]]`; none or several → 422 on the field: "No single page is titled '<text>'. Candidates: <title> (<home>), …" with up to `TITLE_CANDIDATES` candidates by `search_pages`. Text with `[`, `]` or a newline, or over 255 chars, is left as is.
- 2026-12-09: a typed [[Title]] resolves to [[page:<id>]] on save when exactly one live page has that title (case-insensitive); otherwise it stays text.
- **Code places.** Shared link UI (`links-data.ts`, `link-chips.tsx`, the `[[` source) lives in `features/issues`, as epic data does, exported through `features/issues/index.ts`; `features/pages` imports `features/issues`; `features/epics` imports `features/pages` (`PagePicker`) and `features/issues`; never the other way.

## Rust types

```rust
// src/models/page.rs: `#[model] pub struct Page` with the 13 `pages` columns, one to one; `body` is `#[default]`.
// src/models/file.rs: File gains `pub page_id: Option<Uuid>,`

// src/actions/relations.rs: `pub const SEARCH_QUERY_CHARS` (was private)

// src/actions/pages.rs
const TRASHED_PAGE_RETENTION_DAYS: i64 = 30;
const BLANK_PAGE_MAX_AGE_HOURS: i64 = 1;
const PAGES_PER_LIST: i64 = 1000;
const PAGE_SEARCH_RESULTS: i64 = 20;
const SEARCH_TERMS: usize = 8;
const SEARCH_MIN_WORD_CHARS: usize = 2;
const SEARCH_RANK_WINDOW: i64 = 200;
const ICON_MAX_CHARS: usize = 16;                              // P.12; PAGE_ICONS is deleted
const COMBINING_KEYCAP: char = '\u{20E3}';

// use unicode_segmentation::UnicodeSegmentation;  (P.12, OQ-2)
fn is_one_emoji(icon: &str) -> bool {
    let Some(first) = icon.chars().next() else { return false };
    let starts_an_emoji = match first {
        '#' | '*' | '0'..='9' => icon.ends_with(COMBINING_KEYCAP),
        '\u{A9}' | '\u{AE}' | '\u{203C}' | '\u{2049}' | '\u{3030}' | '\u{303D}' | '\u{3297}' | '\u{3299}' => true,
        '\u{2122}'..='\u{2BFF}' | '\u{1F000}'..='\u{1FAFF}' => true,
        _ => false,
    };

    starts_an_emoji && icon.chars().count() <= ICON_MAX_CHARS && icon.graphemes(true).count() == 1
}
// ensure_icon: `icon.is_some_and(|icon| !is_one_emoji(icon))` → InvalidInput on "icon": "Pick one emoji."
// index_page: the INSERT's title literal 'Index' becomes 'Overview' (P.12)

#[derive(db::FromRow, Serialize)]
pub struct PageSummary { page_id: Uuid, project_id: Option<Uuid>, home: String /* project key or "wiki" */, is_index: bool,
    title: String, icon: Option<String>, version: i32, author_id: Uuid, created_at: Timestamp, updated_at: Timestamp,
    deleted_at: Option<Timestamp> }

#[derive(db::FromRow, Serialize)]
pub struct PageEpic { epic_id: Uuid, project_id: Uuid, home: String, title: String, hue: Hue }

#[derive(Serialize)]
pub struct PageDetail {
    #[serde(flatten)]
    page: PageSummary,
    body: Option<String>,        // None when the caller's known_version is the stored version
    discardable: bool,
    epics: Vec<PageEpic>,
}

#[derive(Serialize)]
pub struct PageConflict { message: &'static str, version: i32, body: String } // message "This page changed since you opened it."

#[laravel::input]
#[validate(authenticated)]
pub struct NewPage {
    pub project_id: Option<Uuid>,            // null = the Wiki
    #[validate(max_length(255))]
    pub title: Option<String>,               // missing = "Untitled"
    #[validate(max_length(100000))]
    pub body: Option<String>,
    pub icon: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct PageChange {
    #[validate(required, max_length(255))]
    pub title: Sometimes<String>,
    pub icon: Sometimes<Option<String>>,
    #[validate(max_length(100000))]
    pub body: Sometimes<String>,
    pub base_version: Option<i32>,           // required when body is present
    pub project_id: Sometimes<Option<Uuid>>, // move; null = the Wiki
}

pub enum PageWrite { Saved(Page), Conflict(Page) }

pub async fn find_page(workspace_id: Uuid, page_id: Uuid) -> laravel::Result<Option<Page>>;
pub async fn page_summaries(workspace_id: Uuid, project_id: Option<Uuid>, trashed: bool) -> laravel::Result<Vec<PageSummary>>;
pub async fn page_detail(workspace_id: Uuid, page: &Page, known_version: Option<i32>) -> laravel::Result<PageDetail>;
pub async fn index_page(workspace_id: Uuid, user_id: Uuid, project_id: Option<Uuid>) -> laravel::Result<Page>;
pub async fn create_page(workspace_id: Uuid, user_id: Uuid, input: NewPage, discardable: bool) -> laravel::Result<Page>;
pub async fn update_page(workspace_id: Uuid, user_id: Uuid, page_id: Uuid, change: PageChange) -> laravel::Result<PageWrite>;
pub async fn trash_page(workspace_id: Uuid, page_id: Uuid) -> laravel::Result<()>;
pub async fn restore_page(workspace_id: Uuid, page_id: Uuid) -> laravel::Result<Page>;
pub async fn delete_page_forever(workspace_id: Uuid, page_id: Uuid) -> laravel::Result<()>;
pub async fn discard_page(workspace_id: Uuid, user_id: Uuid, page_id: Uuid) -> laravel::Result<()>;
pub async fn purge_trashed_pages() -> laravel::Result<()>;   // daily, console/mod.rs
pub async fn discard_blank_pages() -> laravel::Result<()>;   // hourly, console/mod.rs
pub async fn search_pages(workspace_id: Uuid, query: &str, home: Option<Option<Uuid>>) -> laravel::Result<Vec<PageSummary>>;
                                                              // home: None = every home, Some(None) = the Wiki
pub async fn favorite_pages(workspace_id: Uuid, user_id: Uuid) -> laravel::Result<Vec<PageSummary>>;
pub async fn set_favorite(workspace_id: Uuid, user_id: Uuid, page_id: Uuid, is_favorite: bool) -> laravel::Result<()>;
pub async fn epic_pages(workspace_id: Uuid, epic_id: Uuid) -> laravel::Result<Vec<PageSummary>>;
pub async fn attach_epic_page(workspace_id: Uuid, project_id: Uuid, epic_id: Uuid, page_id: Uuid) -> laravel::Result<()>;
pub async fn detach_epic_page(workspace_id: Uuid, project_id: Uuid, epic_id: Uuid, page_id: Uuid) -> laravel::Result<()>;

// src/actions/files.rs
pub async fn claim_page_files(workspace_id: Uuid, editor_id: Uuid, page: &Page) -> laravel::Result<()>;

// src/actions/links.rs (replaces src/actions/mentions.rs)
pub const LINKS_PER_BODY: usize = 200;
const LINKED_FROM_RESULTS: i64 = 50;
const PAGE_SUGGESTIONS: i64 = 15;
const EPIC_SUGGESTIONS: i64 = 5;
const TITLE_CANDIDATES: usize = 5;

pub enum LinkSource { Page(Uuid), Issue(Uuid), Comment(Uuid) }

#[derive(Serialize)] #[serde(rename_all = "snake_case")]
pub enum LinkKind { Page, Epic }
#[derive(Serialize)] #[serde(rename_all = "snake_case")]
pub enum LinkState { Live, Trashed }

#[derive(Serialize)]
pub struct LinkTarget { id: Uuid, kind: LinkKind, title: String, home: String, state: LinkState }

#[derive(db::FromRow, Serialize)]
pub struct LinkedPage { page_id: Uuid, title: String, icon: Option<String>, home: String }

#[derive(Serialize)]
pub struct LinkedFrom { pages: Vec<LinkedPage>, issues: Vec<LightIssue> }

pub async fn write_links(workspace_id: Uuid, source: LinkSource, text: &str) -> laravel::Result<()>;
pub async fn link_targets(workspace_id: Uuid, ids: &[Uuid]) -> laravel::Result<Vec<LinkTarget>>;
pub async fn search_link_targets(workspace_id: Uuid, query: &str) -> laravel::Result<Vec<LinkTarget>>;
pub async fn linked_from(workspace_id: Uuid, page_id: Uuid) -> laravel::Result<LinkedFrom>;
pub async fn mentioned_in(workspace_id: Uuid, issue_id: Uuid) -> laravel::Result<LinkedFrom>;
pub async fn resolve_page_titles(workspace_id: Uuid, text: &str, field: &str) -> laravel::Result<String>;
```

The `link-targets` handler splits `ids` on `,`, answers 422 on `ids` when one is not a UUID or there are more than `LINKS_PER_BODY`, and calls `link_targets`. MCP `page_get` sends no link targets; an agent reads a linked page with `page_get`.

## API

| Method and path (`/api/workspaces/{slug}/…`) | Result |
|---|---|
| `GET pages?project_id=<id>&trashed=<bool>` (no `project_id` = Wiki) | `PageSummary[]`, live by `updated_at` desc, trashed by `deleted_at` desc, ≤ 1000 |
| `GET pages/index?project_id=<id>&known_version=<n>` | `PageDetail` of the home's index page (created on first read) |
| `POST pages` (`NewPage`) | `201 PageDetail`; 422 on bad input or an unknown project |
| `GET pages/{page_id}?known_version=<n>` | `PageDetail` (trashed pages too, with `deleted_at`); `body` null when `known_version` is current |
| `PATCH pages/{page_id}` (`PageChange`) | `PageDetail` with `body`; `409 PageConflict`; 422 (trashed, bad icon, unknown project, index move, `body` without `base_version`) |
| `DELETE pages/{page_id}` · `POST pages/{page_id}/restore` · `DELETE pages/{page_id}/forever` · `POST pages/{page_id}/discard` | 204 · `PageDetail` · 204 (422 if not trashed) · 204 |
| `PUT` / `DELETE pages/{page_id}/favorite` · `GET favorites` | 204 · `PageSummary[]` |
| `GET pages/{page_id}/linked-from` · `GET projects/{project_id}/issues/{issue_id}/mentioned-in` (new shape) | `LinkedFrom` |
| `GET link-targets?ids=<csv>` (≤ 200 UUIDs) | `LinkTarget[]` of the found pages and epics |
| `GET link-targets/search?q=` · `GET pages/search?q=` | `LinkTarget[]` (≤ 20) · `PageSummary[]` (≤ 20) |
| `GET`/`PUT`/`DELETE projects/{project_id}/epics/{epic_id}/pages[/{page_id}]` | `PageSummary[]` / 204 / 204 |

Every handler: `active_membership` or 404 (`src/http/handlers/epics.rs` pattern), then a find by `workspace_id` and id or 404. Index page: no `DELETE`, no move (422 "The index page cannot be moved or trashed."). An icon that is not one emoji: 422 on `icon` "Pick one emoji.". Changes: `pages` (Insert, Update, Delete) on every page write and on a page file delete, `page_favorites` (id = page) on star, `epic_pages` (id = epic) on attach, detach and epic delete.

## MCP tools (new `src/http/mcp/pages.rs`, `page_router` added to the router sum in `Denrei::new`, `mcp/mod.rs`)

| Tool | Params | Returns |
|---|---|---|
| `page_search` (read) | `query`, `home?` (project key or `wiki`) | `[{ page_id, title, home, version }]` ≤ 20; an empty or one-character query lists the newest edited pages |
| `page_get` (read) | `page` (id) | `{ page: PageSummary, body }` |
| `page_create` | `home` (project key or `wiki`), `title`, `body?`, `icon?` | as `page_get` |
| `page_update` | `page`, `base_version` (required with `body`), `title?`, `body?`, `icon?` (`none` clears, through `clearable`) | as `page_get`; on conflict the error "This page changed since version N." with the current `version` and `body` |
| `page_move` | `page`, `home` | as `page_get` |

`page` is the page id; its description reads "The page id: the last 36 characters of a page URL." `icon` reads "One emoji, or none to clear." `home` "wiki" is lowercase; project keys are uppercase (`domain-model.md:72`), so they never collide. `issue_create`, `issue_update` (description), `comment_create` (body), `epic_create`, `epic_update` (description), `page_create` and `page_update` (body) pass their markdown through `resolve_page_titles` first.

## UI

### Library first

| Piece | Verdict | Where | Port from |
|---|---|---|---|
| `OutlineMinimap` | New | `packages/kit/src/components/app/outline.tsx` + stories | `aside.tsx:18-66`; `TocHeading` becomes `{ id, level: 1 \| 2 \| 3, text }` |
| `EmojiPicker` | Built in P.5 with an `options` list; P.13 rebuilds it on the full set | `packages/kit/src/components/app/emoji-picker.tsx`, `emoji-data.ts` + stories | trigger and popover from `PageDocument.tsx:97-155` (`IconPicker`); grid, search and keyboard from frimousse parts (`Root`, `Search`, `Viewport`, `Loading`, `Empty`, `List`) inside the kit `Popover`, styled with tokens; labels as props |
| `ReferenceChip` | Extend | `struck?: boolean` (muted, struck, keeps its icon) | existing |
| `ReferenceSource` | Extend | `search` may return a `Promise`; `allowSpaces?: boolean` passed to `suggestion` | `reference-node.tsx:86-95`, `suggestions.ts:12-18` |
| `ApiError` | Extend | `readonly body: unknown` (the parsed error body), `packages/kit/src/lib/api-error.ts` | existing |
| `ListRow`, `List`, `PropGroup`, `PropRow`, `PickerPopover`, `PickerList`, `RowMenu`, `ConfirmDialog`, `EmptyState`, `Breadcrumb`, `ViewHeader`, `SplitView`, `NotFoundState`, `Button`, `HueDot`, `toast`, `Command*`, `Dialog`, `SearchField`, `Popover`, `Switch` | Reuse | kit | — |

App pieces:

| Piece | Where | Port from |
|---|---|---|
| `links-data.ts` (`LinkTarget`, `LinkedFrom`, `useLinkSearchSource`), `link-chips.tsx` (`useLinkChips`), both exported from `features/issues/index.ts` | `ui/src/features/issues/` | `issue-references.tsx:77-115` pattern |
| `MentionedIn` | extend: page rows after issue rows | existing |
| `api()` options, `useLiveFetch` model list | `ui/src/lib/api.ts`, `ui/src/lib/live/index.ts` | existing |
| `pages-data.ts` (hooks below), `pages-search.ts` (`PagesSearch`, `parsePagesSearch`) | `ui/src/features/pages/` | `issues-data.ts`, `createSaveQueue`; `view-search.ts` |
| `PageDocument` (icon, title, editor, conflict banner) | block | `PageDocument.tsx:63-90`; editor = `DocumentEditor` with `upload`, `resolveFile`, the three reference sources |
| `PageAside` (Properties: Created, Edited, author; Epics; Linked from) | block | `PageView.tsx:402-475`, `LinkedFrom.tsx:9-21` items as `PropRow`s |
| `PageList` (search, `PageFilters`, rows, empty, no match, trash rows with Restore and Delete forever) | block | `PageListRow.tsx` (icon, title, edited time), `TrashRow.tsx`; filters from `FactFilters.tsx` / `DisplayOptions.tsx` |
| `HomeHeader`, `PageMenu` (Rename, Move to…, Copy link, Move to trash), `MoveToPicker`, `PagePicker`, `GoToPageDialog`, `FavoritePages` | blocks | `PagesHome.tsx:59-79`, `actions.tsx:24-65`, `GoToPage.tsx` |
| `PageScreen`, `HomeIndex`, `HomePages` | containers | `PageView.tsx` |
| `EpicPages` | block in `ui/src/features/epics/` | `EpicDetail.tsx:571-603`, title "Pages", "+" opens `PagePicker` |

Routes (new files): `ui/src/routes/$workspace/pages.$page_ref.tsx`, `wiki.index.tsx`, `wiki.all.tsx`, `projects.$key.pages.all.tsx` (both `all` routes set `validateSearch: parsePagesSearch`); `wiki.index.tsx`, not `wiki.tsx`, because `wiki.tsx` beside `wiki.all.tsx` would become a layout route. `projects.$key.$section.tsx:85-93` renders `HomeIndex` for `pages`. Sidebar: `{ to: "/$workspace/wiki", label: "Wiki", icon: BookOpen }` in `sidebar-nav.tsx:7-11`; `FavoritePages` (heading "Favorites", hidden when empty) in `route.tsx:69-76` before the projects. ⌘K: commands `go-page` ("Go to page…", opens overlay `"goToPage"`), `new-page` (N, pages screens), `rename-page` (F2, page screen: focuses and selects the title), `copy-page-link` (page screen: copies the canonical URL, `new URL(router.buildLocation(pageLink(workspace, page)).href, location.origin).href`, with `copyToClipboard`). Every link to a page goes through `pageLink` when it holds a `PageSummaryData` (lists, Favorites, Go to page, epic pages) and through `pageRef` when it holds a `LinkTarget` (chips). No counters anywhere; menu items are text only.

```ts
// ui/src/lib/api.ts
export type ApiOptions = { keepalive?: boolean }
export async function api<T>(method: ApiMethod, path: string, body?: unknown, getToken?: TokenGetter, options?: ApiOptions): Promise<T>
// toApiError passes the parsed body to ApiError.body

// ui/src/lib/live/index.ts
export function useLiveFetch<T>(slug: string, model: string | readonly string[], scope: string | undefined,
    queryFn: () => Promise<T>, options?: { keepPrevious?: boolean })   // keepPrevious → placeholderData: keepPreviousData

// ui/src/features/issues/links-data.ts
export type LinkKind = "page" | "epic"
export type LinkState = "live" | "trashed"
export type LinkTarget = { id: string; kind: LinkKind; title: string; home: string; state: LinkState }
export type LinkedPage = { page_id: string; title: string; icon: string | null; home: string }
export type LinkedFrom = { pages: LinkedPage[]; issues: RelatedIssue[] }   // RelatedIssue mirrors LightIssue (relations-data.ts:13-21)
export const SEARCH_DEBOUNCE_MS = 150
export function useLinkSearchSource(workspace: string): ReferenceSource   // trigger "[[", allowSpaces, async, debounced

// ui/src/features/issues/link-chips.tsx
export const LINKS_PER_BODY = 200
export function useLinkChips(workspace: string, home: string, texts: readonly string[]): (reference: Reference) => ReactNode | undefined

// ui/src/lib/page-path.ts (P.8; app lib, so features/issues chips use it too)
const PAGE_ID_CHARS = 36
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export type PageLinkTarget = { page_id: string; title: string; home: string; is_index: boolean }   // structural: lib never imports a feature
export function pageRef(title: string, page_id: string): string        // slugify(title) ? `${slug}-${page_id}` : page_id
export function pageIdFromRef(page_ref: string): string | undefined    // the 36-char tail when UUID_PATTERN matches and it is the whole ref or follows "-"
export function pageLink(workspace: string, page: PageLinkTarget)      // linkOptions of the canonical route:
//   is_index && home === "wiki" → { to: "/$workspace/wiki", params: { workspace } }
//   is_index                    → { to: "/$workspace/projects/$key/$section", params: { workspace, key: home, section: "pages" } }
//   otherwise                   → { to: "/$workspace/pages/$page_ref", params: { workspace, page_ref: pageRef(title, page_id) } }

// ui/src/features/pages/pages-search.ts
export type PagesSearch = { trashed?: true }
export function parsePagesSearch(search: Record<string, unknown>): PagesSearch

// ui/src/features/pages/pages-data.ts
export type PageSummaryData = { page_id: string; project_id: string | null; home: string; is_index: boolean; title: string;
    icon: string | null; version: number; author_id: string; created_at: string; updated_at: string; deleted_at: string | null }
export type PageEpicData = { epic_id: string; project_id: string; home: string; title: string; hue: Hue }
export type PageDetailData = PageSummaryData & { body: string; discardable: boolean; epics: PageEpicData[] }
// the wire answer has body: string | null; the page query keeps the cached body when it is null
export type PageChange = Partial<{ title: string; icon: string | null; body: string; base_version: number; project_id: string | null }>
export type PageConflict = { message: string; version: number; body: string }
export function pageConflict(error: unknown): PageConflict | undefined   // ApiError with status 409 → its body
export function usePage(workspace: string, page_id: string): { page?: PageDetailData; isLoading: boolean; error?: Error }
export function useIndexPage(workspace: string, project_id: string | null): { page?: PageDetailData; isLoading: boolean; error?: Error }
export function useHomePages(workspace: string, project_id: string | null, trashed: boolean): { pages: PageSummaryData[]; isLoading: boolean; error?: Error; retry: () => void }
export function useFavoritePages(workspace: string): PageSummaryData[]
export function useLinkedFrom(workspace: string, page_id: string): LinkedFrom | undefined
export function usePageActions(workspace: string): {
    createPage(project_id: string | null): Promise<PageDetailData>
    updatePage(page_id: string, change: PageChange): Promise<PageDetailData>   // rejects with ApiError; pageConflict() reads a 409
    trashPage(page_id: string): Promise<void>; restorePage(page_id: string): Promise<void>
    deleteForever(page_id: string): Promise<void>; discardPage(page_id: string, keepalive?: boolean): Promise<void>
    setFavorite(page_id: string, is_favorite: boolean): Promise<void>
}

// blocks
export type PageDocumentProps = { page: PageDetailData; references: readonly ReferenceSource[]; renderReference: RenderReference;
    upload: UploadFile; resolveFile: ResolveFile; conflict?: PageConflict; onChange: (change: PageChange) => void;
    onReload: () => void; onCopyMine: () => void }
export type PageAsideProps = { page: PageDetailData; author?: PersonOption; linkedFrom?: LinkedFrom; workspace: string }
export type PageListProps = { pages: readonly PageSummaryData[]; isLoading: boolean; error?: Error; onRetry: () => void;
    search: PagesSearch; onSearchChange: (next: PagesSearch) => void; workspace: string;
    onRestore: (page_id: string) => void; onDeleteForever: (page_id: string) => void }
export type PageFiltersProps = { search: PagesSearch; onSearchChange: (next: PagesSearch) => void }
export type HomeHeaderProps = { home: string; workspace: string; projectKey?: string; onNewPage: () => void }
export type MoveToPickerProps = PickerBaseProps & { homes: readonly { project_id: string | null; label: string }[]; value: string | null; onChange: (project_id: string | null) => void }
export type PagePickerProps = PickerBaseProps & { workspace: string; onSelect: (page: PageSummaryData) => void }
export type EpicPagesProps = { workspace: string; projectId: string; epicId: string }
export type OutlineMinimapProps = { headings: readonly TocHeading[]; active?: string; onJump: (id: string) => void; className?: string }
export type EmojiPickerProps = { value: string | null; onChange: (emoji: string | null) => void; label: string; removeLabel: string;
    searchLabel: string; emptyLabel: string }   // P.13: `options` removed; PageDocument passes "Choose an icon", "Remove icon", "Search emoji", "No emoji found"

// packages/kit/src/components/app/emoji-data.ts (P.13)
const MAX_EMOJI_VERSION = 15
export function resolveEmojiData(): Promise<EmojiData>   // frimousse type; lazy import of emojibase-data en/data.json + en/messages.json, mapped once and memoized
```

Readers and the models they refetch on: `usePage`, `useIndexPage` → `pages`, `epic_pages`, `epics`; `useHomePages` → `pages`; `useFavoritePages` → `pages`, `page_favorites`; `useLinkedFrom` → `pages`, `issues`, `comments`; `MentionedIn` → `issues`, `comments`, `pages`; `useLinkChips` → `pages`, `epics` (with `keepPrevious`); `EpicPages` → `epic_pages`, `pages`.

The outline reads headings from the editor's DOM (`h1`–`h3` inside the body), ids assigned in render order; the active one follows an `IntersectionObserver` (`PageView.tsx:356-380`).

### Mockups

```text
Page, 1280 px                                                       Page, 375 px
┌ Sidebar ─────┬───────────────────────────────────────────────┐     ┌──────────────────────────────┐
│ Inbox        │ Pages / Release checklist      ☆   ⋯         │     │ ☰ Pages / Release che… ☆ ⋯   │
│ My issues    │ ─────────────────────────────────────────────  │     │ 📦                           │
│ Views        │  –          📦                       │Properties│     │ Release checklist            │
│ Wiki         │  ––         Release checklist        │Created  │     │ ## Before the freeze         │
│ Favorites    │  –          ## Before the freeze     │ Dec 2   │     │ Ask [MOB / Payments v2] …   │
│  📦 Release… │             Check [Wiki / Runbook]   │Edited   │     │ Details ▾ (aside stacks)     │
│ Mobile app   │             and ◐ MOB-12 …           │ 2h ago  │     └──────────────────────────────┘
│  Issues      │                                      │ Ana Kim │
│  Epics       │                                      │Epics    │     Conflict banner (above the editor):
│ ▌Pages       │                                      │● Offline│     ┌──────────────────────────────────────┐
│              │                                      │Linked fr│     │ This page changed since you opened  │
│              │                                      │📘 Overvi│     │ it.        [Copy my text] [Reload]   │
└──────────────┴──────────────────────────────────────┴─────────┘     └──────────────────────────────────────┘

Index page header: Pages                         [All pages] [+ New page]
Index body placeholder: "Link pages here with [[ …"
All pages: Pages / All pages      [Search pages…]  [⚙ Filters]      (popover: Trashed  ○)
           rows: 📦 Release checklist ............ 2h ago (newest edited first)
           no match: "No pages match" [Clear filters]
Trashed on: rows: 📄 Old notes · Deleted Dec 5   [Restore] [Delete forever]
           empty: "The trash is empty" / "Pages in the trash are deleted after 30 days." [Clear filters]
Trashed page: 🗑 "This page is in the trash"  [Back to pages] [Restore]   (body read-only below)
Chips: [📦 Release checklist]  [Wiki / Runbook]  [MOB / Payments v2]  [~~Old notes~~ muted]  [⊘ ~~Deleted page~~]  [Page] (resolving)
Epic aside: Pages  [+]   📦 Release checklist   ·   ~~📄 Old notes~~ (muted)
Address: /acme/pages/release-checklist-<id>   ·   index page: /acme/wiki, /acme/projects/MOB/pages
Icon picker: [Search emoji…] / category headings / 8-column grid, arrows and Enter / [Remove icon] when set
             loading: skeleton grid · no match: "No emoji found"
```

States (each a story): icon picker closed, loading, loaded, searching, no match, with a value (Remove icon); page loading, not found (`NotFoundState`), trashed, conflict, saving error (toast), empty index with placeholder, long title, many headings, no headings (no outline), aside with and without epics and Linked from, All pages empty ("No pages yet" / "Create one with New page."), no match with Clear filters, Trashed filter on, trash empty, loading, error with retry, 1000 rows, filters popover closed / open / applied, favorites empty (section hidden), Go to page with no results ("No pages found"), chips in each state (resolving, live, other home, trashed, deleted).

## Flows (end to end)

1. **Open a home.** Sidebar "Pages" (or "Wiki") → `HomeIndex` → `GET pages/index` → `index_page` finds "Overview", or creates it once under the lock → page renders with the placeholder.
2. **New page.** N or "New page" → `POST pages {project_id}` (`discardable` true) → navigate to `/pages/untitled-<id>`, title selected. Typing the title → `PATCH {title}` (clears `discardable`) → the answer's title gives a new `pageRef` → `navigate({ replace: true })` to `/pages/<slug>-<id>`, same mounted screen. Leaving a still blank page → `POST discard` → row gone; a tab closed mid-way sends a `keepalive` discard, and a row it misses goes with `discard_blank_pages` within 2 h.
3. **Write and link.** Typing `[[pay` → after 150 ms `GET link-targets/search?q=pay` → pick "Payments v2" → `[[page:<id>]]`, chip "Page" while resolving. After 1 s idle → `PATCH {body, base_version: 3}` → `update_page` checks 3, writes, version 4, `claim_page_files`, `write_links(Page)`, `record_change(pages)` → this tab writes the answer into its page query; `useLinkChips` sees the new id and calls `GET link-targets?ids=…` → chip "Payments v2"; other tabs refetch; "Payments v2" shows the page under Linked from.
4. **Conflict.** Two editors on version 4; A saves (5); B saves with 4 → 409 `{message, version: 5, body}` → `pageConflict` reads it → banner; Copy my text copies B's markdown; Reload loads version 5 and clears the banner. Further saves wait until Reload.
5. **Trash and restore.** "Move to trash" → `DELETE` → toast "“Title” moved to trash" with Undo (`restore`) → leave to the home. Linkers show a struck chip. All pages → Filters → Trashed lists it with Restore and Delete forever. After 30 days `purge_trashed_pages` deletes the row; chips read "Deleted page"; files go with the next two sweeps.
6. **Move.** "Move to…" → `MoveToPicker` → `PATCH {project_id}` → breadcrumb and chip labels change; URL, links, favorites and epic attachments stay.
7. **Issue side.** Writing `[[page:…]]` in a description or comment → `write_links(Issue|Comment)`; the issue page's `useLinkChips` over the description and comment bodies resolves the chip; the page's Linked from lists the issue once; the issue's "Mentioned in" lists pages that link it.
8. **Epic.** Epic aside "Pages" "+" → `PagePicker` → `PUT …/epics/{id}/pages/{page_id}`; the page aside lists the epic. `[[` in the epic description inserts page and epic chips.
9. **Agent.** `page_create {home: "MOB", title, body: "See [[page:Runbook]]"}` → `resolve_page_titles` → one "Runbook" → stored as id → page exists, not discardable. Two "Runbook" pages → error with both homes.
10. **Rename and Copy link.** On a page, F2 → title focused and selected → typing → `PATCH {title}` → address replaced with the new slug. "Copy link" (menu or ⌘K) → the canonical URL (`pageLink`) on the clipboard, toast "Link copied". An old link `/pages/<old-slug>-<id>` → `pageIdFromRef` → `GET pages/<id>` → address replaced with the current slug.
11. **Pick an icon.** Click the icon slot → popover opens on the loading grid → first open lazy-loads the emoji chunk → type "rocket" → arrows to 🚀 → Enter → `PATCH {icon: "🚀"}` → `is_one_emoji` → saved; Remove icon → `PATCH {icon: null}`.

## Security

- Every query filters by the caller's `workspace_id`; ids from another workspace answer 404 (HTTP) or "Not found." (MCP); tokens to them render "Deleted page" because `link_targets` filters by workspace, and `write_links` never inserts them.
- Inputs: title 1..255, body ≤ 100 000, icon one emoji by `is_one_emoji` (≤ 16 code points, first char never a letter, space or control), a URL `page_ref` read only through `pageIdFromRef` (a UUID or nothing), project ids checked by `find_project`, search text cut to `SEARCH_QUERY_CHARS` and reduced to letter and digit words before it reaches `to_tsquery`, epic search through `contains_pattern`, `ids` ≤ 200 UUIDs, ids parsed as UUIDs, `base_version` an integer. Every cap is also a table check.
- Discard deletes only the caller's own blank, discardable page; forever-delete only a trashed page. Read-only MCP keys see only `page_search` and `page_get`. A read-only key's `GET` may create an empty index page (Decided).
- Regex and search work is bounded: bodies are capped, `write_links` inserts at most 200 targets, `resolve_page_titles` reads at most 200 titles in one query, search ranks at most 200 rows.

## Acceptance criteria

```text
AC-1  As a member, I want Pages in each project and a Wiki, so that docs live beside the work.
      GIVEN a project MOB WHEN I click Pages THEN its index page "Overview" opens, empty, with the [[ hint; Wiki opens
      the workspace index. GIVEN two tabs open the same home first THEN one index page exists. GIVEN the index page
      exists WHEN it is opened THEN nothing is written.
      Verify by: Rust test (index_page, concurrency, no change on a found page); page stories; live check.
AC-2  As a member, I want New page to start writing at once.
      GIVEN a home WHEN I press N THEN "Untitled" opens with the title selected. WHEN I leave without typing THEN the
      page is gone. GIVEN a blank discardable page 61 min old THEN the hourly job deletes it; a page made by MCP or
      edited once is never deleted. GIVEN another member's blank page THEN my discard is a no-op.
      Verify by: Rust tests (discard rules, job); story with play; live check (leave, and close the tab).
AC-3  As a member, I want my edits saved without a Save button.
      GIVEN a page WHEN I stop typing 1 s or blur THEN one PATCH with base_version is sent; unchanged text sends
      nothing; title and icon changes do not bump the version; the saving tab does not download its own body again.
      Verify by: Rust test (version only on body, body null for a known version); PageDocument play; live check
      (network panel).
AC-4  Error: a concurrent body edit never overwrites silently. GIVEN versions 4 in two tabs WHEN A saves then B saves
      THEN B gets 409 with version 5 and A's body, the banner offers Copy my text and Reload, and the stored body is
      A's. A PATCH with a body and no base_version is 422.
      Verify by: Rust test (409, 422); pages-data test (pageConflict); story "conflict"; live check in two tabs.
AC-5  As a member, I want to trash and restore a page.
      GIVEN a page WHEN I move it to the trash THEN I land on its home, a toast offers Undo, it shows in All pages
      with the Trashed filter on and not with it off, nor in search or favorites. Opening it shows "This page is in
      the trash" with Restore. Delete forever removes it. GIVEN 31 days in the trash THEN the daily job removes it,
      emits a pages Delete change, and its files are marked for deletion. The index page cannot be trashed or moved
      (422).
      Verify by: Rust tests (trash, restore, forever, purge, files); stories; live check.
AC-6  As a member, I want All pages, newest edited first, searchable, without counters.
      GIVEN 3 pages THEN rows show icon, title and edited time, newest first; no row, header, filter or button shows
      a count. WHEN I type in the search field THEN only titles that match stay; WHEN nothing matches THEN "Clear
      filters" resets search and the Trashed filter. The filter lives in the URL (?trashed=1). GIVEN 1001 pages THEN
      1000 are listed and the list scrolls smoothly (virtualized).
      Verify by: Rust test (order, limit); parsePagesSearch test; PageList stories; screenshots 375/1280 light/dark.
AC-7  As a member, I want to move a page to another home.
      GIVEN a MOB page linked from a Wiki page, starred and attached to an epic WHEN I move it to the Wiki THEN its
      URL, links, favorite and attachment stay and chips read "Wiki / Title" from MOB pages. A move to an unknown
      project is 422.
      Verify by: Rust test; story; live check.
AC-8  As a member, I want favorites in the sidebar.
      GIVEN no favorites THEN no Favorites section. WHEN I star two pages THEN they show in starred order; another
      member does not see them; a trashed favorite is hidden, a restored one returns.
      Verify by: Rust test; Sidebar stories; live check.
AC-9  As a member, I want any emoji as a page icon and an outline, so that I tell pages apart at a glance.
      GIVEN a page WHEN I open the icon picker, type "rocket", move to 🚀 with the arrows and press Enter THEN 🚀 shows
      by the title, in rows, chips and favorites; Esc closes the picker; no request leaves for a CDN. WHEN nothing
      matches THEN "No emoji found". An icon that is not one emoji (a letter, a digit without keycap, two emoji, an
      emoji and text, a leading space, more than 16 code points) is 422 "Pick one emoji." and nothing is stored;
      keycaps, flags, tag flags, ZWJ sequences and skin tones are accepted.
      GIVEN three headings THEN "On this page" lists them and a click scrolls to each.
      Verify by: Rust test of is_one_emoji (accepted and rejected tables) and the 422 on create and edit; EmojiPicker
      stories with play (search, keyboard, no match, remove) and axe; network panel in the live check;
      OutlineMinimap stories.
AC-10 Files pasted into a page stay while the page lives and go after its purge. GIVEN a page with an image WHEN the
      hourly sweep runs THEN the file is kept; WHEN the image is removed from the body THEN the file is marked
      deleted; WHEN the page is purged THEN its files are deleted; WHEN its file is deleted by hand THEN open tabs of
      the page refetch.
      Verify by: Rust test of claim_page_files, delete_orphan_reference and the sweep; request test of the file
      delete change.
AC-11 As a member, I want to link pages with [[.
      GIVEN a page WHEN I type [[run THEN pages and epics matching "run" are offered (titles with spaces work) and a
      pick inserts a chip; the stored body holds [[page:<id>]]. Typing fast sends one search per pause, not one per
      key.
      Verify by: editor story (async source, two-char trigger); page play; live check.
AC-12 As a member, I want chips that stay true.
      GIVEN a link to P WHEN P is renamed THEN every open tab shows the new title, on pages, issue descriptions and
      comments; a link just inserted shows "Page" until it resolves, never "Deleted page"; WHEN P is trashed THEN the
      chip is muted and struck; WHEN P is purged, or the id is unknown or of another workspace, THEN "Deleted page".
      Labels follow the home rule. More than 200 ids is 422.
      Verify by: Rust test of link_targets (foreign id absent); request test of link-targets?ids; chip stories; live
      check in two tabs.
AC-13 As a member, I want "Linked from" on a page.
      GIVEN page P linked from page A twice, from issue MOB-1 and from a comment on MOB-1, and from a trashed page
      THEN Linked from lists A and MOB-1 once each, live only, at most 50.
      Verify by: Rust test of linked_from; PageAside story.
AC-14 As a member, I want "Mentioned in" to include pages and comments.
      GIVEN MOB-1 named by key in MOB-2's description, by token in a comment on MOB-3 and in page P THEN Mentioned in
      lists MOB-2, MOB-3 and P; code spans do not count; after the migration, old mentions still show.
      Verify by: tests/mentions.rs scenarios (unchanged in L.1, read .issues from L.2); backfill parity test
      (links.sql rows = write_links rows); MentionedIn story.
AC-15 As a member, I want Go to page in ⌘K with full-text search.
      GIVEN a page whose body says "rollback window" WHEN I run "Go to page…" and type "rollb" THEN it is listed;
      title matches rank first; trashed pages and other workspaces never show; one character lists the newest
      edited pages; Enter opens it.
      Verify by: Rust test of search_pages with an EXPLAIN check (enable_seqscan off) that pages_search_index is
      used; GoToPageDialog story with play; live check.
AC-16 As a member, I want an epic's pages on its page.
      GIVEN epic E WHEN I add a Wiki page and a MOB page THEN both are listed in the order added and each page aside
      lists E; a trashed page is muted; removing detaches only; deleting E removes it from both page asides at once.
      An epic or page of another workspace is 404.
      Verify by: Rust test; EpicPages and PageAside stories; live check.
AC-17 As a member, I want [[epic:<id>]] chips.
      GIVEN a page, issue or epic description with an epic token THEN the chip shows the epic title with the home
      rule; a deleted epic reads "Deleted epic"; no Linked from entry is created for epics.
      Verify by: Rust test of link_targets; chip story; EpicMain story.
AC-18 As an agent, I want page tools over MCP.
      GIVEN a key WHEN I call page_create {home: "wiki", title: "Runbook"} THEN page_get returns it with version 1;
      page_update with base_version 1 saves and returns 2; with 1 again THEN an error with version 2 and the body;
      body without base_version is an error; icon "none" clears the icon; page_move to "MOB" re-homes it;
      page_search finds it, and with home "wiki" only Wiki pages. A read-only key sees only page_search and page_get.
      Verify by: Rust MCP tests (mirror the existing issue tool tests).
AC-19 As an agent, I want to link pages by title.
      GIVEN one live page "Runbook" WHEN issue_update sets a description with [[page:Runbook]] THEN the stored text
      holds its id. GIVEN two or none THEN the call fails naming up to 5 candidates with their home and nothing is
      written. A trashed "Runbook" does not match; a token inside a code span is left as is.
      Verify by: Rust tests for each write tool.
AC-20 Isolation: GIVEN workspaces A and B WHEN B reads, edits, moves, stars, attaches, searches, resolves or links a
      page of A THEN 404 or no result; no "pages" change of A reaches B; a removed member gets 404.
      Verify by: Rust test.
AC-21 Schema: the database refuses a second index page per home (Wiki included), a trashed or discardable index page,
      a title of 0 or 256 chars, a body over 100 000, a page in another workspace's project, a link row with two
      sources or no target; purging a page drops its links, favorites and attachments and nulls files.page_id.
      Verify by: tests/schema.rs.
AC-22 Every screen and block shows each state in "States" at 375 and 1280, light and dark, axe clean, keyboard only
      (N, F2, menus, pickers, filters, Esc); no counters; menu items text only.
      Verify by: stories, `just verify`, screenshots.
AC-23 Opening the page menu, the filters popover, Move to…, the [[ picker, Go to page and the EmojiPicker
      reach the next frame within 16.7 ms p95 (the emoji chunk loads after the popover paints); a keystroke in
      the title, body, list search, the emoji search and the [[ picker reaches it within 8.3 ms p95, and a title
      keystroke re-renders only the title.
      Verify by: Perf stories.
AC-24 As a member, I want to rename a page with F2, so that I never reach for the mouse.
      GIVEN an open page WHEN I press F2 (or pick Rename) THEN the title is focused with its text selected; typing
      and Enter or blur saves it; Esc keeps the old title. F2 outside a page screen does nothing.
      Verify by: PageScreen play; live check.
AC-25 As a member, I want Copy link, so that I can paste a page into chat.
      GIVEN an open page WHEN I pick Copy link in the page menu or ⌘K THEN the canonical URL
      (/<workspace>/pages/<slug>-<id>; the home URL for an index page) is on the clipboard and a toast says so; the
      link still opens the page after a move or a rename.
      Verify by: PageMenu play (clipboard mocked); live check.
AC-26 As a member, I want page URLs that name the page, so that a pasted link says what it opens.
      GIVEN page "Release checklist" WHEN I open it THEN the address is /<workspace>/pages/release-checklist-<id>.
      WHEN I rename it "Launch plan" THEN the address becomes …/launch-plan-<id> with no new history entry, and the
      editor keeps focus and its text; the old address still opens the page and is replaced the same way. GIVEN a
      title with no Latin letter or digit ("Планы") THEN the address is …/pages/<id>. GIVEN an address whose tail is
      not a page id THEN "not found" shows and no request is sent. GIVEN a chip to an index page WHEN I click it THEN
      the home URL shows. Stored bodies keep [[page:<id>]].
      Verify by: page-path.test.ts (pageRef: "Release checklist", "Café: Q3 plan" → cafe-q3-plan, "Планы" → id alone,
      60 letters → 48; pageIdFromRef: slug-id, id alone, no id, id glued to a letter; pageLink: index Wiki, index
      project, plain page); PageScreen play (rename replaces the address, no remount, no discard); live check.
```

## Epics and tasks (batch 1)

Estimated size: about 2 400 lines of app code, 1 200 of tests, 1 400 of stories; each task stays under 400 changed lines; P.12 and P.13 (2026-12-09 decisions) add about 60 and 250. The schema and glossary are approved (2026-12-09). P.1–P.6, L.1 and L.3 are built; P.12 and P.13 are their follow-ups, and the 2026-12-09 decisions are already folded into the text of the unbuilt tasks below (P.7–P.11, L.4, L.5, E.2, A.2). Tasks marked ∥ may run in parallel with the tasks named; everything else runs in the order given.

**Epic P: Pages core.** The lead names the branch and the beads when slicing.
- P.1 **Glossary, spec, schema.** Glossary entries above; the "Spec changes" edits; migration `<next>_create_pages_tables.rs` (`pages`, `page_favorites`, `epic_pages`, `files.page_id`); `Page` model, `File.page_id`; `tests/schema.rs` (AC-21 page parts). `FEATURES.md` → Pages 🚧. Source: "Glossary", "Schema", "Spec changes". Depends on: dn-1ib.17 (it owns migration `000026`).
- P.2 **Page actions: read, create, update.** `src/actions/pages.rs`: `find_page`, `page_summaries`, `page_detail` (with `epics` read from `epic_pages`, `known_version`), `index_page`, `create_page`, `update_page` (version, move with `find_project`); tests for AC-1, 3, 4, 7, 9 (actions). Source: "Rust types", "Decided" (index page, version, move). Depends on: P.1.
- P.3 **Trash, discard, favorites, files, jobs.** `trash_page`, `restore_page`, `delete_page_forever`, `discard_page`, `purge_trashed_pages`, `discard_blank_pages`, `favorite_pages`, `set_favorite`; `claim_page_files`, the `page_id is null` conditions (incl. `delete_orphan_reference`), `is_named_by_another_body` and its measurement; both jobs in `src/console/mod.rs`; tests for AC-2, 5, 8, 10 (actions). Source: "Decided" (discard, trash, files, favorites). Depends on: P.2.
- P.4 **Page handlers and routes.** `src/http/handlers/pages.rs`, `favorites.rs`, routes in `src/routes/web.rs`; the `pages` change in `src/http/handlers/files.rs`; request tests `tests/pages.rs` (AC-1, 2, 4, 5, 7, 8, 9, 10 change, 20). Source: "API". Depends on: P.3.
- P.5 **Kit.** `OutlineMinimap`, `EmojiPicker` with stories and Perf stories (AC-9, 22, 23). Source: "Library first". Depends on: none. ∥ P.1–P.4, L.3.
- P.6 **Client data.** `api()` `keepalive` option and `ApiError.body`; `useLiveFetch` model list and `keepPrevious` (one `liveSync.register` per model); `pages-data.ts` (`known_version` merge, cached token for discard, `pageConflict`), `pages-search.ts`; vitest tests for `parsePagesSearch`, `pageConflict` and the body merge (AC-3, 4, 6). Source: "Library first" (`ApiError`), the TS block, "How the pieces connect". Depends on: P.4.
- P.7 **Page blocks.** `PageDocument` (no `[[` source yet; icon slot = the full-set `EmojiPicker` with the four labels), conflict banner, `PageAside` (Properties only), `PageMenu` (Copy link copies a `url` prop), `MoveToPicker` with stories and Perf stories (AC-3, 4, 7, 9, 22, 23, 25 play). Source: "App pieces", "Mockups", "States". Depends on: P.5, P.6, P.13. ∥ P.8.
- P.8 **List blocks.** `ui/src/lib/page-path.ts` (`pageRef`, `pageIdFromRef`, `pageLink`) and `page-path.test.ts` (AC-26 cases); `PageList` (`SearchField`, `PageFilters`, rows linked with `pageLink`, empty, no match, trash rows), `HomeHeader` with stories and Perf stories (AC-5, 6, 22, 23, 26). Source: "App pieces", "Decided" (lists, URLs), the TS block, list-filters skill. Depends on: P.6. ∥ P.7.
- P.9 **Screens and routes.** `PageScreen` (reads `page_ref` with `pageIdFromRef`, not found without a request on `undefined`, replaces the address with `pageLink` when it differs, never remounts on that change), `HomeIndex`, `HomePages`; routes `pages.$page_ref.tsx`, `wiki.index.tsx`, `wiki.all.tsx`, `projects.$key.pages.all.tsx`, the section route; discard on unmount and `pagehide`; page stories with MSW and the AC-26 play (AC-1, 2, 5, 6, 22, 26). Source: "Routes", "Decided" (URLs), "Flows" 1, 2, 5, 6, 10. Depends on: P.7, P.8.
- P.10 **Shell and commands.** Sidebar Wiki, `FavoritePages` (rows linked with `pageLink`); commands N, F2, Copy link (canonical URL through `pageLink` and `router.buildLocation`); stories (AC-8, 22, 24, 25). Source: "Routes", flow 10. Depends on: P.9.
- P.11 **Live test and docs.** `just deploy-dev`; flows 1, 2, 4, 5, 6, 10, 11 at 375/1280, light/dark, two tabs, including a rename with the old link reopened and the icon picker with the network panel open (no CDN request); `FEATURES.md`. Depends on: P.10.
- P.12 **Overview title and icon rule** (follow-up to built P.2 and P.4). `src/actions/pages.rs`: `'Index'` → `'Overview'` in `index_page`; delete `PAGE_ICONS`; add `ICON_MAX_CHARS`, `COMBINING_KEYCAP`, `is_one_emoji`; `ensure_icon` message "Pick one emoji."; `Cargo.toml`: `unicode-segmentation = "1.13.3"`. `tests/pages.rs` and `tests/pages_api.rs`: "Overview" assertions; drop the `PAGE_ICONS` imports and loops; an accepted table (`📦`, `⚖️`, `1️⃣`, `#️⃣`, `🇺🇦`, `🏴󠁧󠁢󠁳󠁣󠁴󠁿`, `👨‍👩‍👧‍👦`, `🧑🏽‍💻`, `👩🏻‍❤️‍💋‍👨🏼`, `🍕`) and a rejected table (``, `a`, `1`, `ab`, `🚀🚀`, `📦a`, ` 📦`, `📦 `, `\u{202E}`, nine `👨` joined by ZWJ = 17 code points) through `create_page` and `update_page`, each rejected one 422 on `icon` with nothing stored (AC-1, 9). The four criterion blocks these change wait for OQ-3. Source: "Decided" (index page, icons), "Rust types". Depends on: OQ-2 (`unicode-segmentation`), OQ-3. ∥ P.13.
- P.13 **Emoji picker full set** (follow-up to built P.5). `packages/kit/package.json` and `pnpm-lock.yaml`: `frimousse` 0.4.0, `emojibase-data` 18.0.0; `packages/kit/src/components/app/emoji-data.ts` (`resolveEmojiData`, `MAX_EMOJI_VERSION`) and `emoji-data.test.ts` (mapping: no `component` group, no entry without a group, versions ≤ 15, labels and tags kept); `emoji-picker.tsx` rebuilt on frimousse parts inside the kit `Popover` (search input focused on open, 8 columns, sticky category headings, `Loading` skeleton, `Empty` with `emptyLabel`, Remove when set, tokens only, `options` prop removed); `emoji-picker.stories.tsx`: closed, loading, loaded, searching, no match, with a value, keyboard play (type, arrows, Enter, Esc), axe, Perf (open and a search keystroke) (AC-9, 22, 23). Source: "Decided" (icons), "Library first", the TS block. Depends on: OQ-2 (`frimousse`, `emojibase-data`). ∥ P.12.

**Epic L: Links.**
- L.1 **Links index.** Migration `<next>_create_links_table.rs` running `database/backfills/links.sql`; `src/actions/links.rs` (`write_links`, `link_targets`, `linked_from`, `mentioned_in`, `search_link_targets` with epics), `search_pages`; calls in `update_page`, `create_page`, `create_issue`, `update_issue`, `create_comment`; delete `src/actions/mentions.rs`; `issue_mentions::index` returns `mentioned_in(..).issues`, so `tests/mentions.rs` passes unchanged as the parity check; a backfill parity test (delete `links`, run `links.sql`, compare with the rows `write_links` wrote); the search EXPLAIN test; tests (AC-12, 13, 14, 15, 17 server, AC-21 link parts). Source: "Schema" (links), "How the pieces connect", "Decided" (search, suggestions). Depends on: P.3 (both edit `actions/pages.rs`).
- L.2 **Link endpoints.** `link-targets?ids`, `link-targets/search`, `pages/search`, `linked-from`; the `mentioned-in` handler returns `LinkedFrom`, `tests/mentions.rs` reads `.issues`, `MentionedIn.tsx` reads `.issues`; request tests (AC-12, 13, 14, 15, 17, 20). Source: "API". Depends on: L.1, P.4.
- L.3 **Editor.** Async `ReferenceSource.search`, `allowSpaces`, `ReferenceChip struck`; stories for the `[[` trigger and both chips (AC-11, 12). Source: "Library first". Depends on: none. ∥ everything before L.4.
- L.4 **Chips and backlinks in the app.** `links-data.ts`, `link-chips.tsx`, their exports in `features/issues/index.ts`; `[[` source and `useLinkChips` in `PageDocument`, `IssueMain`, `CommentBox` (issue page passes description and comment bodies); `PageAside` Linked from (rows linked with `pageLink`); page chips link to `/$workspace/pages/$page_ref` with `pageRef(title, id)`; `MentionedIn` pages and models; stories (AC-11, 12, 13, 14, 22, 23, 26 chip to an index page). Source: "App pieces", "Decided" (chips, freshness, URLs). Depends on: L.2, L.3, P.9.
  - Correction (2026-12-09): no `link-chips.tsx` or `useLinkChips`; `PageReferenceChip` is the page chip, and `useReferenceSources` carries the `[[` source for pages, issue descriptions and comments.
- L.5 **Go to page.** Overlay `"goToPage"`, `GoToPageDialog` (debounced; Enter navigates with `pageLink`), command `go-page`; stories with Perf (AC-15, 22, 23). Source: "Routes", "Decided" (URLs), flow 3. Depends on: L.2, P.10. ∥ L.4.
- L.6 **Live test.** Flows 3, 5, 7 in two tabs. Depends on: L.4, L.5.

**Epic E: Epics.**
- E.1 **Epic pages API.** `epic_pages`, `attach_epic_page`, `detach_epic_page`, the `epic_pages` change in `delete_epic`; `src/http/handlers/epic_pages.rs`, routes beside `epic_routes` (`src/routes/web.rs`); tests (AC-16, 20). Source: "API", "Decided" (epic pages). Depends on: L.2 (both edit `src/routes/web.rs`).
- E.2 **Epic UI and chips.** `PagePicker`, `EpicPages` in `EpicPage` (rows linked with `pageLink`), `PageAside` Epics group, `[[` source and `useLinkChips` in `EpicMain`; stories (AC-16, 17, 22). Source: "App pieces", "Decided" (chips), flow 8. Depends on: E.1, L.4.
- E.3 **Live test.** Flow 8. Depends on: E.2.

**Epic A: Agents.**
- A.1 **Title resolution.** `resolve_page_titles` and its calls in `mcp/issues.rs` (`issue_create`, `issue_update`, `comment_create`) and `mcp/epics.rs` (`epic_create`, `epic_update`); tests (AC-19). Source: "Decided" (title resolution). Depends on: L.1, dn-1ib.17 (same `src/http/mcp/` files). ∥ L.2, E.1.
- A.2 **Page tools.** `src/http/mcp/pages.rs` (`page_search`, `page_get`, `page_create`, `page_update`, `page_move`), `page_router` in `Denrei::new`; `page` param described as the id (the last 36 chars of a page URL), `icon` as one emoji through `ensure_icon`; `tests/mcp_pages.rs` after `tests/mcp_epics.rs`, including an `icon` that is not one emoji (AC-18, 19, 20). Source: "MCP tools", "Decided" (URLs, icons). Depends on: A.1, P.3, P.12.
- A.3 **Live test.** Flow 9 with the Denrei CLI against dev; `docs/spec/mcp-server.md` and `FEATURES.md`. Depends on: A.2.

## Deferred epics (no tasks)

- **History.** A `page_versions` snapshot on each body save (throttled), a version list with author and time, a diff against the current body and Restore (a new version). Then **Overwrite** on the conflict banner, because the overwritten text stays recoverable. Adds "Edited by" to the aside.
- **Inline comments.** Comments anchored to a text range of a page, shown in the margin and resolved like review comments; anchors survive edits through stored quote and offsets.
- **Collaboration.** Live co-editing and presence (open decision 5): a Rust Yjs server (`yrs`) after a spike, cursors and avatars on the page; replaces the version check for open editors.

## Follow-up beads (one each)

- Project Features switch for Pages (`domain-model.md` Project features).
- `@mention` notifications from pages, after the Inbox backend.
- "Break down into issues" from a page, after the Assistant.
- Markdown import and export of one page and of a home.
- Recently viewed pages.

## Spec changes (task P.1)

- `docs/spec/pages-wiki.md` §4.6: "Obsidian-style wiki per project" → "Flat, linked pages in each project and in one workspace Wiki; each home opens its index page." Delete the per-project switch line (9). Line 10 → "Favorites (personal); no tree, nesting or ordering; recently viewed is P1." Line 12 → "`[[` inserts a `[[page:<id>]]` link; chips show the current title; Linked from on every page; agents may write `[[page:Title]]`, resolved on write." Line 13: add "mentions in pages notify nobody". Line 14 → "Pages attach to epics (many to many); releases later." Line 15 → "Version history — History epic (P1)." Line 17 → "Single editor with a body version check and a conflict banner; co-editing is the Collaboration epic (P2)." Add: trash 30 days, Delete forever; files claimed by the page; full-text Go to page.
- `docs/spec/domain-model.md` principle 3 → "… releases, pages, repos … scoped to a project; workspace adds shared labels, members, agents and the Wiki." ER: add `WORKSPACE ||--o{ PAGE : "wiki"`, `EPIC }o--o{ PAGE : "pages"`, `PAGE }o--o{ PAGE : "links"`. Project features: "Six parts" → five; drop the Pages row (85), `pages` from the model (92), Pages from "Off hides" (93), `Go to Pages`, `Go to page…`, `/p/<key>/pages`, `/pages/<id>` (95), pages from search (96), the "Pages off hides …" sentence (97), `page_*` (101).
- `docs/spec/open-decisions.md` 4 → "settled 2026-12-08: markdown is canonical, as for issue descriptions." 5 → "settled 2026-12-08: single editor with a version check and a conflict banner; co-editing is deferred to the Collaboration epic (`yrs` spike first)."
- `docs/spec/mcp-server.md` tool list (read and write lines): add `page_move` and `page_search {home?}`; note that write tools resolve `[[page:Title]]`.

## Not building (struck)

- ~~Private pages, public share links, templates~~: everyone sees every page.
- ~~Tree, nesting, subpages, drag ordering, tabs, `LinkCounts`~~: flat, Obsidian-style.
- ~~Live presence, live conflict banner, Overwrite~~: Collaboration and History epics.
- ~~Unresolved `[[Title]]` creating a page on click~~: the picker inserts ids; MCP resolves titles.
- ~~`updated_by`, "deleted by", days-left column~~: no screen needs them now; History adds editors.
- ~~Epic backlinks from content~~: the user ruled them out; `links` has no epic target.
- ~~A `hub::load` arm and a pages collection~~: refetch readers suffice (cost in "Decided").
- ~~A fixed list of 24 icons~~ (user 2026-12-09): the full set with search; the server checks the shape with `is_one_emoji`.
- ~~Free text icons~~: the server accepts one emoji only.
- ~~A skin-tone selector~~: base emoji cover a page icon; skin variants typed or sent by MCP are still accepted. Add `EmojiPicker.SkinToneSelector` if asked.
- ~~Emoji data from a CDN at runtime~~ (frimousse's default): self-hosted installs may have no internet; the data ships as a lazy chunk.
- ~~A grapheme-count or emoji check in Postgres~~: Postgres cannot count grapheme clusters; the table keeps the length cap.
- ~~A `slug` column or a server-made slug~~: the slug is derived from the title on the client; the API, tokens and MCP stay id-only, so a rename never breaks a link or a stored body.
- ~~404 or a server redirect on a stale slug~~: the id finds the page; the screen replaces the address with the canonical one.
- ~~Unicode slugs or transliteration~~: copied links would be percent-encoded, and transliteration needs a package; non-Latin words drop out and the id remains.
- ~~Two route params `$slug-$id`~~: a slug holds dashes; one `$page_ref` param split by its fixed 36-char tail.
- ~~`is_index` on `LinkTarget`~~: a chip to an index page opens `/pages/<ref>` and the screen replaces it with the home URL, so built L.1 stays as is.
- ~~Page URLs in MCP answers, pasted page URLs turning into chips~~: agents and the `[[` picker link by id; nobody asked for either.
- ~~Workspace-wide trash screen~~: Trash is the Trashed filter of each home's All pages.
- ~~Trash and All pages as two routes and a header toggle~~ (review M4): one `…/all` route with `?trashed=1`, per the list-filters skill.
- ~~`links` on `IssueView` and `PageDetail`, and `link_targets(texts)` parsing bodies in Rust~~ (review B1): the issue payload has three sources that would not carry it and comments load apart; chips resolve by id through `link-targets?ids`, so no body parsing and no Rust token cap are needed there.
- ~~Link targets in MCP `page_get`~~: an agent calls `page_get` on the linked id; nothing else consumes them.
- ~~Epics as link sources~~: `links` has no `source_epic_id` and the schema is settled; attach the page to the epic instead (OQ-1).
- ~~A `PageConflictError` class~~: `ApiError.body` plus `pageConflict()` read the 409.
- ~~An ETag on the page GET~~: the saving tab never fetched its newest version, so a browser revalidation would still download the body; `known_version` does it in one parameter.

Review findings rejected: none.

## Open questions

- ~~OQ-1~~ accepted by the user 2026-12-09. An epic description can link pages with `[[`, and its chips resolve, but the schema has no epic source in `links`, so the linked page's Linked from does not list the epic. Recommendation: accept. Attaching the page to the epic (Epic pages) is the visible two-way tie, and the user already ruled out epic backlinks. The alternative, dropping epics from title resolution and AC-19 and keeping epic descriptions chip-less, makes `[[page:Title]]` from an agent stay raw text in epics. Until the user answers, the plan builds the recommendation (E.2, A.1).
- **~~OQ-2~~ accepted by the user 2026-12-09 (all three packages).** Proposal:
  - `frimousse` 0.4.0 (MIT, released 2026-09-21) in `packages/kit`. Why: the full set needs search, a virtualized grid of about 1 900 emoji and grid keyboard navigation; the kit has none of it, and the `EmojiPicker` of P.5 renders a fixed list. Frimousse is headless React parts we style with our tokens inside the kit `Popover`. Alternative considered: `emoji-picker-element` (table).
  - `emojibase-data` 18.0.0 (MIT, released 2026-10-16) in `packages/kit`. Why: frimousse ships no data and by default fetches this package from jsDelivr at runtime; bundling it as a lazy chunk keeps self-hosted installs offline-safe. Alternative: frimousse's CDN default (rejected: self-hosting).
  - `unicode-segmentation` 1.13.3 (MIT or Apache-2.0) to `Cargo.toml`. Already compiled: it is in `Cargo.lock` through `comfy-table`, so nothing new is downloaded. Why: "exactly one emoji" needs the extended grapheme cluster count; std has none. Alternative: drop rule 3 and also reject any letter, digit or space after the first char; then two emoji up to 16 code points (`🚀🚀`) pass. No new code to write, but a weaker rule.

  | Package | Version (registry, 2026-12-09) | License | Gzip size | Runtime CDN fetch | Maintenance | Fit with the kit `EmojiPicker` |
  |---|---|---|---|---|---|---|
  | **`frimousse`** + `emojibase-data` | 0.4.0 + 18.0.0 | MIT + MIT | 9.8 KB JS; data 100 KB (`en/data.json`) + 1.6 KB (`messages.json`), lazy | default yes (jsDelivr); none with our `resolveEmojiData` | Liveblocks; 2.6 M + 4.8 M weekly downloads; pre-1.0 | headless React 18/19 parts (`Root`, `Search`, `Viewport`, `List`, `Loading`, `Empty`), Tailwind and tokens, sits in the base-ui `Popover`, arrow and Enter navigation built in; axe assumed, checked by the P.13 stories |
  | `emoji-picker-element` + `emoji-picker-element-data` | 1.30.0 + 1.9.0 | Apache-2.0 | 22 KB JS; data 75 KB | default yes (jsDelivr); none with `dataSource` = a Vite `?url` asset | Nolan Lawson; 317 k weekly; released 2026-11-26 | web component in shadow DOM: styled only through its CSS variables, no Tailwind or kit parts inside; events through a ref listener; IndexedDB cache; good a11y record (assumed) |
  | `emoji-mart` + `@emoji-mart/react` + `@emoji-mart/data` | 5.6.0 + 1.1.1 + 1.2.1 | MIT | 33 KB JS; data 83 KB | default yes (jsDelivr) unless `data` is passed | last release 2024-04; React peer `^16.8 \|\| ^17 \|\| ^18` (we run 19.3.1) | shadow DOM with its own theme; rejected |
  | `emojibase-data` alone, our own picker | 18.0.0 | MIT | data 100 KB | none | as above | we would write search, the virtualized grid and grid keyboard navigation: more code than frimousse |

  Sizes: `gzip -c` of the published dist file or JSON; downloads: api.npmjs.org, last week. **Recommendation: approve `frimousse` 0.4.0, `emojibase-data` 18.0.0 and `unicode-segmentation` 1.13.3.** Nothing is installed until the user answers.
- **~~OQ-3~~ accepted by the user 2026-12-09: P.12 rewrites the four blocks.** Four GIVEN/WHEN/THEN blocks of built tests state the old behavior: `tests/pages_api.rs:74-79` ("Index"), `:412-416` ("an icon outside the list"), `tests/pages.rs:143-148` ("Index"), `:566-569` ("outside the list … every icon of the list"). The user's rule keeps criterion comments unedited. Recommendation: let P.12 rewrite those four blocks to the amended AC-1 and AC-9, because the user's decisions changed the criteria themselves; keeping them over changed assertions leaves them false. Alternative: keep the old tests' blocks and add new tests beside them, deleting only the assertions (the old blocks then describe nothing).

Closed:

- ~~Where does a page's URL live?~~ `/$workspace/pages/<slug>-<page_id>` (user 2026-12-09), home-independent; the id alone finds it.
- ~~When is the index page created?~~ On first read: find without a lock, create under `lock_workspace` with `ON CONFLICT DO NOTHING`.
- ~~What is its title?~~ "Overview" (user 2026-12-09), editable; the term stays "Index page".
- ~~How do we tell app pages from MCP pages for discard?~~ `discardable`, set only by an app create with no title and no body.
- ~~How is "one emoji" validated?~~ `is_one_emoji`: an emoji start char, ≤ 16 code points, one grapheme cluster (user 2026-12-09 chose the full set).
- ~~Does migration `000027` change?~~ No: the 16-code-point check already fits every emoji.
- ~~What does a stale slug do?~~ The page opens and the address is replaced with the canonical one.
- ~~Does a comment link count as "Linked from" or "Mentioned in"?~~ Yes, as its issue, once.
- ~~Do plain issue keys still count?~~ Yes, `write_links` and the backfill keep the `mentions.rs` rules.
- ~~Does the links index hold epic targets?~~ No; epic chips come from `link-targets?ids`.
- ~~1.5 s debounce?~~ The editor's 1 s idle commit; no new prop. ~~Search language?~~ `'simple'` with prefix match, no stemming.
- ~~The four tables, `files.page_id` and the five glossary entries.~~ Approved by the user exactly as written, 2026-12-09.
- ~~Does a read-only key's GET write?~~ Only the empty index page, once per home; accepted.
- ~~May the hourly job delete an open blank page?~~ Yes, accepted: it holds nothing.
- ~~Is a stale title or icon PATCH checked?~~ No, last write wins; accepted.

## Self-consistency check (2026-12-09)

- `pages` columns match `Page` (13 fields). `PageSummary` and `PageSummaryData` have the same 11 fields: `page_id` (= `id`), `project_id`, `home` (computed), `is_index`, `title`, `icon`, `version`, `author_id`, `created_at`, `updated_at`, `deleted_at`. `PageDetail` adds `body` (nullable on the wire, merged to `string` in `PageDetailData`), `discardable`, `epics`; no `links` in Rust, TS, API or MCP. `PageEpic` = `PageEpicData` (5 fields).
- `NewPage` (4 fields) and `PageChange` (5 fields) match the API table and TS `PageChange`; `base_version` is required with `body` in "Decided", the Rust comment, the API table, the MCP table, AC-4 and AC-18. `PageConflict` (`message`, `version`, `body`) matches TS, flow 4 and `pageConflict()`.
- `LinkTarget` (`id`, `kind`, `title`, `home`, `state`) is the same in Rust and TS; `LinkKind` and `LinkState` have two variants each in both. `LinkedFrom` (`pages`, `issues`) and `LinkedPage` (4 fields) match TS. `link_targets` takes ids in the Rust block, the connection notes, the API table and AC-12.
- Constants used in prose all exist in a code block: `TRASHED_PAGE_RETENTION_DAYS`, `BLANK_PAGE_MAX_AGE_HOURS`, `PAGES_PER_LIST`, `PAGE_SEARCH_RESULTS`, `SEARCH_TERMS`, `SEARCH_MIN_WORD_CHARS`, `SEARCH_RANK_WINDOW`, `ICON_MAX_CHARS` (16 = `pages_icon_check`), `COMBINING_KEYCAP`, `PAGE_ID_CHARS` (36), `MAX_EMOJI_VERSION` (15); `MAX_SLUG_LENGTH` (48) is the existing one in `slug.ts`; `PAGE_ICONS` is deleted by P.12 and named only in "Current state", the Rust block note and P.12; `LINKS_PER_BODY` (Rust and TS, both 200), `LINKED_FROM_RESULTS`, `PAGE_SUGGESTIONS`, `EPIC_SUGGESTIONS`, `TITLE_CANDIDATES`, `SEARCH_DEBOUNCE_MS`; `SEARCH_QUERY_CHARS` is the existing one (`relations.rs:18`, made `pub` in the Rust block). The numbers in prose, SQL, Security and ACs (200, 20, 50, 5, 1000, 30 days, 1 h, 150 ms, 2 chars) match them.
- Every function named in prose is in a code block: `index_page`, `create_page`, `update_page`, `trash_page`, `restore_page`, `delete_page_forever`, `discard_page`, `purge_trashed_pages`, `discard_blank_pages`, `search_pages` (with `home`), `favorite_pages`, `set_favorite`, `epic_pages`, `attach_epic_page`, `detach_epic_page`, `claim_page_files`, `write_links`, `link_targets`, `search_link_targets`, `linked_from`, `mentioned_in`, `resolve_page_titles`, `page_summaries`, `page_detail` (with `known_version`), `find_page`; TS `api` (options), `useLiveFetch` (model list, `keepPrevious`), `parsePagesSearch`, `pageConflict`, `useLinkChips` (texts). Existing symbols reused: `find_project`, `contains_pattern`, `clearable`, `delete_orphan_reference`, `delete_epic`. `is_named_by_another_body` is a rename in `files.rs`, named in "Decided" and P.3.
- Change models `pages`, `page_favorites`, `epic_pages` appear in "API" and "How the pieces connect"; each reader's model list is in the "Readers" line and matches "Decided" (freshness).
- Hooks and blocks in the TS block each have a user: `usePage` (`PageScreen`), `useIndexPage` (`HomeIndex`), `useHomePages` (`HomePages`), `useFavoritePages` (`FavoritePages`), `useLinkedFrom` (`PageAside`), `usePageActions` (screens, menus), `useLinkSearchSource` and `useLinkChips` (`PageDocument`, `IssueMain`, `CommentBox`, `EpicMain`), `PageList` and `PageFilters` (`HomePages`), `parsePagesSearch` (both `all` routes).
- Routes in "Decided" (URLs), "Routes", Mockups, flows and P.9 are the same four new files, the page route being `pages.$page_ref.tsx`. `pageRef`, `pageIdFromRef` and `pageLink` (TS block) each have a user: chips (L.4) use `pageRef`; `PageScreen` (P.9) uses `pageIdFromRef` and `pageLink`; `PageList` (P.8), `FavoritePages` and Copy link (P.10), `GoToPageDialog` (L.5), Linked from (L.4) and `EpicPages` (E.2) use `pageLink`. `PageLinkTarget` is structural (lib never imports a feature); its four fields exist on `PageSummaryData`, so a summary passes as is.
- Icons: `is_one_emoji` (Rust block) is called by `ensure_icon`, which "Decided" (icons), "API", Security, AC-9, P.12 and A.2 name; its message "Pick one emoji." is the same in all of them. `EmojiPickerProps` (6 fields, no `options`) matches "Library first", P.7 (four labels) and P.13; `resolveEmojiData` is in the TS block, "Decided" (data) and P.13. The packages it needs are only in OQ-2 and P.12/P.13.
- Index title "Overview" appears in "User decisions (2026-12-09)", "Decided", the Rust block note, flow 1, AC-1, the mockup and P.12; "Index" remains only as the glossary term "Index page" and in the old criterion blocks named in OQ-3.
- ACs to tasks: AC-1 P.2, P.4, P.9, P.12; AC-26 P.8, P.9, L.4; AC-9 also P.12, P.13; AC-22 and AC-23 also P.13; AC-2 P.3, P.4, P.9; AC-3 P.2, P.6, P.7; AC-4 P.2, P.4, P.6, P.7; AC-5 P.3, P.4, P.8, P.9; AC-6 P.2, P.6, P.8, P.9; AC-7 P.2, P.4, P.7; AC-8 P.3, P.4, P.10; AC-9 P.2, P.4, P.5, P.7; AC-10 P.3, P.4; AC-11 L.3, L.4; AC-12 L.1, L.2, L.3, L.4; AC-13 L.1, L.2, L.4; AC-14 L.1, L.2, L.4; AC-15 L.1, L.2, L.5; AC-16 P.2, E.1, E.2; AC-17 L.1, L.2, E.2; AC-18 A.2; AC-19 A.1, A.2; AC-20 P.4, L.2, E.1, A.2; AC-21 P.1, L.1; AC-22 P.5, P.7, P.8, P.9, P.10, L.4, L.5, E.2; AC-23 P.5, P.7, P.8, L.4, L.5; AC-24 P.10; AC-25 P.7, P.10. Every task names at least one AC except P.1 (AC-21), P.11, L.6, E.3 and A.3, which are live tests of named flows.

## Review record

- 2026-12-08: draft by an opus worker from the user's decisions of 2026-12-08.
- 2026-12-09: the user approved the schema and the glossary exactly as written.
- 2026-12-09: independent review (1 blocker, 7 major, 19 minor). Applied by the planner, all accepted: B1 chips resolve by id through `link-targets?ids` (no `links` on payloads); M1 epic descriptions get chips and the `[[` source, epics are not link sources (OQ-1 for the user); M2 `tests/mentions.rs` passes unchanged in L.1 and reads `.issues` in L.2, backfill SQL shared through `database/backfills/links.sql` (a file, not a const, so the migration stays free of app code); M3 two-char words, a 200-row rank window, an EXPLAIN test, debounced suggestions; M4 one `…/all` route with a Trashed filter, a search field and Clear filters; M5 `api()` `keepalive`, `ApiError.body`, a cached token for `pagehide`; M6 P split into P.2–P.10 under 400 lines, `PageDetail.epics` in P.2, E.1 after L.2, `useLiveFetch` model list in P.6, A.1 after dn-1ib.17; M7 `index_page` finds first and creates under the lock with `ON CONFLICT DO NOTHING`; minors: citations refreshed (Facts committed, MCP lines by symbol, `relations.rs:17-18`, `contains_pattern` already `pub`, task ids), epic search through `contains_pattern`, MCP `base_version` with `body`, icon `none`, `page_search` home filter, empty-query result, batched title resolution skipping code, file conditions and change, `is_named_by_another_body` measurement, purge and `delete_epic` changes, `find_project` on move, freshness models, `known_version` for the saving tab, two `page_summaries` shapes, extraction-first backfill, `wiki.index.tsx`, `features/issues` exports, discard of an open blank page accepted, Favorites cost in every tab, AC-24 and AC-25, title-only last-write-wins accepted. Self-consistency check rerun.
- 2026-12-09: amended for the user's decisions of 2026-12-09 (index title "Overview", the full emoji set, `<slug>-<id>` URLs): new P.12 and P.13, AC-26, OQ-2 and OQ-3 open. Self-consistency check rerun.
