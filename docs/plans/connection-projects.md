# Plan: limit a connection to chosen projects

Status: reviewed 2026-12-09, ready to build. No code yet. Extends `docs/plans/agent-access.md` (approved).

## Decisions (approved by the user, 2026-12-09)

1. **The schema** (section "Schema"): one nullable `jsonb` column `project_ids`, an array of 1–100 project ids, on
   `connections` and on `oauth_codes`. `NULL` = all projects, including projects created later.
2. **The Wiki for a limited connection:** hidden (no read, no write, no search hit). Example: a Claude Code
   connection limited to PAY cannot read the Wiki page "Coding standards".
3. **Runners on a limited connection:** a runner whose connection is limited to PAY gets sessions only for PAY
   issues; an issue in WEB delegated to its agent waits as if the runner were offline. No runner protocol message
   changes (section "Runner sessions").

## Goal

A person can limit an MCP or API connection to chosen projects. Example: a Claude Code OAuth connection limited
to project PAY. Every MCP tool and every `/api` call through it acts only on PAY: lists show only PAY, an id
from another project answers not-found, and links and search do not show other projects. The default stays
"All projects", which includes projects created later.

## Why the old plan struck project limits, and whether that still holds

`docs/plans/agent-access.md:460` struck "per-agent project limits", and its UI table (`:345`) says the consent
page "drops the project picker". Both came with the first draft (commit `46b3502`, 2026-12-07) and no reason was
written down. The context of that draft explains the cut:

- The prototype picker (`../tasktracker/ui/src/features/auth/consent.tsx:174-215`) and its Agent access tab
  (`../tasktracker/ui/src/features/agents/AgentAccess.tsx`) limited an **agent**, which was then a credential
  ("Act as" on consent, agent keys).
- A token was the person, and "a token can do only what that person can do in the UI"
  (`agent-access.md:112`); every member sees every project (`GLOSSARY.md:25`). There was nothing to limit.
- MCP had seven tools; the MVP kept scopes to read and write.

The reason no longer holds for connections:

- The rework of 2026-12-07 made credentials person-only (`agent-access.md:15-22`). A limit belongs on the
  **Connection**, not on an agent. "Per-agent project limits" stays struck.
- MCP grew to 21 tools with writes on epics, pages, memories, labels and relations (`src/http/mcp/*.rs`), and
  runners will run agents unattended on a person's connection (`docs/plans/runner-protocol.md:143`).
- The user asked for it. The spec already expects it: "Admin picks allowed projects at install"
  (`docs/spec/integrations.md:12`), "tokens scoped to that project" (`docs/spec/mcp-server.md:12`).

## Current state (checked 2026-12-09)

- `Principal { user, connection }` (`src/http/principal.rs:12-22`) is built per request by `principal()`
  (`:24-62`), which reads the `connections` row each time. `authenticate_token` (`:85-121`) inserts it into the
  request extensions for `/api` and `/mcp`; `is_in_scope` (`:64-68`) keeps a token in its own workspace.
- `AppGuard` (`src/http/guards.rs:24-33`) gives the principal's user to `Authenticated<User>`, and returns no
  user for a `dr_` token without a principal. So the session-only group (`src/routes/web.rs:191-196`:
  connections, consent, device) answers 401 to a token.
- API handlers resolve the workspace with `active_membership(&slug, user.id)`
  (`src/http/handlers/workspaces.rs:123-137`) and see no principal. Project lookups go through
  `find_project` / `find_project_by_key` / `list_projects` (`src/actions/projects.rs:35-50`).
- MCP tools get `Caller { user_id, workspace_id }` (`src/http/mcp/mod.rs:121-135`). Lookups:
  `project_named` (`:201-205`), `issue_keyed` (`:207-212`), `resolve_titles` (`:149-154`),
  `epic_in_workspace` (`src/http/mcp/epics.rs:31-37`), `page_in_workspace` (`src/http/mcp/pages.rs:27-31`), an
  inline memory lookup (`src/http/mcp/memories.rs:114-117`). `page_update` and `page_move` pass a raw page id to
  `update_page` (`pages.rs:186`, `:216`). `issue_list` filters by project only when `project` is given
  (`src/http/mcp/issues.rs:245-248`).
- Cross-project reads: `relations_view` (`src/actions/relations.rs:55-79`), `search_issues` (`:94-102`),
  `add_relation` returns `relations_view` (`:161-217`), `mentioned_in` / `linked_from`
  (`src/actions/links.rs:229-279`), `search_link_targets` (`:199-227`), `search_pages`
  (`src/actions/pages.rs:865-911`), `epic_pages` (`:963`), `pages_by_title` and `no_single_page`
  (`links.rs:371-400`) behind `resolve_page_titles` (`:281`) and `link_page_titles` (`:311`).
  `link_page_titles` runs inside `create_issue`, `update_issue`, `create_comment`, `create_page`, `update_page`
  (`src/actions/issues.rs:543`, `:591`, `comments.rs:147`, `pages.rs:571`, `:623`).
- Parent and epic stay in the issue's project (`ensure_parent_is_valid`, `src/actions/issues.rs:374-411`;
  `ensure_epic_in_project`, `src/actions/epics.rs:329`). Memory sources stay in the project
  (`ensure_source_in_project`, `src/actions/agent_memories.rs:289`).
- Live sync: `/api/workspaces/{slug}/ws` (`src/http/handlers/live.rs:41-58`, `:71-75`, `:123-141`) needs an
  `APP_URL` Origin and a session or a Clerk JWT. A `dr_` token never opens it.
- Runner socket `/runner/ws` (`src/routes/oauth.rs:23-27`, `src/http/handlers/runner.rs:63`) takes a write
  token and today carries no project data.
- Consent: `ConsentScreen` (`ui/src/features/auth/ConsentScreen.tsx`) has Workspace and Access. Routes
  `ui/src/routes/oauth.authorize.tsx` and `ui/src/routes/device.tsx` render it. API keys and connections:
  `ui/src/features/settings/connections/ConnectionsSection.tsx`, `connections-data.ts`, mounted by
  `ui/src/routes/$workspace/settings/api-keys.tsx`. Connect page `ui/src/features/connect/ConnectAgent.tsx` has
  only snippets.
- Pickers: `ProjectPicker` (single, `ui/src/features/issues/ProjectPicker.tsx`), `LabelPicker` (multi,
  `packages/kit/src/components/app/pickers/LabelPicker.tsx:54-56` toggles ids), `OptionSelect` with option
  descriptions (`packages/kit/src/components/app/settings/select.tsx`). `useWorkspaceProjects(slug)` loads
  projects (`ui/src/features/projects/projects-data.ts`).

