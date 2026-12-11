# Denrei agent surface (inventory from code)

Checked 2026-12-11 on `main`. Every fact cites file:line. Status markers come from `FEATURES.md`: Built (✅), Building (🚧), Planned (📋), Deferred (💤). "Spec only" means the fact exists in `docs/` but no code in `src/` or `ui/` backs it.

## 1. MCP surface

### 1.1 Endpoint and transport

- One endpoint, `POST /mcp`, in the route group with `LimitBody` 512 KiB, `authenticate_token`, `reject_nul_bytes` (`src/routes/oauth.rs:16`, `:29-35`). There is no `/mcp/readonly` route; the spec names one (`docs/spec/mcp-server.md:7`), code does not have it.
- Protected-resource metadata at `/.well-known/oauth-protected-resource/mcp` (`src/routes/oauth.rs:21`). A missing or bad bearer token gets 401 with `WWW-Authenticate: Bearer resource_metadata="<app>/.well-known/oauth-protected-resource/mcp"` (`src/http/principal.rs:118-131`, `:141-143`). Only tokens starting with the token prefix are read (`src/http/principal.rs:136-139`).
- Transport: rmcp `StreamableHttpService`, stateless (`NeverSessionManager`), JSON responses, `with_legacy_session_mode(false)`, allowed hosts and origins from `APP_URL` (`src/http/mcp/mod.rs:43-58`).
- `ServerConfig` advertises `enable_tools()` only, server name `denrei` and the crate version (`src/http/mcp/mod.rs:281-285`). No `instructions` string. No resources, prompts or subscriptions handler exists in `src/http/mcp/`; the `denrei://` resources in the spec (`docs/spec/mcp-server.md:52`) are not implemented.
- The CLI points clients at `<url>/mcp` (`src/cli.rs:217`). The Connect screen does the same (section 4).

### 1.2 Auth, scope and project limits

- Token kinds: API key (`TokenKind::Key`, no `client_id`) and OAuth access token (`TokenKind::Access`, with `client_id`). Refresh tokens are rejected here (`src/http/principal.rs:50-56`). A token is live when not revoked and not expired (`:58-62`). The token's user must be a non-removed member of the connection's workspace (`:64-73`).
- Scope: `connection.scope == "write"` means write; anything else is read (`src/http/principal.rs:36-40`). The UI offers "Read" and "Read and write" (`ui/src/features/settings/connections/ConnectionsSection.tsx:21-23`).
- Read-only keys: `tools/list` hides write tools (filter in `list_tools`, `src/http/mcp/mod.rs:287-301`). Calling a write tool anyway returns a tool error with text `This key is read-only.` (`src/http/mcp/mod.rs:41`, `:303-314`). Write tools are those without `read_only_hint = true` (`src/http/mcp/mod.rs:322-326`).
- Project limits: a connection may carry `project_ids`; `ProjectScope::Only` restricts every tool to those projects, `All` means no limit (`src/http/principal.rs:79`, `src/actions/projects.rs:45-68`). An out-of-scope project is reported as `Unknown project 'KEY'.` or `Not found.` (`src/http/mcp/mod.rs:215-220`, `:128-134`). Wiki pages (no project) are only allowed with `All` (`src/actions/projects.rs:64-68`, `src/http/mcp/pages.rs:151-160`).
- Actor: every write records the connection's user (the agent member) as the activity actor; `on_behalf_of` is never set by MCP (`src/http/mcp/issues.rs:321`, `:335`, `src/actions/activity.rs:35-50`, `src/http/mcp/mod.rs` has no `on_behalf_of`). `reporter_id` is always `None` from MCP (`src/http/mcp/issues.rs:315`).

### 1.3 Error shape

- Tool failures are not JSON-RPC errors. They return `CallToolResult::error` with one text block, so the agent sees `isError: true` (`src/http/mcp/mod.rs:92-95`).
- Mapping (`src/http/mcp/mod.rs:60-84`): validation errors become `field: message` joined with `; `; a 404 becomes `Not found.`; a 403 becomes `Forbidden.`; anything else logs and returns `Something went wrong.`. Parse errors use `<field> must be ...` (`:149-151`).
- Invalid enum text lists the valid names, for example `Unknown status 'X'. Valid: Backlog, Todo, ....` (`src/http/mcp/mod.rs:204-213`).
- `page_update` conflict is a structured error, not text: `{message, version, body}` (`src/http/mcp/pages.rs:353-357`).
- Successful replies are structured JSON (`reply`, `src/http/mcp/mod.rs:100-102`).

### 1.4 Name resolution (applies to all tools)