- OAuth grant: `issue_code` (`src/actions/oauth.rs:194-211`) and `decide_device` (`:354-371`) write the code;
  `issue_connection` (`:277-298`) creates the Connection from `&OauthCode`. `refresh` (`:427-479`) rotates
  secrets with a partial `update!` on the same row, so columns it does not name (such as `project_ids`) stay.
- `PATCH`/`DELETE …/projects/{project_id}` (`src/http/handlers/projects.rs:106-162`): `destroy` already answers
  403 to any token (`:153-155`); `update` lets a token rename the project and answers "This key is already in
  use." for a taken key (`ensure_key_is_free`, `src/actions/projects.rs:52-59`).
- `delete_project` (`src/actions/projects.rs:61`) hard-deletes the row. An empty `is_in` list compiles to
  `0 = 1` (`laravel-rust-database-0.2.0/src/db/builder/compile.rs:503`): measured by reading the source.
- `AUTH_MODE=none`: a request with no token is the owner (`src/http/guards.rs:35-60`).
- No inbox or notification endpoint exists (`src/routes/web.rs`, checked 2026-12-09).

This plan adds: `project_ids` on connections and codes, a `ProjectScope` on the principal, the check in MCP
lookups, scoped list and link queries, a route allowlist on `/api` for limited tokens, the project field on
consent, device and new key, and "Edit projects" in Settings → API keys.

## Facts from outside the repo

- Claude Code and Codex need no change: the projects are chosen on our consent page, after the client's normal
  OAuth flow (`agent-access.md:41-62`, measured 2026-12-08). The token response does not name the projects.
  Assumed; checked live in PS.7.
- Laravel Rust handlers accept axum `FromRequestParts` extractors: the crate implements it for
  `EmailVerification` (`laravel-rust-0.2.0/src/auth/verification.rs:96`). Measured by reading the source.
- Laravel Rust models have no Postgres array type; `jsonb` through `Json<Vec<_>>` is the in-repo pattern
  (`oauth_clients.redirect_uris`, `src/models/oauth.rs:11`). Measured by reading `docs/models.md`.

## Schema (approved 2026-12-09)

```rust
// database/migrations/0001_01_01_000031_add_project_ids_to_connections.rs
use laravel::db::AnyTransaction;

const STATEMENTS: [&str; 2] = [
    "ALTER TABLE connections ADD COLUMN project_ids jsonb NULL \
     CONSTRAINT connections_project_ids_check CHECK (project_ids IS NULL OR \
     (jsonb_typeof(project_ids) = 'array' AND jsonb_array_length(project_ids) BETWEEN 1 AND 100))",
    "ALTER TABLE oauth_codes ADD COLUMN project_ids jsonb NULL \
     CONSTRAINT oauth_codes_project_ids_check CHECK (project_ids IS NULL OR \
     (jsonb_typeof(project_ids) = 'array' AND jsonb_array_length(project_ids) BETWEEN 1 AND 100))",
];

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    for statement in STATEMENTS {
        tx.query(statement).statement().await?;
    }

    Ok(())
}
```

- `NULL` = all projects, including projects created later. An array = only these project ids (strings of
  UUIDs). No index: the column is read with its row by primary key.
- `oauth_codes.project_ids` carries the consent or device choice to the token exchange, where the Connection is
  created (`src/actions/oauth.rs:277-298`).
- **Trade-off against a join table** `connection_projects (connection_id uuid fk cascade, project_id uuid fk
  projects cascade, primary key (connection_id, project_id))`: the join table gives foreign keys, but needs a
  second join table for codes and a flag column, because deleting the last listed project would cascade the rows
  away and turn "no rows" into "all projects". The `jsonb` column fails closed: a deleted project id stays in the
  array, matches nothing, and UUIDs are never reused. One column per table, no new table.

## Architecture

```
 consent / device / new key / Edit projects ──► project_ids (checked: projects of the workspace)
        │                                              │
        ▼                                              ▼
 oauth_codes.project_ids ── token exchange ──► connections.project_ids
                                                       │
 Bearer dr_… ──► authenticate_token ──► principal() ──► Principal { user, connection, projects: ProjectScope }
                         │                                     │
                         │  /api, limited: route allowlist      │  /mcp: Caller.projects
                         ▼                                     ▼
              handlers take ProjectScope         project_named · issue_keyed · epic_in_scope ·
              (All for a session)                page_in_scope · memory_in_scope
                         │                                     │
                         └────────► scoped actions: list_projects, relations_view, add_relation,
                                    remove_relation, mentioned_in, epic_pages, attach_epic_page,
                                    detach_epic_page, search_pages, search_link_targets,
                                    pages_by_title, no_single_page
                                    (resolve_page_titles, link_page_titles)
```

The field is `projects`, not `scope`: `Connection.scope` already means read or write.

- **One type, one source.** `ProjectScope` is built once per request in `principal()` from the row. Every
  lookup asks `scope.allows(project_id)` (or `allows_home` for pages); every list passes the scope to the
  action, which filters in SQL. An id outside the scope gives the same answer as a missing id.
- **MCP choke point: the `Caller` lookups.** Every tool reaches a project, issue, epic, page or memory through
  one of five helpers in `src/http/mcp/`; each ends in the scope check. No tool reads by raw id.
- **API choke point: `authenticate_token`.** A limited token reaches only the routes in
  `is_open_to_limited` (deny by default: a new route stays closed to limited tokens until it is listed). The
  check runs after `is_in_scope` and before the read-only check, so a read-only key gets 404, not 403, on a
  route of another project. Inside the open routes, handlers that return rows of other projects pass the
  extracted `ProjectScope` to the action. Every path under an open `projects/{project_id}/…` route already loads
  its issue, epic, memory and comment with the path's project (`find_issue_in_project`,
  `src/actions/issues.rs:298-307`; `find_epic_in_project`, `src/actions/epics.rs:172-176`;
  `find_memory_in_project`, `src/actions/agent_memories.rs:213`), so an id of another project in a PAY path is a
  404 today.
- **Sessions are never limited.** No principal in the request means `ProjectScope::All`. A token cannot edit
  its own projects: the connections routes are session-only (`src/routes/web.rs:191-196`).
- An edit applies to the next request: `principal()` reads the row on every request, and MCP is stateless.

### Rust types