- Project keys are case-insensitive: stored uppercase, looked up with `to_uppercase()` (`src/actions/projects.rs:41-43`).
- Issue keys are `KEY-n`, split on the last `-`; the number must parse as i32 (`src/actions/issues.rs:319-325`). Deleted issues are invisible to MCP (`src/http/mcp/mod.rs:215-230`, filter `deleted_at.is_none()`).
- Status, label and member names: case-insensitive match within the project (`pick`, `src/http/mcp/mod.rs:204-213`). Statuses are per project; labels are usable labels of the project plus workspace labels (`src/http/mcp/mod.rs:243-259`, `src/actions/labels.rs`). Names are not unique across projects for `issue_list {status}`: the match is across all listed projects (`src/http/mcp/issues.rs:213-232`).
- `me` means the caller (`CALLER`, `src/http/mcp/mod.rs:40`, `parse_member` `:181-186`). `none` clears a nullable field (`CLEAR`, `:39`, `clearable` `:170-179`). Omitted fields are left unchanged in every `*_update` tool.
- Ids are UUIDs. Page ids are "the last 36 characters of a page URL" (`src/http/mcp/pages.rs:222-223`); an id that does not parse gives `<field> must be an id.`.
- Member ids for `assignee`/`delegate`/`lead` come from `project_get` `members`. Epic ids come from `project_get` `epics` (`src/http/mcp/epics.rs:49-51`).

### 1.5 Tool inventory (24 tools)

Count: 24 registered, 8 read-only (`read_only_hint = true`), 16 write. Routers are merged in `Denrei::new` (`src/http/mcp/mod.rs:269-279`).

Enum and limit notes used below:
- Issue type: `bug`, `task` (`src/models/issue.rs:9-12`, `src/http/mcp/mod.rs:200-202`).
- Priority: `urgent`, `high`, `medium`, `low`, `none`. Stored as an integer 0-4 with `none`=0, `urgent`=1, `high`=2, `medium`=3, `low`=4 (`src/actions/issues.rs:137`, `:32-33`, `src/http/mcp/mod.rs:192-198`). Output strings come from the same array (`src/actions/issues.rs:240`).
- Hue: `red, orange, amber, green, teal, blue, indigo, purple, pink`; default `indigo` (`src/models/project.rs:9-19`, `src/http/mcp/epics.rs:20-25`, `:143`, `src/http/mcp/labels.rs:243`).
- Relation kind: `blocks`, `blocked_by`, `related`, `duplicate_of` (`src/actions/relations.rs:140-145`, `src/http/mcp/relations.rs:271-273`).
- Memory kind: `decision, constraint, user, metric, risk, question` (`src/models/agent_memory.rs:9-16`, `src/http/mcp/memories.rs:62-67`).
- Status category (not settable by MCP): `backlog, unstarted, started, completed, canceled, duplicate` (`src/models/status.rs:9-16`).

#### Projects

| Tool | Access | Parameters | Returns | Notes |
|---|---|---|---|---|
| `project_list` | read | none | `{projects: [{project_id, key, name, hue}]}` (`src/http/mcp/issues.rs:179-184`, `src/actions/projects.rs:19-33`) | Limited to the connection's projects. |
| `project_get` | read | `project` (key, required) | `{statuses: [{name, category}], labels: [name], members: [...], epics: [...]}` (`src/http/mcp/issues.rs:186-201`) | Statuses are the only way to learn valid status names. |

#### Issues

| Tool | Access | Parameters | Returns | Notes |
|---|---|---|---|---|
| `issue_list` | read | `project?` key, `status?` name, `assignee?` (member id, `me`, `none`), `delegate?` (agent id or `none`), `epic?` (id or `none`), `parent?` (key or `none`), `query?` (title or key substring), `filter?` (`open`, `ready`, `blocked`), `limit?` 1-100, default 50 | `{issues: [IssueSummary]}` (`src/http/mcp/issues.rs:83-109`, `:203-284`) | Ordered by `updated_at` desc, `id` desc. `ready` sorts by priority first (section 4.5). No cursor. |
| `issue_get` | read | `key` | `{issue, description, comments, relations}` (`src/http/mcp/issues.rs:286-300`) | `description` is raw markdown. |
| `issue_create` | write | `project` (required), `title` (required), `type` (required: `bug`/`task`), `description?`, `status?`, `assignee?`, `delegate?`, `labels?` (names, max 20), `priority?`, `epic?` (id), `parent?` (key) | `{issue, description}` (`src/http/mcp/issues.rs:117-140`, `:302-334`) | Status defaults to the project's first backlog status (`src/actions/issues.rs:509-522`). Delegate must be an agent member (`src/actions/issues.rs:532`). |
| `issue_update` | write | `key` (required), `title?`, `description?`, `status?`, `assignee?`, `delegate?`, `labels?` (replaces the set), `type?`, `priority?`, `epic?`, `parent?` | `{issue, description}` (`src/http/mcp/issues.rs:142-165`, `:336-373`) | `labels` replaces all labels; labels are written after the issue update in a second call (`:368-370`), not in the same transaction. |
| `comment_create` | write | `key`, `body` (required, markdown), `parent_comment_id?` (top-level comment id only) | `{comment}` (`src/http/mcp/issues.rs:375-396`, `src/actions/comments.rs:22-32`) | Replies allowed one level deep (`GLOSSARY.md:83-84`). |

`IssueSummary` fields (`src/actions/issues.rs:146-158`): `key, title, type, status (name), priority (string), assignee {user_id, name}, delegate {user_id, name}, labels [names], epic, parent (key), updated_at`.

Not exposed by any issue tool: due date (spec `docs/spec/issues-and-epics.md:8`; no field in `IssueCreateParams`/`IssueUpdateParams`), apps, releases, git links, subscribers, reporter, files, attachments, reactions, delete/restore (section 4.6).