```rust
// src/actions/projects.rs
pub const MAX_CONNECTION_PROJECTS: usize = 100;

#[derive(Clone, Debug, Default, PartialEq)]
pub enum ProjectScope {
    #[default]
    All,
    Only(Vec<Uuid>),
}

impl ProjectScope {
    pub fn of(project_ids: Option<&Json<Vec<Uuid>>>) -> Self {
        project_ids.map_or(Self::All, |ids| Self::Only(ids.0.clone()))
    }

    pub fn allows(&self, project_id: Uuid) -> bool {
        match self {
            Self::All => true,
            Self::Only(ids) => ids.contains(&project_id),
        }
    }

    pub fn allows_home(&self, project_id: Option<Uuid>) -> bool {
        match project_id {
            Some(project_id) => self.allows(project_id),
            None => *self == Self::All,
        }
    }

    pub fn project_ids(&self) -> Option<Vec<Uuid>> {
        match self {
            Self::All => None,
            Self::Only(ids) => Some(ids.clone()),
        }
    }

    pub fn sql_args(&self) -> (bool, String) {
        match self {
            Self::All => (true, String::new()),
            Self::Only(ids) => (false, ids.iter().map(Uuid::to_string).collect::<Vec<_>>().join(",")),
        }
    }
}

pub async fn list_projects(workspace_id: Uuid, scope: &ProjectScope) -> laravel::Result<Vec<Project>> {
    Project::query()
        .filter(Project::workspace_id.eq(workspace_id))
        .filter(scope.project_ids().map(|ids| Project::id.is_in(ids)))
        .order_by(Project::name.asc())
        .order_by(Project::id.asc())
        .get()
        .await
}

pub async fn checked_project_ids(
    workspace_id: Uuid,
    project_ids: Option<Vec<Uuid>>,
) -> laravel::Result<Option<Json<Vec<Uuid>>>> {
    let Some(mut ids) = project_ids else {
        return Ok(None);
    };
    let invalid = || InvalidInput::new().with("project_ids", "Choose one or more projects of this workspace.");
    ids.sort_unstable();
    ids.dedup();
    if ids.is_empty() || ids.len() > MAX_CONNECTION_PROJECTS {
        return Err(invalid().into());
    }
    let found = Project::query()
        .filter(Project::workspace_id.eq(workspace_id) & Project::id.is_in(ids.clone()))
        .get()
        .await?
        .len();
    if found != ids.len() {
        return Err(invalid().into());
    }

    Ok(Some(Json(ids)))
}
```

The length check runs before the query, so a body with thousands of ids never reaches Postgres.

Raw SQL takes the scope as `({is_all} OR <table>.project_id = ANY(string_to_array({ids}, ',')::uuid[]))`, the
in-repo pattern of `src/http/mcp/issues.rs:36`, where `(is_all, ids) = scope.sql_args()`. A Wiki page
(`project_id` NULL) never matches `= ANY(..)`, so a limited scope leaves the Wiki out with no extra term. In
`search_pages` (`src/actions/pages.rs:865-911`) the term goes in the `WHERE` of both queries, inside the `hits`
CTE, before its `LIMIT {window}`: filtering after the window would drop PAY hits whenever newer WEB pages fill it.

```rust
// src/models/oauth.rs: Connection and OauthCode gain
pub project_ids: Option<Json<Vec<Uuid>>>,

// src/http/principal.rs
#[derive(Clone)]
pub struct Principal {
    pub user: User,
    pub connection: Connection,
    pub projects: ProjectScope,
}

impl<S: Send + Sync> FromRequestParts<S> for ProjectScope {
    type Rejection = Infallible;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        Ok(parts
            .extensions
            .get::<Principal>()
            .map_or(ProjectScope::All, |principal| principal.projects.clone()))
    }
}

fn is_open_to_limited(project_ids: &[Uuid], method: &Method, path: &str, workspace: &Workspace) -> bool {
    if path == "/api/me" {
        return true;
    }
    let own = format!("/api/workspaces/{}", workspace.slug);
    let rest = if path == own { "" } else { path.strip_prefix(&format!("{own}/")).unwrap_or("/") };
    let segments: Vec<&str> = if rest.is_empty() { Vec::new() } else { rest.split('/').collect() };
    let is_read = matches!(*method, Method::GET | Method::HEAD);

    match segments.as_slice() {
        [] | ["members"] | ["projects"] | ["issues", _] => is_read,
        ["projects", project_id, _, ..] => project_id.parse::<Uuid>().is_ok_and(|id| project_ids.contains(&id)),
        _ => false,
    }
}
```

`authenticate_token` calls it after `is_in_scope` (`src/http/principal.rs:106-108`) and before the read-only check
(`:109-112`): `if let ProjectScope::Only(ids) = &principal.projects && !is_mcp && !is_open_to_limited(ids, ..) →
404`. `rest = "/"` for a path outside the workspace gives `["", ""]`, which matches no arm. The project arm needs a
segment after the id: `PATCH`/`DELETE …/projects/{id}` stay closed, so a limited key cannot rename its project or
probe other keys through "This key is already in use.". A percent-encoded or empty id fails `parse` and closes.

```rust
// src/http/mcp/mod.rs
struct Caller {
    user_id: Uuid,
    workspace_id: Uuid,
    projects: ProjectScope,
}

impl Caller {
    fn check(&self, project_id: Option<Uuid>) -> Result<(), ToolError> {
        if self.projects.allows_home(project_id) { Ok(()) } else { Err(not_found()) }
    }
}
```

`project_named` keeps its message for both cases: `Unknown project 'WEB'.`

```rust
// src/actions/oauth.rs: the grant carries the choice
pub async fn issue_code(&self, workspace_id: Uuid, user_id: Uuid, scope: &str, project_ids: Option<Json<Vec<Uuid>>>)
    -> laravel::Result<String>;
pub async fn decide_device(user_code: &str, workspace_id: Uuid, user_id: Uuid, scope: &str,
    project_ids: Option<Json<Vec<Uuid>>>, allow: bool) -> laravel::Result<bool>;
// issue_connection copies `code.project_ids.clone()` into the new Connection; refresh is unchanged.

// src/actions/connections.rs
pub async fn create_api_key(workspace_id: Uuid, user_id: Uuid, name: &str, scope: &str,
    expires_at: Option<Timestamp>, project_ids: Option<Json<Vec<Uuid>>>) -> laravel::Result<(Connection, String)>;
pub async fn set_connection_projects(workspace_id: Uuid, user: &User, connection_id: Uuid,
    project_ids: Option<Vec<Uuid>>) -> laravel::Result<ConnectionView>; // visible_to, then checked_project_ids
```

The handlers call `checked_project_ids(workspace.id, ..)` with the workspace they already resolved through
`active_membership`, so a posted id of another workspace is a `422`. `set_connection_projects` finds the row with
`visible_to` (`src/actions/connections.rs:104`): another person's or a revoked connection is a `404`.

### Wire format