#### Epics

| Tool | Access | Parameters | Returns | Notes |
|---|---|---|---|---|
| `epic_get` | read | `epic_id` | `{epic, issues (≤100), pages}` (`src/http/mcp/epics.rs:102-124`) | Issues list uses the same `IssueSummary`. |
| `epic_create` | write | `project` (required), `title` (required, ≤255), `description?` (≤100000), `lead?` (member or `me`), `start_date?`, `target_date?` (YYYY-MM-DD), `hue?` | `{epic}` (`src/http/mcp/epics.rs:66-81`, `:126-150`) | Hue default `indigo`. |
| `epic_update` | write | `epic_id`, `title?`, `description?`, `lead?` (member, `me`, `none`), `start_date?`, `target_date?` (date or `none`), `hue?` | `{epic}` (`src/http/mcp/epics.rs:83-98`, `:152-181`) | Epic state is derived, cannot be set (`docs/spec/issues-and-epics.md:23`). |
| `epic_page_add` | write | `epic_id`, `page` (page id) | `{pages}` (`src/http/mcp/epics.rs:58-64`, `:183-191`) | Adding twice changes nothing (tool description). |
| `epic_page_remove` | write | `epic_id`, `page` | `{pages}` (`:193-201`) | The page itself stays. |

Epic view fields (`src/actions/epics.rs:64-78`): `epic_id, project_id, title, description, lead_id, start_date, target_date, hue, state (planned|in_progress|done), counted_issues, completed_issues`.

#### Labels

| Tool | Access | Parameters | Returns | Notes |
|---|---|---|---|---|
| `label_create` | write | `name` (required, ≤64), `project?` (key; required when the key is project-limited), `group?` (≤64), `description?` (≤1000), `hue?` | `{label}` (`src/http/mcp/labels.rs:215-251`) | No `project` means workspace-wide. Workspace cap 1000 labels (`src/actions/labels.rs:16`, `:106-110`). Names are unique: `bug` after `Bug` is refused (`tests/mcp_labels.rs:93`). |

#### Relations

| Tool | Access | Parameters | Returns | Notes |
|---|---|---|---|---|
| `relation_add` | write | `key`, `kind` (`blocks`, `blocked_by`, `related`, `duplicate_of`), `other` (key) | `{relations}` (`src/http/mcp/relations.rs:261-295`) | Both issues must be in scope (`:280-281`). Relation is stored from the blocker's side (section 4.4). |
| `relation_remove` | write | same | `{relations}` after removal (`:297-315`) | Removing a missing relation is not an error (`tests/mcp_relations.rs:101`). |

#### Pages (wiki)