| Endpoint | Change |
|---|---|
| `POST /api/oauth/consent` | body gains `project_ids: null \| [uuid]` (absent = null); checked only when `allow` |
| `POST /api/oauth/device` | body gains `project_ids`, same rules |
| `POST /api/workspaces/{slug}/connections` | body gains `project_ids`, same rules |
| `PATCH /api/workspaces/{slug}/connections/{connection_id}` (new, session only) | body `{ "project_ids": null \| [uuid] }`; the key is required (`Sometimes<Option<Vec<Uuid>>>`; missing → `422 project_ids` "Send null for all projects, or a list."); `200` with the connection; another person's or a revoked connection → `404` |
| `GET …/connections` and the two above | `ConnectionView` gains `project_ids: null \| [uuid]` |

A bad list (empty, over 100, an id that is not a project of the workspace) → `422` with field `project_ids`.
`null` means all projects. A missing key on create means all projects (the default); a missing key on PATCH is
an error, so `{}` never widens a connection.

## Enforcement, tool by tool

**MCP** (21 tools). "Scoped lookup" = a `Caller` helper that ends in `caller.check(..)`.

| Tool | Scoping |
|---|---|
| `project_list` | `list_projects(.., &caller.projects)` |
| `project_get` | `project_named`; members and workspace labels stay (decided below) |
| `issue_list` | projects from `project_named` or `list_projects(scope)`; the query filters `project_id IN` those projects when `project` is given **or the scope is `Only`** (today only with `project`; an unlimited call keeps today's query). No project left → the empty list compiles to `0 = 1` and returns nothing; `parent` via `issue_keyed`; an `epic` id of another project matches nothing because of the project filter |
| `issue_get` | `issue_keyed`; `relations_view(.., &scope)` leaves out related issues of other projects |
| `issue_create`, `issue_update` | `project_named` / `issue_keyed`; parent and epic stay in the project already; `[[page:Title]]` and bare `[[Title]]` resolve among in-scope pages only |
| `comment_create` | `issue_keyed`; titles as above |
| `epic_get`, `epic_update` | `epic_in_scope` (renamed from `epic_in_workspace`) checks `epic.project_id` |
| `epic_create` | `project_named` |
| `label_create` | `project` → `project_named`; no `project` on a limited connection → tool error "project: This connection works in some projects only. Give a project key." |
| `page_search` | `home` → `home_project_id` (`wiki` refused, see below); no `home` → `search_pages(.., &scope)` |
| `page_get` | `page_in_scope` (renamed from `page_in_workspace`) checks `allows_home(page.project_id)` |
| `page_create` | `parent` → `page_in_scope` **first**, before `new_page_project_id`, whose raw `find_page` (`src/http/mcp/pages.rs:44-50`) would otherwise answer "A subpage stays in its parent's home." for a WEB page id and so confirm it exists; then `home` → `home_project_id` |
| `page_update` | `page_in_scope` before `update_page` (today a raw id) |
| `page_move` | `page_in_scope` for the page, `parent` and `after`; `home` → `home_project_id` |
| `relation_add`, `relation_remove` | both keys via `issue_keyed`; the reply is `relations_view(.., &scope)` (`add_relation` and `remove_relation` gain `scope`) |
| `memory_record`, `memory_list` | `project_named`; `source_issue` via `issue_keyed`; other sources stay in the project already |
| `memory_forget` | `memory_in_scope` (the inline lookup moves into a helper with `caller.check`) |

`home_project_id` (`src/http/mcp/pages.rs:20-25`): `wiki` on a limited connection → tool error
"Unknown home 'wiki'.", as for an unknown key.

**API**, for a limited token (sessions and unlimited tokens unchanged):

| Route | Limited token |
|---|---|
| `GET /api/me`, `GET /workspaces/{slug}`, `GET …/members` | open, unchanged |
| `GET …/projects` | open; `list_projects(.., &scope)` |
| `GET …/issues/{key}` | open; `issues::show` answers 404 when `!scope.allows(issue.project_id)` |
| `* …/projects/{project_id}/…` | open when `project_id` is in the scope, else 404; inside: |
| — `…/issues/{id}/relations` GET | `relations_view(.., &scope)` |
| — `…/relations/{kind}/{other_issue_id}` PUT, DELETE | `add_relation` and `remove_relation` take the scope and treat another project's issue as missing: PUT and DELETE → `404` for an issue of another project and for a missing one alike (an unlimited caller keeps the `422 other_issue_id` for a missing one); PUT returns `relations_view(.., &scope)` |
| — `…/issues/{id}/mentioned-in` | `mentioned_in(.., &scope)`: pages and issues of other homes left out |
| — `…/epics/{id}/pages` GET | `epic_pages(.., &scope)` |
| — `…/epics/{id}/pages/{page_id}` PUT, DELETE | `attach_epic_page` and `detach_epic_page` take the scope; the page `require_page` returns (`src/actions/pages.rs:989`, `:1011`) gives `404` when `!scope.allows_home(page.project_id)` |
| — issue create and update, comments | bare `[[Title]]` links only in-scope pages (`link_page_titles(.., &scope)`) |
| `PATCH`, `DELETE …/projects/{project_id}` (no segment after the id) | 404 for every project |
| everything else (`POST …/projects`, members writes, invitations, agents, runners, labels, `label-counts`, pages, `link-targets`, `issues?q=`, files, uploads, favorites) | 404 |

The handlers that call a scoped action take the `ProjectScope` extractor and pass it; none pass a literal
`ProjectScope::All`, except `src/hub.rs` (the session-only live socket).

**Workspace-level things, case by case**

- Members: visible (`project_get`, `GET …/members`). They are people, not project data, and a program needs ids
  to assign.
- Labels without a project: usable on in-scope issues (`usable_labels`); a limited connection cannot create one
  (it would show in every project).
- The Wiki: hidden (decision 2 at the top).
- Activity already written stays as recorded; its `data` holds ids only (`src/actions/relations.rs:285-312`).
- `[[page:<uuid>]]` tokens in text are kept as typed; they carry no title or body.
- `issue_list` `filter: ready` and `blocked` count blockers in every project (`open_blocker`,
  `src/http/mcp/issues.rs:32-39`): PAY-1 blocked by WEB-1 is blocked; WEB-1 itself stays hidden.
- A key such as `WEB-3` typed in PAY text still writes a link row (`write_links`, `src/actions/links.rs:114-168`):
  people see PAY-1 under WEB-3's "Mentioned in"; the limited connection sees nothing of WEB-3.

## Live sync

Decided: a limited connection gets no live events, the same as every connection today. The browser socket
accepts a session or a Clerk JWT with an `APP_URL` Origin only (`src/http/handlers/live.rs:47-49`, `:71-75`,
`:123-141`); `AppGuard` returns no user for a `dr_` token. Filtering deltas per scope would need a scope on the
hub join, which no client needs. The runner socket sends no project data today; decision 3 covers sessions.

## Runner sessions (decision 3)

`open_session`, `dispatch_waiting`, `RunnerRegistry::accepts_work` and `require_mentioned_agents_online` exist only
in `docs/plans/runner-protocol.md` (`:733`, `:816-831`, `:1063-1066`); `rg` finds none of them in `src/`
(2026-12-09). The runner's agent reaches `/mcp` with the runner's own connection token (`runner-protocol.md:257`),
so the MCP rules above already bind it. The dispatch rule goes into runner-protocol's server code:

- A runner accepts work **for an issue** only when it accepts work and its connection's `project_ids` allow the
  issue's project. `open_session`, `dispatch_waiting` and `require_mentioned_agents_online` read the Connection
  row inside their transaction (not the copy the registry kept from the upgrade), so an edit applies at the next
  dispatch.
- Outside the scope the agent counts as offline for that issue: delegation inserts the session `waiting`;
  `dispatch_waiting` skips it; a mention answers `409` "Builder is offline.". A later edit that adds the project
  sends it at the runner's next `runner/state` ready.
- A session already open when its project leaves the scope is not ended; the agent's MCP calls on that issue
  answer "Not found.".
- Runner connections belong to the agent (`runner-protocol.md:143`), so Settings → API keys (`visible_to`,
  `src/actions/connections.rs:104`) does not list them. Their projects are chosen on the device approval screen;
  editing them later belongs to runner-protocol's Settings → Runners.

PS.8 below adds these lines to `runner-protocol.md` so its builder cannot miss them.

## Flows

1. **Consent.** Claude Code runs the OAuth flow (`agent-access.md` flow 3). The consent page shows Workspace,
   Access and Projects. Projects defaults to "All projects". The person picks "Chosen projects", opens the
   picker, checks PAY. Allow → `POST /api/oauth/consent {.., project_ids: [PAY]}` → `checked_project_ids` →
   `issue_code` stores them on the code → `POST /oauth/token` → `issue_connection` copies them to the Connection
   → `principal()` builds `ProjectScope::Only([PAY])` on each request.
2. **Device.** `denrei login --device` → `/device` → code → the same consent screen → `POST /api/oauth/device
   {.., project_ids}` → `decide_device` stores them on the code → the poll creates the Connection with them.
3. **API key.** Settings → API keys → New API key: Name, Access, Projects, Expiration → `POST …/connections
   {.., project_ids}` → key shown once.
4. **Edit later.** Settings → API keys → row menu → Edit projects → dialog with the Projects field → Save →
   `PATCH …/connections/{id} {project_ids}` → the next MCP call or API call uses the new scope. The field drops
   ids that are no longer in `useWorkspaceProjects` before it sends, so a deleted project never turns Save into
   a `422`.
5. **Refresh.** Claude Code refreshes its token (`POST /oauth/token grant_type=refresh_token`) → `refresh`
   rotates the secrets on the same row → `project_ids` stays as it was. A new consent for the same client makes
   a new Connection with the new choice; the old one keeps its own.
6. **A limited program works.** `project_list` → `[PAY]`. `issue_get WEB-3` → "Not found.". `issue_list` →
   PAY issues only. `page_search "deploy"` → PAY pages only. A script `GET /api/workspaces/acme/projects/<WEB>/
   issues` → 404.
7. **A listed project is deleted.** Its id stays in `project_ids` and matches nothing. When no listed project is
   left, the connection sees no project; it never becomes "all". Settings shows "No projects".

## UI

Port from the prototype `../tasktracker/ui/src/features/auth/consent.tsx:174-215` (Project access: "All
projects" with "Includes projects created later.", "Only selected projects", "Select at least one project."),
composed from the existing pickers instead of the prototype's radio and checkbox list.

| Piece | File | Change |
|---|---|---|
| `ProjectPicker` | move `ui/src/features/issues/ProjectPicker.tsx` (+ story) to `ui/src/features/projects/` | add a `multiple` variant: toggles ids like `LabelPicker`, stays open, placeholder "Choose projects…" |
| select trigger style | `packages/kit/src/components/app/settings/select.tsx` | export `chipClass` as `selectTriggerClass` so a picker trigger looks like `OptionSelect` |
| `ProjectAccessField` (block, new) | `ui/src/features/projects/ProjectAccessField.tsx` | `OptionSelect` "All projects" / "Chosen projects"; with Chosen, a trigger with the chosen names that opens `ProjectPicker multiple`; hint "Choose at least one project." when none |
| Consent and device | `ui/src/features/auth/ConsentScreen.tsx`, `ui/src/routes/oauth.authorize.tsx`, `ui/src/routes/device.tsx` | Projects field under Access; loads `useWorkspaceProjects(workspace)`; a workspace change resets to All; Allow disabled while Chosen is empty |
| New API key | `ui/src/features/settings/connections/ConnectionsSection.tsx` (`NewKeyForm`) | Projects field between Access and Expiration |
| Connection row | same file | description "Read and write · Payments, Web · Expires in 90 days"; "All projects" when null; "No projects" when none is left; menu items "Edit projects", "Revoke" (text only) |
| Edit projects dialog (new) | same file, `EditProjectsDialog` | `DialogShell` "Projects for Claude Code", the field, Save; opens with the stored ids that still exist (deleted ones dropped), so "No projects" opens as Chosen with none checked and Save disabled |
| data | `connections-data.ts` | `onEditProjects(connection_id, project_ids)`; `ConnectionData.project_ids` |
| Connect page | `ui/src/features/connect/ConnectAgent.tsx` | no change |

```ts
// ui/src/features/projects/ProjectAccessField.tsx
export type ProjectAccess = readonly string[] | null

export type ProjectAccessFieldProps = {
    projects: readonly ProjectData[]
    value: ProjectAccess
    onChange: (value: ProjectAccess) => void
    isLoading?: boolean
    error?: string
}

// ui/src/features/projects/ProjectPicker.tsx
export type ProjectPickerProps = PickerBaseProps & { projects: readonly ProjectData[] } & (
    | { multiple?: false; value: string; onChange: (projectId: string) => void }
    | { multiple: true; value: readonly string[]; onChange: (projectIds: string[]) => void }
)

// ui/src/features/auth/ConsentScreen.tsx
export type ConsentDecision = { workspace: string; scope: ConsentScope; project_ids: ProjectAccess; allow: boolean }

// ui/src/features/settings/connections/ConnectionsSection.tsx
export type ConnectionData = {
    connection_id: string
    name: string | null
    client_name: string | null
    scope: "read" | "write"
    project_ids: string[] | null
    expires_at: string | null
    created_at: string
}
export type NewKeyInput = { name: string; scope: "read" | "write"; expires_in_days?: number; project_ids: ProjectAccess }
```

States with stories: field (all, chosen, none chosen, loading, error, picker open, long names truncated);
consent (all, chosen, none chosen, loading projects, projects error); New API key with chosen projects; row
(all, chosen, no projects left); Edit projects dialog open. Pages: `OAuthAuthorize.page.stories.tsx`,
`Device.page.stories.tsx`, `ApiKeys.page.stories.tsx` gain MSW handlers for the projects list. No counts
("3 projects"), no badges.

### Mockups

Consent, 1280 (auth card centered, 400 px), Chosen projects with the picker open:

```
                    Connect Claude Code
          Claude Code wants to work in Denrei for you.

          Workspace
          [ Acme                                    v ]
          Access
          [ Read and write                          v ]
          Projects
          [ Chosen projects                         v ]
          [ Payments                                v ]
          ┌──────────────────────────────────────────┐
          │ Choose projects…                         │
          │ (P) Payments                  PAY     ✓  │
          │ (W) Web                       WEB        │
          │ (M) Mobile                    MOB        │
          └──────────────────────────────────────────┘
          [        Deny        ] [       Allow        ]
```

Consent, 375, Chosen projects with none checked:

```
┌───────────────────────────────────┐
│ Connect Claude Code               │
│ Claude Code wants to work in      │
│ Denrei for you.                   │
│                                   │
│ Workspace                         │
│ [ Acme                         v ]│
│ Access                            │
│ [ Read and write               v ]│
│ Projects                          │
│ [ Chosen projects              v ]│
│ [ Choose projects              v ]│
│ Choose at least one project.      │
│                                   │
│ [   Deny    ] [ Allow (disabled) ]│
└───────────────────────────────────┘
```

The Projects select, open (both widths):

```
┌──────────────────────────────────────────┐
│ All projects                          ✓  │
│   Includes projects created later.       │
│ Chosen projects                          │
└──────────────────────────────────────────┘
```

Settings → API keys, 1280, row menu open:

```
 API keys                                                    [ + New API key ]
 ┌───────────────────────────────────────────────────────────────────────────┐
 │ (plug) Claude Code   Read and write · Payments · Expires in 29 days   ... │
 │ (key)  Laptop CLI    Read · All projects · Never expires              ... │
 └──────────────────────────────────────────────────────── ┌──────────────┐ ┘
                                                           │ Edit projects│
                                                           │ Revoke       │
                                                           └──────────────┘
```

Edit projects dialog, 1280 (480 px) and 375 (full width):

```
┌──────────────────────────────────────────┐    ┌───────────────────────────────┐
│ Projects for Claude Code              x  │    │ Projects for Claude Code   x  │
│                                          │    │                               │
│ Projects                                 │    │ Projects                      │
│ [ Chosen projects                     v ]│    │ [ Chosen projects          v ]│
│ [ Payments, Web                       v ]│    │ [ Payments, Web            v ]│
│                                          │    │                               │
│                     [ Cancel ] [ Save ]  │    │          [ Cancel ] [ Save ]  │
└──────────────────────────────────────────┘    └───────────────────────────────┘
```

The stories are the mockups the user approves before wiring (PS.5, PS.6), with screenshots at 375 and 1280,
light and dark.

## Acceptance criteria

Tests go in `tests/connection_projects.rs` (grant, edit, API) and `tests/mcp_scope.rs` (MCP), unless named
otherwise.

```
AC-1  As a member, I want to approve Claude Code for project PAY only, so that it cannot touch other projects.
      GIVEN projects PAY and WEB WHEN I allow consent with Chosen = PAY THEN the Connection has project_ids [PAY]
      and project_list over its token returns PAY only.
      Verify by: consent_with_chosen_projects_limits_the_connection; live check with Claude Code (PS.7).
AC-2  As a member, I want "All projects" to stay the default, so that nothing changes unless I choose.
      GIVEN consent with project_ids absent WHEN a project NEW is created later THEN project_list shows NEW.
      Verify by: an_unlimited_connection_sees_projects_created_later.
AC-3  As a member on a headless machine, I want the same choice on device approval.
      GIVEN a pending device code WHEN I allow with Chosen = PAY THEN the polled token is limited to PAY.
      Verify by: device_approval_with_chosen_projects_limits_the_connection.
AC-4  As a member, I want to limit an API key when I create it.
      GIVEN New API key with Chosen = PAY THEN the key lists PAY only and GET …/connections shows project_ids [PAY].
      Verify by: a_key_with_chosen_projects_lists_only_them.
AC-5  As a member, I want to change the projects later, so that I need not log in again.
      GIVEN a connection limited to PAY WHEN I PATCH project_ids [PAY, WEB] THEN the next tool call sees WEB;
      WHEN I PATCH null THEN it sees all projects. Another person's or a revoked connection → 404.
      Verify by: editing_projects_applies_to_the_next_request.
AC-6  Error: GIVEN project_ids [], 101 ids, an unknown id or a project of another workspace WHEN I create a key,
      consent, approve a device or edit THEN 422 with field project_ids and nothing changes. PATCH {} → 422.
      Verify by: project_ids_must_be_projects_of_the_workspace.
AC-7  Error: a token cannot widen itself. GIVEN a limited key WHEN it PATCHes or POSTs …/connections THEN 401.
      Verify by: a_token_cannot_edit_connection_projects.
AC-8  As a member, I want lists through a limited connection to show its projects only.
      GIVEN PAY-1, WEB-1, PAY and WEB pages and memories WHEN project_list, issue_list (no project),
      page_search (no home), memory_list PAY run THEN no WEB item appears. GIVEN more WEB pages matching
      "deploy" than the search rank window, all newer than one PAY page "Deploy notes" WHEN page_search "deploy"
      THEN "Deploy notes" is found.
      Verify by: mcp_lists_show_only_allowed_projects; page_search_scopes_before_the_rank_window.
AC-9  Error: an id outside the scope is not found.
      GIVEN a PAY-only token WHEN project_get WEB, issue_get WEB-1, issue_update WEB-1, comment_create WEB-1,
      issue_create project WEB, epic_get/epic_update of a WEB epic, page_get/page_update/page_move of a WEB page,
      page_create home WEB or parent a WEB page (with and without home wiki), memory_forget of a WEB memory,
      relation_add PAY-1 blocks WEB-1, label_create project WEB THEN each returns the same tool error as for a
      missing item and nothing is written.
      Verify by: mcp_ids_outside_the_scope_are_not_found.
AC-10 Error: cross-project links stay hidden.
      GIVEN PAY-1 blocks WEB-1, WEB-2 and a Wiki page mention PAY-1, epic E in PAY has a WEB page, and a WEB page
      titled "Deploy" WHEN a PAY-only token reads issue_get PAY-1, GET …/PAY-1/relations, …/mentioned-in,
      …/epics/E/pages THEN WEB-1, WEB-2, the Wiki page and the WEB page are absent; issue_update PAY-1 with
      "[[page:Deploy]]" → "No single page is titled 'Deploy'." with no candidates; a description with bare
      "[[Deploy]]" is saved as typed, not linked.
      Verify by: cross_project_relations_and_links_stay_hidden.
AC-11 Error: a limited connection does not reach the Wiki (decision 2).
      GIVEN a PAY-only token WHEN page_search home wiki, page_get of a Wiki page, page_create home wiki,
      page_move to wiki THEN "Unknown home 'wiki'." or "Not found.".
      Verify by: a_limited_connection_does_not_reach_the_wiki.
AC-12 As a member, I want a limited agent to still assign people and use shared labels.
      GIVEN a PAY-only token WHEN project_get PAY THEN members and workspace labels are listed; issue_update with a
      workspace label works; label_create without project → tool error.
      Verify by: workspace_labels_and_members_for_a_limited_connection.
AC-13 Error: the API closes everything outside the scope.
      GIVEN a PAY-only write key WHEN GET …/projects THEN PAY only; GET …/projects/WEB/issues, PATCH a WEB issue,
      GET …/issues/WEB-1, GET …/pages, GET …/labels, GET …/link-targets/search, GET …/issues?q=, POST …/projects,
      POST …/uploads, PATCH …/projects/PAY, PUT …/epics/E/pages/<WEB page> THEN 404; PUT …/PAY-1/relations/
      blocks/<WEB-1> THEN 404, as for a missing issue; a PAY-only read key POSTing a WEB issue THEN 404,
      not 403; GET /api/me and GET …/projects/PAY/issues THEN 200.
      Verify by: the_api_answers_404_outside_the_scope.
AC-14 Error: a connection token gets no live events.
      GIVEN a dr_ token WHEN it opens /api/workspaces/{slug}/ws THEN the socket closes unauthenticated.
      Verify by: a_connection_token_cannot_open_the_live_socket (tests/live.rs).
AC-15 Error: deleting the listed projects never widens a connection.
      GIVEN a PAY-only token WHEN PAY is deleted THEN project_list is empty and issue_list returns nothing.
      Verify by: deleting_every_allowed_project_leaves_the_connection_empty.
AC-16 Sessions and unlimited connections behave as before.
      Verify by: just verify (all existing suites).
AC-17 As a member, I want to see and set the projects in the UI.
      GIVEN the consent, device, New API key and Edit projects screens THEN each state in "States with stories"
      renders, keyboard only, axe clean; the row shows "All projects" or the names.
      Verify by: Storybook stories, screenshots at 375 and 1280 in light and dark; live check (PS.7).
AC-18 Error: refreshing a token never changes its projects.
      GIVEN an OAuth connection limited to PAY WHEN its client refreshes the token THEN the new access token is
      still limited to PAY.
      Verify by: refreshing_a_token_keeps_its_projects.
AC-19 As a member, I want a runner limited to PAY to work only on PAY issues (decision 3).
      GIVEN a runner connection limited to PAY WHEN WEB-1 is delegated to its agent THEN the session waits;
      WHEN PAY-1 is delegated THEN session/open is sent; a mention of the agent on WEB-1 → 409 "Builder is offline.".
      Verify by: a_limited_runner_gets_only_its_projects (built with runner-protocol's open_session, PS.8).
```

## Task slices

Each slice is under 400 changed lines. No deploy before PS.4 lands: a stored limit that is not enforced is worse
than none.

- **PS.0 Glossary.** Approval is done (2026-12-09). `GLOSSARY.md` **Connection** gains "for all projects or for
  chosen ones". The migration takes the next free number at build time (`000031` today).
- **PS.1 Schema and grant** (~300). Migration; `project_ids` on `Connection` and `OauthCode`; `ProjectScope`,
  `MAX_CONNECTION_PROJECTS`, `checked_project_ids`, `list_projects(.., scope)` in `src/actions/projects.rs`;
  `Principal.projects` and the extractor in `src/http/principal.rs`; consent, device, key create carry
  `project_ids` (`src/http/handlers/oauth.rs`, `src/actions/oauth.rs:194`, `:277`, `:354`,
  `src/http/handlers/connections.rs`, `src/actions/connections.rs`); `PATCH …/connections/{id}` in the
  session-only group (`set_connection_projects`); `ConnectionView.project_ids`. AC-1 (server), AC-2 to AC-7,
  AC-15 (`project_list` part), AC-18.
- **PS.2 MCP lookups** (~350). `Caller.projects` and `check`; `project_named`, `issue_keyed`, `epic_in_scope`,
  `page_in_scope`, `memory_in_scope`; `issue_list` filters projects for a limited scope; `page_update`,
  `page_move`, and `page_create` with the parent check first; `home_project_id` refuses `wiki`; `label_create`
  rule; `relations_view`, `add_relation` and `remove_relation` take the scope; `search_pages` (inside the `hits`
  CTE) and `search_link_targets` (its pages and its epic query) take the scope, and their handlers
  (`pages::search`, `link_targets::search`) take the extractor. AC-8, AC-9, AC-11, AC-12, AC-15, AC-10
  (relations part).
- **PS.3 Links and titles** (~250). `pages_by_title`, `no_single_page`, `resolve_page_titles`,
  `link_page_titles` take the scope; `create_issue`, `update_issue`, `create_comment`, `create_page`,
  `update_page` take it too. MCP tools pass `&caller.projects`, handlers pass the extractor, tests pass
  `&ProjectScope::All`; `mentioned_in` and `epic_pages` take it. AC-10 (links part).
- **PS.4 API gate** (~200). `is_open_to_limited` in `authenticate_token`, before the read-only check;
  `ProjectScope` extractor in `projects::index`, `issues::show`, `issue_relations::{index, update, destroy}`,
  `issue_mentions::index`, `epic_pages::{index, update, destroy}`; `attach_epic_page` and `detach_epic_page`
  take the scope. AC-13, AC-14, AC-10 (API part).
- **PS.5 UI field and consent** (~350). Move `ProjectPicker` and add `multiple`; export `selectTriggerClass`;
  `ProjectAccessField` with stories; consent and device routes and stories (page stories with MSW). User
  approves the stories before wiring. AC-17 (consent part), AC-1 (UI).
- **PS.6 UI settings** (~250). New API key field; row text; Edit projects dialog; `onEditProjects`; stories.
  AC-17 (settings part), AC-5 (UI).
- **PS.7 Verify and ship.** `just fmt`, `just verify`; `just deploy-dev`; live: Claude Code consent with PAY
  only, then `project_list`, `issue_get` of a WEB issue, `page_search`; Codex the same; edit to All in Settings
  and repeat; a PAY-only key with curl on a WEB route → 404. `FEATURES.md` line to ✅.
- **PS.8 Runner rule** (docs only, with PS.1). Add the "Runner sessions" rules to `docs/plans/runner-protocol.md`
  beside `open_session` and `dispatch_waiting`, with AC-19; runner-protocol's builder implements and tests them.

Order: PS.0 → PS.1 → PS.2 → PS.3 and PS.4 → PS.5 and PS.6 (after PS.1) → PS.7. PS.8 any time after PS.0.

## Not building now

- Per-agent project limits and agent credentials: agents are not credentials (`agent-access.md:15-22`).
- A project hint on the Connect page: the consent page shows the choice where it matters.
- Project limits in the OAuth `scope` parameter (`scope=read project:PAY`): no MCP client sends it; the person
  chooses on the consent page.
- Per-project read or write (read PAY, write WEB): one access level per connection.
- Admins editing other people's connections: Settings lists only your own (`src/actions/connections.rs:104`).
- Pages, labels, files, favorites, link targets and issue search on `/api` for a limited token: they answer 404.
  MCP covers pages and labels by name. Add a route to `is_open_to_limited`, with its scoped action, when a script
  needs it.
- Filtering live deltas per scope: no connection token opens the live socket.
- Pruning deleted project ids from `project_ids`: they match nothing.
- Checking `[[page:<uuid>]]` tokens in written text against the scope: they carry no data.
- A limit that holds in `AUTH_MODE=none`: there every request without a token is the owner
  (`src/http/guards.rs:35-60`), so a project limit, like read-only access today, binds a program that uses its
  token, not one that drops it. Clerk and password modes enforce it.
- Editing a runner connection's projects after login: it belongs to runner-protocol's Settings → Runners.

## Open questions

- ~~Why was the project picker dropped?~~ No reason was recorded; it was an MVP cut tied to agent credentials.
  It no longer holds (section above).
- ~~Join table or column?~~ A `jsonb` column on each table; it fails closed (section "Schema").
- ~~Do limited tokens get live sync?~~ No; no connection token does.
- ~~Members and workspace labels?~~ Visible and usable; workspace label creation refused.
- ~~Which `/api` routes stay open to a limited token?~~ The allowlist in `is_open_to_limited`.
- ~~The Wiki for a limited connection?~~ Hidden (decision 2, approved 2026-12-09).
- ~~Runners on a limited connection?~~ Sessions only for its projects, no protocol change (decision 3, approved).
- ~~The schema?~~ Approved 2026-12-09 (decision 1).

## Review record

- 2026-12-09: draft by a lead subagent (Claude Opus), from the code at `301ba88` plus the working tree.

## Review

2026-12-09, an Opus reviewer (adversarial and security review against the code at `301ba88` plus the working
tree). The approved decisions are kept. Changed:

- **API gate:** `["projects", id, ..]` also opened `PATCH …/projects/{id}`, so a limited key could rename its
  project and probe other projects' keys through "This key is already in use."; the arm now needs a segment
  after the id. The gate runs before the read-only check, so a read-only key gets 404, not 403, outside its
  projects.
- **Existence leaks:** `page_create` checks `parent` before `new_page_project_id`'s raw lookup; a relation PUT to
  another project's issue gives the same 404 as a missing one for a limited key; `remove_relation`, `attach_epic_page` and
  `detach_epic_page` take the scope.
- **Search:** the scope filter goes inside `search_pages`' `hits` CTE, before the rank window, else PAY hits drop
  out; `search_link_targets` scopes its epic query too.
- **`checked_project_ids`:** the length check runs before the query.
- **`issue_list`:** filters projects only for a limited scope; unlimited calls keep today's query.
- **Naming:** `Principal.projects` and `Caller.projects`, not `scope`, which already means read or write.
- **Grant:** signatures for `issue_code`, `decide_device`, `create_api_key` and `set_connection_projects`;
  refresh keeps `project_ids` (measured: partial `update!`), with AC-18.
- **Runner (decision 3):** a "Runner sessions" section, AC-19 and PS.8, since `open_session` is not built yet.
- **UI:** Edit projects drops deleted ids, so Save never sends a dead id.
- **Recorded:** `AUTH_MODE=none` limits; blockers in other projects still count for `ready`/`blocked`; ACs for
  revoked connections, the search window and the new API cases. Checked with no change: refresh rotation, device
  flow, consent with another workspace's ids or `[]`, deleted projects (empty `is_in` is `0 = 1`), the live
  socket, activity data (ids only), and project-path handlers (they load rows with the path's project).

## Spec corrections found while building

All stay inside decisions 1 to 3.

- **Migration number:** `0001_01_01_000032_add_project_ids_to_connections.rs`; main took `000031` for the epic source
  on links.
- **API gate and AC-7:** the connection routes sit in the session group behind `AppGuard`, outside
  `authenticate_token`, so a limited key gets `401` there and `is_open_to_limited` has no arm for them. If they ever
  move into the token group, the gate answers `404`, so a key cannot widen itself.
- **Relation PUT:** for a limited key an issue of another project and a missing one both answer `404`; the `422`
  would tell the two apart. An unlimited caller keeps `422` for a missing issue.
- **Activity:** `GET …/issues/{id}/activity` leaves out `relation.added` and `relation.removed` rows whose
  `data.issue_id` is an issue outside the scope, since the row holds that issue's id.
- **Second route walk:** `every_project_route_is_closed_to_the_children_of_another_project` calls every token route
  under PAY with the issue, epic, page, comment and memory of WEB and expects `404`.
- **MCP:** `every_mcp_tool_has_a_row_aimed_at_another_project` lists the tools over `tools/list` and fails when a
  tool has no row in the table of calls aimed at another project.
- **`page_create` and `page_move` for unlimited connections:** the `page_in_scope` checks on `parent`, `after` and
  the page run for a limited scope only. An unlimited connection keeps its old messages ("parent_id: Pick a page in
  this workspace."), as AC-16 requires; a limited one gets "Not found." for a missing page and for a page of another
  home alike.
- **Candidates in "No single page is titled…":** they name pages inside the scope, so the message for a limited
  connection can still list a PAY page. The WEB page is never named.
- **Route walk:** `every_token_route_is_closed_to_a_limited_key_aimed_at_another_project` in
  `tests/connection_projects.rs` walks every route in `src/routes/web.rs` behind `authenticate_token` with a
  limited key aimed at WEB. A route added later fails the test until it is scoped on purpose.
- **Added by main after this plan:** the MCP tools `epic_page_add` and `epic_page_remove` and `pages` in `epic_get`
  resolve the epic through `epic_in_scope` and the page through `page_in_scope` (a Wiki page is refused for a
  limited connection); `epic_get`'s `pages` are filtered by scope.