| Tool | Access | Parameters | Returns | Notes |
|---|---|---|---|---|
| `page_search` | read | `query` (required; empty lists newest edited), `home?` (key or `wiki`) | `{pages: [{page_id, parent_id, title, home, version}]}` (`src/http/mcp/pages.rs:213-219`, `:269-293`) | No body. Use `page_get` for body. |
| `page_get` | read | `page` (id) | `{page: PageSummary, body, full_width, children}` (`src/http/mcp/pages.rs:202-211`, `:295-303`) | `children` are subpages in order. |
| `page_create` | write | `home?` (key or `wiki`; omit with `parent`), `parent?` (page id; page lands last under it, in the parent's home), `title` (required, ≤255), `body?` (≤100000 markdown), `icon?` (one emoji) | `{page, body, full_width, children}` (`:227-238`, `:305-321`) | A subpage stays in its parent's home (`src/http/mcp/pages.rs:191-197`). Neither `home` nor `parent` is an error (`:186-189`). |
| `page_duplicate` | write | `page` | same page reply for the copy (`:323-333`) | Title gets " (copy)". Copies title, icon, body, full width; not subpages (`docs/spec/pages-wiki.md:57`). |
| `page_update` | write | `page`, `base_version?` (required when body changes), `title?`, `body?`, `icon?` (emoji, or `none` to clear), `full_width?` | page reply, or structured conflict `{message, version, body}` (`:240-253`, `:335-359`) | Body edits check version (`src/actions/pages.rs:664-667`). Tool description says "Changing the body needs base_version" (`:335`). |
| `page_move` | write | `page`, `home?`, `parent?` (page id or `none`), `after?` (sibling id or `none`) | page reply (`:255-265`, `:361-394`) | At least one of `home`, `parent`, `after` is required (`:364-366`). Omit `after` to go last. |

`PageSummary` fields (`src/actions/pages.rs:32-45`): `page_id, parent_id, home, title, version, project_id, icon, sort_order, author_id, created_at, updated_at, deleted_at`.

Page limits: title ≤255, body ≤100000 characters, icon one emoji (`src/actions/pages.rs:26-27`, `:117-130`, `:528`). Page id in `[[page:<id>]]` links must exist (section 3).

#### Agent memories

| Tool | Access | Parameters | Returns | Notes |
|---|---|---|---|---|
| `memory_record` | write | `project` (required), `text` (required, ≤2000, "one sentence"), `kind` (required), `pinned?` (default false), `supersedes?` (memory id), `source_issue?` (key), `source_comment_id?`, `source_epic_id?` | `{memory}` (`src/http/mcp/memories.rs:17-36`, `:80-103`, `src/actions/agent_memories.rs:130-139`) | A memory already replaced cannot be replaced again (`src/actions/agent_memories.rs:299-301`). |
| `memory_list` | read | `project` (required), `kind?`, `pinned_only?`, `query?` (words), `include_superseded?` (default false), `limit?` 1-200, default 100 | `{memories: [MemoryView]}` (`src/http/mcp/memories.rs:38-54`, `:105-120`) | Order: pinned first, newest first (`src/actions/agent_memories.rs:183`). |
| `memory_forget` | write | `memory_id` | `{forgotten: id}` (`:56-60`, `:122-128`) | A memory it replaced becomes current again (tool description). |

`MemoryView` fields (`src/actions/agent_memories.rs:67-78`): `memory_id, project_id, kind, text, is_pinned, author {user_id, name}, source, superseded_by, created_at, updated_at`.

### 1.6 Tool list by access

- Read-only (8): `project_list`, `project_get`, `issue_list`, `issue_get`, `epic_get`, `page_search`, `page_get`, `memory_list`.
- Write (16): `issue_create`, `issue_update`, `comment_create`, `epic_create`, `epic_update`, `epic_page_add`, `epic_page_remove`, `label_create`, `relation_add`, `relation_remove`, `memory_record`, `memory_forget`, `page_create`, `page_duplicate`, `page_update`, `page_move`.

## 2. Domain model

Marker per item is from `FEATURES.md`.

- **Workspace** — Built. Slug in URLs; members and projects belong to it (`GLOSSARY.md:6-9`). Marker: ✅ Create a workspace (`FEATURES.md:15`).
- **User and member** — Built. An agent is a user with `UserKind::Agent` (`src/actions/issues.rs:364`). Members have a role (`owner`, `admin`, `member`); the MCP path does not check role (section 4.1). Removed members keep the record (`GLOSSARY.md:15-17`).
- **Project** — Built. Owns statuses, labels, key, epics, pages; every issue is in one project (`GLOSSARY.md:31-34`). Seeded statuses (`src/http/handlers/projects.rs:18-25`). Marker: ✅ (`FEATURES.md:21`).
- **Project key and issue key** — Built. Key uppercase; issue key `KEY-n`, number per project (`src/models/issue.rs:19`, `src/actions/issues.rs:319-325`).
- **Issue types** — Built. `bug`, `task` only; labels cover the rest (`src/models/issue.rs:9-12`, `GLOSSARY.md:54-58`). ✅ (`FEATURES.md:37`).
- **Statuses and categories** — Built. Section 4.1.
- **Priority** — Built. Section 1.5 enum; `none` sorts last for `ready` (`src/http/mcp/issues.rs:271-275`).
- **Labels** — Built. Workspace or project scope, group, hue, description, archive and merge per UI (`FEATURES.md:47`). ✅ Labels (`FEATURES.md:47`). Max 20 per issue (`src/actions/labels.rs:17`, `:146-155`).
- **Epics** — Built. Title, description, lead, start/target date, hue; state derived (`docs/spec/issues-and-epics.md:23`, `src/actions/epics.rs:64-78`). ✅ (`FEATURES.md:25`). Epic comments exist in the model (`src/models/epic_comment.rs`) but no MCP tool.
- **Sub-issues (parent)** — Built. `parent` is a key; the parent must be in the same project, not deleted, and not create a cycle (`src/actions/issues.rs:374-400`). ✅ (`FEATURES.md:50`).
- **Relations** — Built. Section 1.5, storage section 4.4. ✅ (`FEATURES.md:51`).
- **Pages and Wiki** — Building. Nested pages exist in data (migration `database/migrations/0001_01_01_000030_nest_pages.rs`, `parent_id` in `page_create`); `FEATURES.md:31` still lists page nesting as Planned, so the marker and code disagree. Full width and duplicate are Built (`FEATURES.md:29-30`). Pages attach to epics (`epic_page_add`), marker 🚧 (`FEATURES.md:26`).
- **Comments** — Built, with one reply level. Reactions and files are in the model (`src/actions/comments.rs:22-32`) but not exposed by MCP. ✅ (`FEATURES.md:46`).
- **Activity** — Built. Append-only; actor is the connection user; `on_behalf_of` column exists, never set (`src/models/activity.rs:12`, section 1.2). Issue updates write `issue.changed` with old/new values (`src/actions/issues.rs:645-677`).
- **Project memory (agent memory)** — Built. Kinds, pinned, supersedes, sources; section 1.5. ✅ (`FEATURES.md:74`).
- **Mentions** — Partly built. The editor has a "Mention someone" source for users (`ui/src/features/issues/issue-references.tsx:23-25`), but no `[[user:…]]` token is stored server-side (`database/backfills/links.sql` extracts only issue keys; `src/actions/links.rs` only `page`, `epic`). Mention notifications are Planned (`FEATURES.md:55`, notifications 📋). Pages: "mentions in pages notify nobody" (`docs/spec/pages-wiki.md:51`).
- **Agents vs humans** — Built. Agent is a member whose user kind is agent; delegate must be an agent (`src/actions/issues.rs:532`, `:627`). Agent OAuth and MCP ✅ (`FEATURES.md:68-69`).
- **Delegation (delegate field)** — Built as a field only. Setting `delegate` does not start a session or notify anyone: no session, webhook or notification code exists (section 4.3). Spec: `docs/spec/agents-and-delegation.md:69-75`.
- **Runners** — Building. `src/runner.rs`, `src/http/handlers/runner.rs` (367 lines). 🚧 (`FEATURES.md:71`). No MCP tool.
- **Sessions (agent chat)** — Building in UI only. `ui/src/features/sessions` exists; no session model under `src/models/` and `src/http/handlers/sessions.rs` is user login/logout (`src/http/handlers/sessions.rs:43`, `:76`). 🚧 (`FEATURES.md:75`). No MCP tool.
- **Todos, acceptance criteria, input requests** — Spec only (`docs/spec/todos-acceptance-requests.md`). No model or tool in `src/`. Not in `FEATURES.md`: treat as Planned.
- **Inbox** — Planned. `FEATURES.md:81`, notifications 📋 (`FEATURES.md:55`). No code.
- **Workflows, loops** — Spec only (`docs/spec/workflows.md`, `docs/spec/loops.md`). Not in `FEATURES.md`; Planned.
- **Facts** — Plan only (`docs/plans/mcp-addons.md:440`). No `facts` code (`rg facts src` empty). Planned.
- **References and mockups** — References model and view exist (`src/actions/references.rs:11-21`), ✅ References on the issue page (`FEATURES.md:54`). No reference or mockup MCP tools (spec `docs/spec/mcp-server.md:33-41`).
- **Releases, cost, due date, git** — Planned (`FEATURES.md:32`, `:48`, `:53`, `:56` for git 💤). No MCP tools.
- **Soft delete** — Built in the UI and HTTP handlers (`src/http/handlers/issues.rs:166`, `src/http/handlers/issue_restores.rs:21`); 30-day purge ✅ (`FEATURES.md:39`). No MCP tool (section 4.6).
- **Live sync** — Built. Change counter and hub (`src/sync.rs:26-35`, `FEATURES.md:86`). Agents do not consume it through MCP.

## 3. Markdown

### 3.1 Storage and rendering

- The backend stores markdown as plain text. The Rust side has no markdown parser or HTML sanitizer: `rg markdown src` returns only doc comments and tool field descriptions (`src/http/mcp/issues.rs:124`, `:147`, `:171`).
- Rendering and editing are client side in `packages/denrei-editor` on TipTap with the `@tiptap/markdown` extension (`packages/denrei-editor/src/extensions.ts:1-61`).
- Links: only `http`, `https`, `mailto` are allowed (`packages/denrei-editor/src/syntax.ts:7`, `extensions.ts:44`). Links do not open on click.
- Headings levels 1-3; task lists (`extensions.ts:40-47`). Code blocks with highlighting (`CodeHighlight`, `code-highlight.ts`), Mermaid (`mermaid.ts`, `MermaidDiagram.tsx`), callouts, toggles, tables (`rich-block-nodes.tsx`, `extensions.ts:53-56`). Underline off, code block replaced by the richer one (`extensions.ts:40-44`).
- Color codes (`color-code.ts`).
- Media: `![name](file:<uuid>)` block tokens (`packages/denrei-editor/src/syntax.ts:20-21`). Files are uploaded through the app, not through MCP (`ui` upload path; no MCP upload tool).
- Embeds: YouTube, Vimeo, Loom and Figma URLs by host (`packages/denrei-editor/src/embed.ts:9-59`). Other URLs are plain links.
- Editor tests: `packages/denrei-editor/src/markdown.test.ts`, `embed.test.ts`.

### 3.2 Denrei tokens in text

- `[[kind:id]]` reference tokens, id is a UUID or a title-based key. Regex: `REFERENCE_TOKEN` (`packages/denrei-editor/src/syntax.ts:5`). Kinds in the UI: `page`, `epic` (`ui/src/features/issues/links-data.ts:13`), plus the mention source.
- `[[page:Title]]` is resolved on write by the server (`resolve_page_titles`, `src/actions/links.rs:317-350`). Applied to `issue_create`/`issue_update` description, `comment_create` body, `epic_create`/`epic_update` description, `page_create`/`page_update` body (`src/http/mcp/issues.rs:309`, `:344`, `:379`, `src/http/mcp/epics.rs:131`, `:158`, `src/http/mcp/pages.rs:313`, `:342`). Tests: `tests/mcp_titles.rs:43`.
- Resolution rules: a title must match exactly one live page of the connection's scope, case-insensitively; zero or several matches is an error with candidates (`src/actions/links.rs:339-341`, `:404-412`). Max 200 links per body (`src/actions/links.rs:13`, `:327-331`). Titles max 255 chars and no `[`, `]` or newline inside (`:18`, `:501-515`). Text inside code spans and fences is skipped (`:440-500`).
- Bare `[[Title]]` without `page:` is converted to `[[page:<id>]]` by `link_page_titles` (`src/actions/links.rs:352-`); escaped form `\[\[Title\]\]` is also handled (`:397-412`).
- Issue keys in prose such as `DEN-12` are recorded as links for "Mentioned in" (`database/backfills/links.sql:9-30`, `write_links` mirrors it, `src/actions/links.rs:124`). They are not converted to chips by the server.
- Chips: page and epic chips show live titles; trashed pages show a "Deleted" or "Unknown page" chip (`ui/src/features/pages/PageReferenceChip.tsx:18-22`).

### 3.3 Size and caps

| Field | Cap | Source |
|---|---|---|
| MCP request body | 512 KiB | `src/routes/oauth.rs:16` |
| Issue title | 255 | `src/actions/issues.rs:29`, `:47` |
| Issue description | 100000 chars | `src/actions/issues.rs:31`, `:49` |
| Comment body | 100000 chars | `src/actions/comments.rs:18` |
| Epic title / description | 255 / 100000 | `src/actions/epics.rs:110-112`, `:123-125` |
| Page title / body | 255 / 100000 | `src/actions/pages.rs:117-130` |
| Page icon | one emoji, ≤16 chars | `src/actions/pages.rs:26`, `:528` |
| Label name / group / description | 64 / 64 / 1000 | `src/actions/labels.rs:51-56` |
| Labels per issue | 20 | `src/actions/labels.rs:17`, `:146-155` |
| Labels per workspace | 1000 | `src/actions/labels.rs:16` |
| Memory text | 2000 | `src/actions/agent_memories.rs:131`, `:144` |
| Issue list limit | default 50, max 100 | `src/http/mcp/issues.rs:26-27`, `:247` |
| Memory list limit | default 100, max 200 | `src/http/mcp/memories.rs:14-15`, `:116` |
| Epic issues in `epic_get` | 100 | `src/http/mcp/epics.rs:18` |
| `[[page:…]]` links per body | 200 | `src/actions/links.rs:13` |

Nothing in MCP strips HTML in markdown; rendering relies on the TipTap schema and the link allow list above.

## 4. Work-tracking workflow

### 4.1 Statuses and categories

- Each project seeds six statuses: `Backlog` (backlog), `Todo` (unstarted), `In Progress` (started), `Done` (completed), `Canceled` (canceled), `Duplicate` (duplicate) (`src/http/handlers/projects.rs:18-25`). Projects may hold more statuses (`src/models/status.rs:18-24`, `sort_order`); no MCP tool creates or edits statuses.
- Categories: `backlog, unstarted, started, completed, canceled, duplicate` (`src/models/status.rs:9-16`). Epic counting excludes canceled and duplicate (`docs/spec/issues-and-epics.md:23`, `GLOSSARY.md:45-48`).
- Issue `status` must belong to the issue's project (`ensure_status_in_project`, `src/actions/issues.rs:332-337`, `:614-615`).
- Transitions: none are enforced. `update_issue` accepts any status of the project (`src/actions/issues.rs:598-615`). No from→to table, no "Done gate" (the spec's criteria gate, `docs/spec/todos-acceptance-requests.md:18`, has no code).
- Who may move an issue: any connection with write scope, in a project it can see (`src/http/mcp/mod.rs:303-319`, `Caller::check` `:128-134`). Humans and agents use the same path. No role check was found in the issue handlers or actions (`rg policy src/http/handlers/issues.rs src/actions/issues.rs` finds none); `MemberPolicy` covers member management (`src/models/workspace_member.rs:22-28`).
- Epic state follows the issues automatically (`src/actions/issues.rs:640`, `epic_write_changes`).

### 4.2 Assignment, delegation and claiming

- Two fields: `assignee` (a person, accountable) and `delegate` (an agent) (`docs/spec/agents-and-delegation.md:68`, `src/actions/issues.rs:44-52`). `delegate` must be an agent member (`src/actions/issues.rs:532`, `:627`); `assignee` is not checked for kind.
- The spec says delegating without an assignee sets the delegator as assignee (`docs/spec/agents-and-delegation.md:68`). The MCP path passes `assignee` only when given (`src/http/mcp/issues.rs:313-314`, `:351`); I did not find code that adds the delegator, so treat the spec rule as unimplemented over MCP.
- No claim, lock or lease: `issue_update` takes a workspace-wide lock for the transaction (`lock_workspace`, `src/actions/issues.rs:588`) that serializes writes but is not a claim. Two agents can both set `delegate` to themselves; the last write wins. No compare-and-set on issue fields exists (only page bodies use `base_version`, `src/actions/pages.rs:664-667`).
- To take an issue safely an agent must read it, check `delegate` and `assignee`, then write, and accept that a race is possible. Start-of-work status changes (spec `docs/spec/agents-and-delegation.md:75`) are not implemented.
- Session start on delegation is spec only (`docs/spec/agents-and-delegation.md:69`); nothing fires when `delegate` is set.

### 4.3 Events and notifications on change

- Every issue update runs in a transaction, writes activity rows (`issue.changed` with `{field: [old, new]}` for `status_id`, `priority`, `assignee_id`, `delegate_id`, `epic_id`, `parent_id`, title and more, `src/actions/issues.rs:645-677`) and one sync change (`record_change`, `src/actions/issues.rs:680`, `src/sync.rs:27-35`). Create writes `issue.created` (`src/actions/issues.rs:569`).
- Sync changes feed the live socket for the UI (`FEATURES.md:86`). MCP clients do not subscribe; there are no MCP subscriptions or resource notifications (section 1.1).
- No webhook dispatch exists in `src/` (`rg -l webhook src` empty). No notification, inbox or email is sent on a status or delegate change. Notifications: Planned (`FEATURES.md:55`).
- An agent learns of changes only by polling `issue_list` or `issue_get`.

### 4.4 Blocked: relation, not status

- A blocker is a relation row with kind `blocks` whose source issue is the blocker. `relation_add {kind: "blocked_by"}` stores the reversed row (`src/actions/relations.rs:147-152`, `RequestedKind::names`).
- "Blocked" is therefore derived: an issue is blocked when a `blocks` relation points at it from an open, live issue. Open means the blocker's status category is `backlog`, `unstarted` or `started` (`src/http/mcp/issues.rs:32-39`, `OPEN_CATEGORIES` `:29`).
- There is no `blocked` status and no field on the issue.

### 4.5 The `ready` filter (issue_list)

- `filter=ready` = issue status category is `backlog` or `unstarted` AND no open blocker (`src/http/mcp/issues.rs:241`, `UNSTARTED_CATEGORIES` `:30`, `is_unstarted` `:45-47`, `open_blocker` `:32-39`).
- Consequence: an issue already in `In Progress` (started) is never "ready", even when unblocked. Use `status` to find started work.
- Sort: priority first, with `none` (value 0) mapped to 5 so it sorts last; ties by `updated_at` desc, then `id` desc (`src/http/mcp/issues.rs:271-279`).
- `filter=open` = categories backlog, unstarted, started (`:240`). `filter=blocked` = open and has an open blocker (`:242`). Any other value is an error (`:243`).
- Limit 1-100, default 50, no cursor (`:247`).

### 4.6 Delete and restore

- Soft delete sets `deleted_at` (`src/actions/issues.rs:422-`); callers are HTTP handlers only (`src/http/handlers/issues.rs:166`, `src/http/handlers/issue_restores.rs:21`). Restore is the inverse (`issue_restores.rs:21`). Purge after 30 days is a daily job (`FEATURES.md:100`).
- MCP has no delete or restore tool. Deleted issues are invisible to MCP (`src/http/mcp/mod.rs:215-230`, `src/http/mcp/issues.rs:225`, and deleted parents are rejected at `src/actions/issues.rs:382`).
- The other session is adding soft-delete MCP tools (DEN-167 to DEN-174, per coordinator). None is in the tree as of this check (`rg deleted_at src/http/mcp` shows only filters).

### 4.7 Sessions and acceptance requests

- Agent sessions: no model, table, action or MCP tool (section 2). The HTTP `sessions` handler is the login session. The UI folder `ui/src/features/sessions` exists (`FEATURES.md:75`, 🚧 backend after approval).
- Acceptance criteria, todos and input requests: spec only (`docs/spec/todos-acceptance-requests.md`). Nothing in `src/`; the Done gate does not exist (section 4.1).

### 4.8 Half-built or misleading tools

- None of the 24 registered tools is stubbed. Each runs a real action.
- Misleading descriptions to check before the skill relies on them:
  - `page_update` says body changes need `base_version` (`src/http/mcp/pages.rs:335`); the code checks it (`src/actions/pages.rs:664-667`), so this is accurate.
  - `issue_update` `labels` "replaces the issue's labels" (`src/http/mcp/issues.rs:155`) is accurate but runs after the issue write in a second step (`:368-370`).
  - `issue_create` ignores `reporter` (always `None`, `src/http/mcp/issues.rs:315`); the actor is the connection user.
  - `page_search` with `home` `wiki` requires a Wiki-visible connection (`src/http/mcp/pages.rs:151-156`).
  - `epic_get` lists at most 100 issues (`src/http/mcp/epics.rs:18`, `:114`) with no paging.
  - `label_create` with a project-limited connection requires `project` (`src/http/mcp/labels.rs:233-238`).
- Spec tools not registered (do not promise them in the skill): `search`, `release_*`, `app_list`, `build_list`, `environment_list`, `deployment_list`, `my_inbox`, `agent_inbox`, `agent_wait_for_work`, `session_get`, `activity_emit`, `plan_update`, `session_update`, `session_usage`, `request_input`, `evidence_*`, `criteria_claim`, `todo_update`, `reference_list/get`, `mockup_get`, `sentry_*`, `workflow_*`, `git_link_add`, `comment` replies on epics (`docs/spec/mcp-server.md:13-60`).

## 5. Connect an agent screen

- Route: `ui/src/routes/$workspace/connect.tsx:5-12`. It renders `ConnectAgent` with `mcpUrl = ${location.origin}/mcp`, under the header crumb "Connect an agent". Sidebar link at `ui/src/layouts/Sidebar.tsx:57`.
- Component: `ui/src/features/connect/ConnectAgent.tsx:21-33`. Shows an intro sentence, then three copyable snippets: the MCP URL; `claude mcp add --transport http denrei <url>` (`:26`); Codex, `codex mcp add denrei --url <url>` and `codex mcp login denrei` (`:27`). A note says the agent opens a browser to sign in and that Claude Code runs `/mcp` to start (`:28-30`).
- No API key is created on this screen. Keys and OAuth grants are created in Settings: `ui/src/routes/$workspace/settings/api-keys.tsx` and `ui/src/features/settings/connections/ConnectionsSection.tsx` (scope Read / Read and write, project limits, `:21-23`, `:63-`). The `New API key` dialog shows the token once (`ConnectionsSection.tsx:118`, input read-only).
- Stories: `ui/src/features/connect/ConnectAgent.stories.tsx`, `Connect.page.stories.tsx`.
- Skills or instructions over HTTP or MCP: none. `rg -il "skill|instructions" src ui/src` finds nothing relevant in the server; `get_info` has no instructions (`src/http/mcp/mod.rs:281-285`); no prompts or resources handler exists. The only skill files are the repo's own `.claude/skills` and `apm` modules, which are not served by Denrei.
- OAuth discovery: `/.well-known/oauth-authorization-server` and protected-resource metadata (`src/routes/oauth.rs:19-21`); the resource URL is `<app>/mcp` (`src/http/handlers/oauth.rs:161`). Device login for CLI agents is in `src/cli.rs` (`denrei login --device`, `src/cli.rs:26-30`, `:299`).

## 6. Gaps and surprises

### 6.1 Gaps a power user would hit

1. No cursor on `issue_list`, `page_search`, `memory_list` beyond 200; `epic_get` caps at 100 issues.
2. No status CRUD, no label update/archive/merge, no project create, no workspace reads beyond projects.
3. No due date, apps, releases, subscribers, git links, reactions, files, attachments on MCP.
4. No inbox, notifications, mention notifications, or "what changed since" query. Polling only.
5. No delete/restore (other session working on it).
6. No claim/lock: race between agents on `delegate`.
7. No transitions or Done gate; any writer can close or reopen any issue.
8. No agent-session, criteria, todo, reference, workflow or evidence tools (spec only).
9. Sub-issues: `parent` only by key; no child listing except through `issue_list {parent}`.
10. Pages: no `page_delete`; no version history read; trashing not exposed.
11. Epic comments: model exists, no tool.
12. `issue_get` returns comments but not reactions or files.
13. Relation read: relations appear only in `issue_get`; `issue_list` has no relation filter other than `blocked`/`ready`.
14. Memory: no update; replace by `supersedes` only; no `pinned` toggle tool (pinned only set on create, `src/http/mcp/memories.rs:25-27`).
15. Connect screen gives no skill, no instructions and no read-only URL.

### 6.2 Surprises for an agent

1. Tool errors are `isError` results, not protocol errors (section 1.3).
2. `issue_update` with `labels` is two writes (issue, then labels) and is not atomic (`src/http/mcp/issues.rs:336-370`).
3. `issue_list {status}` matches the name across every listed project; a name used in two projects returns mixed statuses (`src/http/mcp/issues.rs:213-232`).
4. `ready` excludes started issues (section 4.5).
5. `priority` is a name, not a number; `none` is the default and sorts last in `ready`.
6. `delegate` must be an agent; passing a human id gets a validation error (`src/actions/issues.rs:532`).
7. `assignee: "me"` assigns the agent itself (`src/http/mcp/mod.rs:183`).
8. `page_create` with both `home` and `parent` requires them to agree (`src/http/mcp/pages.rs:191-197`).
9. Page ids are the URL tail; a full URL fails with `page must be an id.` (`src/http/mcp/mod.rs:149-151`).
10. Relation removal on a non-existent link is not an error (`tests/mcp_relations.rs:101`).
11. A `[[Title]]` that matches two pages fails the whole write, even if other links are fine (`src/actions/links.rs:339-341`).
12. The `read_only_hint` filter hides write tools from `tools/list`, so a read key sees a smaller tool set (`src/http/mcp/mod.rs:287-301`).
13. Labels are created in the same call that attaches them only through `issue_create`; a label must exist before `issue_update` can use it (`tests/mcp_labels.rs:173-178`).
14. Epic `lead` and memory `author` are members; `author` in memory is the connection user.

### 6.3 Doc drift to fix before the skill ships

- `FEATURES.md:31` marks page nesting Planned while `parent` works through MCP and the migration exists.
- `FEATURES.md:69` says the MCP endpoint has "project, issue and comment tools"; it also has epics, labels, relations, pages and memories (24 tools).
- `docs/spec/mcp-server.md:13-60` lists tools that do not exist (section 4.8). The skill should use this file's list, not the spec's.
- `docs/plans/agent-access.md:263-` describes `/mcp` without read-only route; code matches the plan, the spec does not.
- `docs/spec/agents-and-delegation.md:68` says delegating without an assignee sets the delegator as assignee; the MCP path does not.
- `docs/plans/mcp-addons.md:55-81` says epic and relation tools are missing; they now exist (`src/http/mcp/epics.rs`, `relations.rs`).
