# Plan: agent access (delegation, OAuth, device code, API keys, MCP)

Status: Agent identity reworked 2026-12-07: credentials authenticate a person; runners create agents by name. Schema approved (tasks 1.1 and 2.1); four unused columns dropped after the rework (see "Schema after the rework"). Code started (OAuth, Connections); the rework changes tasks 1.2, 2.3, 2.4, 2.5 and 3.2. Token scope widened to /api, /mcp and the runner connection on 2026-12-07.

## Goal

A person's own program (Claude Code, Codex, a script) can work issues in Denrei through MCP: read the issue,
change its status, comment, create issues. Every write shows as the person who authorized the program.
Agents are workspace members that runners create by name (`docs/plans/agent-runner.md`); issues can be
delegated to them.

## User answers (2026-12-07)

- Approved: the agent is a workspace member of kind `agent`. (Chosen over Linear's agent-as-OAuth-app.)
- **Credentials authenticate a person only**: OAuth tokens (any OAuth client, DCR or registered) and personal
  API keys. There are no agent keys and no "Act as" choice on the consent or device screens.
- **No hand-made agents**: no create or edit of agents in Settings or the API. Settings → Agents lists agents
  with Remove only.
- **Runners create agents.** The runner sends the agent name at connect; the host finds or creates the agent
  (a `users` row of kind `agent` plus a workspace membership) by name per workspace, under the workspace lock.
  One credential can run many agents; two runners that send the same name are the same agent.
- **MCP without a runner** always acts as the person who authorized. MCP never creates agents.

## How Linear does it (research 2026-12-07; measured on linear.app/developers unless marked)

- Agent = OAuth app installed with `actor=app` by a workspace admin; scopes `app:assignable`, `app:mentionable`.
- Assigning to an agent sets `delegate`; the human `assignee` stays accountable.
- Auth-code tokens: access 24 h, refresh 30 days, rotating; PKCE; `client_credentials` gives a 30-day app
  token; revoke at `/oauth/revoke`.
- Agents change status and comment with ordinary API mutations under the app token (assumed).
- MCP at `mcp.linear.app/mcp` (+ `/mcp/readonly`): OAuth 2.1 with DCR; metadata advertises CIMD and S256 only;
  also takes a bearer OAuth token or API key. Interactive MCP logins act as the human.
- No device authorization grant.
- Stock MCP clients cannot send `actor=app` or keep a client secret, so a copy of Linear could never let an
  MCP client act as the agent. So here a credential acts as the person, and agents come from runners.

## MCP client facts

- MCP authorization `2025-11-25`: RFC 9728 protected-resource metadata MUST; RFC 8414 server metadata MUST;
  PKCE S256 MUST; client sends `resource` (RFC 8707) on authorize and token; CIMD SHOULD, DCR MAY. (measured)
- Claude Code 2.1.339: registers by DCR at `/oauth/register` (a new client_id on every login). Authorize sends
  `response_type=code`, `client_id`, `code_challenge` (S256), `state`, `scope=read+write`,
  `resource=https://dev.denrei.dev/mcp` and `redirect_uri=http://localhost:<port>/callback`. The port is random
  per login (55591, then 57229). (measured 2026-12-08)
- Claude Code needs no CIMD here; `--callback-port` fixes the port only for pre-registered servers. (measured 2026-12-08)
- Claude Code connects after consent and `claude mcp list` shows Connected; `claude mcp login <name>` runs OAuth
  from the shell with `--no-browser`; the `/mcp` panel needs a Claude login. It did not list the 7 tools
  itself (needs a model session). (measured 2026-12-08; tool listing assumed)
- Claude Code `headersHelper`: a shell command that writes one JSON object of string pairs to stdout, for example
  `{"Authorization":"Bearer <token>"}`; 10 s limit; run on each connect and after a 401 or 403; env
  `CLAUDE_CODE_MCP_SERVER_NAME` and `CLAUDE_CODE_MCP_SERVER_URL`; with an `Authorization` header there is no OAuth
  fallback. A valid helper token showed Connected; a bad one showed "Failed to connect ... HTTP 401".
  (measured 2026-12-08)
- Codex CLI 0.167.1: `codex mcp add <name> --url <url>` then `codex mcp login <name> --no-browser` registers by
  DCR and sends the same params, with `redirect_uri=http://127.0.0.1:<port>/callback` and a random port per
  login (37113, then 39275, each with a new client_id). The loopback listener caught the redirect;
  stored scope `write`. (measured 2026-12-08)
- Codex could not list tools: it has no model login in the spike. A raw `tools/list` with its token returned the
  7 tools. Codex also has `http_headers_helper`; its JSON shape was not checked. (measured with curl; Codex
  listing assumed)
- Both clients register by DCR, so CIMD is not needed. Exact-match `redirect_uri` works because each run
  registers its own port. `/oauth/revoke` answered 200 and the token then got 401 on `/mcp`. (measured 2026-12-08)

## Current state (checked 2026-12-07)

- Laravel Rust 0.2.0 has no OAuth server, API tokens or device flow; only the `RequestGuard` hook
  (crate `docs/authentication.md`, "Stateless authentication") and a social-login OAuth client.
- `src/http/guards.rs:18-33` `AppGuard` resolves the SPA user per auth mode; `src/routes/web.rs:71-106` mounts
  `/api` in the web group (session, CSRF) behind `Authenticate::via::<AppGuard>()`. Tokens are also accepted on
  `/api`, `/mcp` and the runner connection (see Architecture).
- `users` (`src/models/user.rs:10-24`) has no `kind`; `issues` has `assignee_id`, `reporter_id`, no
  `delegate_id` (`src/models/issue.rs:27-28`).
- `activity.on_behalf_of` exists (migration `0001_01_01_000011` line 14); `record_activity`
  (`src/actions/activity.rs:35-47`) never sets it.
- `WorkspaceMember.role` is free text; `MemberPolicy::manage` allows `owner | admin`
  (`src/models/workspace_member.rs:22-28`); `members::update` can set any role
  (`src/http/handlers/members.rs:171-178`).
- Issue create/update and comment create run inline in `src/http/handlers/issues.rs` and `comments.rs`;
  `issues::index` lists one project with `limit(1000)` (`issues.rs:89-93`).
- `RESERVED_SLUGS` (`src/http/handlers/workspaces.rs:31-48`) lacks `oauth`, `device`, `mcp`.
- `main.rs:8` boots the whole app (config, Postgres) before any console command.
- No MCP code, no MCP crate. `ui/src/routes/$workspace/settings/api-tokens.tsx` is a placeholder page.

This plan adds: agent members, the delegate field, an OAuth 2.1 server with consent and device code, API keys,
a stateless `/mcp` endpoint, Settings pages, and two client commands in the `denrei` binary.

## Glossary changes (to `GLOSSARY.md` before code)

- **User**: a person or an agent who is a member of a workspace (today: "a person").
- **Agent**: a workspace member of kind agent, created by a runner by name; it takes delegated issues.
- **Delegate** (new): the agent an issue is handed to. The assignee stays a person.
- **Connection** (new): one grant of access: which program (OAuth client or API key), acting as the person who
  approved it, in which workspace. Revocable.
- **API key** (new): a long-lived personal secret for one Connection, created in Settings, shown once.

## Architecture

```
 SPA (session / Clerk) or Bearer dr_… ──► /api (web group) ──► handlers ──┐
                                                                     ├─► actions (issues, comments)
 Bearer dr_… ──► /mcp (stateless group) ──► McpAuth ──► tools ──────┘
                 /.well-known/oauth-protected-resource[/mcp]
                 /.well-known/oauth-authorization-server
                 /oauth/register · /oauth/token · /oauth/revoke · /oauth/device_authorization
 Browser ──────► /oauth/authorize · /device   (SPA pages, own security headers)
                 /api/oauth/consent · /api/oauth/device  (SPA JSON, session-authenticated)
```

- **Tokens are general auth.** They work on `/api`, `/mcp` and the runner connection (planned in
  `docs/plans/agent-runner.md`).
- A request with `Authorization: Bearer dr_…` and no session cookie skips the CSRF check; a request with a session cookie keeps the CSRF check even if it also sends a bearer token.
- Policies are the same for token and session requests: the token's principal is the person who authorized it, so a token can do only what that person can do in the UI.
- A `read` token gets 403 on any `/api` request other than GET or HEAD.
- The browser socket `/workspaces/{slug}/ws` stays session-only; runners use their own endpoint.
- The stateless group (`/.well-known/*`, `/oauth/{register,token,revoke,device_authorization}`, `/mcp`) is
  mounted with `routing.routes(...)`: no session, no CSRF. CORS on these paths: any origin, no credentials,
  allow `Authorization, Content-Type, MCP-Protocol-Version`, expose `WWW-Authenticate`.
- `McpAuth` (middleware on `/mcp`, not a `RequestGuard`): reads `Authorization: Bearer`, resolves a
  `Principal`, inserts it into request extensions. No token or a bad one → `401` with
  `WWW-Authenticate: Bearer resource_metadata="<APP_URL>/.well-known/oauth-protected-resource/mcp"` (plus
  `error="invalid_token"` when a token was sent). It never falls back to a session or `none` mode.
- A token resolves to one Connection. It is valid only while: not revoked, not expired, and the person
  (`user_id`) has an active membership in the Connection's workspace.
- MCP tools take no workspace argument; the workspace is the Connection's. Workspace isolation is that.
- Writes go through shared actions (extracted from the handlers in task 3.1) and record
  `actor_id = principal.user.id`, `on_behalf_of = None`. `record_activity` keeps the `on_behalf_of`
  parameter for the runner epic; nothing sets it yet.
- Agents have no role. The role API refuses agents. The membership row keeps its default role value; nothing reads it for agents. Agents never sign in:
  the password provider and `user:password` refuse `kind = agent`; Clerk cannot map to one (no
  `external_id`). No token resolves to an agent.

### Tokens

All three secrets share one shape and one check: `dr_<kind>_<connection_id>_<secret>`, `secret` = 32 random
bytes base64url, stored as sha256, compared in constant time.

| Token | kind | Stored on the Connection | Lifetime |
|---|---|---|---|
| Access | `at` | `access_token_hash`, `access_expires_at` | 1 h |
| Refresh | `rt` | `secret_hash`; the one before in `previous_secret_hash` | 30 days idle; rotates on each use |
| API key | `key` | `secret_hash` | `expires_at`: 30, 90 or 365 days, or none |

- **Refresh**: in one transaction with the Connection row locked (`FOR UPDATE`): the current hash →
  new access + refresh token; the previous hash within 30 s of `rotated_at` → `invalid_grant`, no revoke
  (a client racing itself); the previous hash later → revoke the Connection (reuse); any other hash →
  `invalid_grant`, no revoke (a forged token cannot revoke). `client_id` must match.
- A refresh issues a new access token; the old one stops working.
- `last_used_at` is written at most once a minute.

### Codes (Postgres, not the cache: consuming must be atomic)

- Authorization code: 32 random bytes, 60 s, single use by
  `UPDATE oauth_codes SET consumed_at = now() WHERE code_hash = $1 AND consumed_at IS NULL RETURNING *`.
  A second use of a consumed code revokes the Connection it produced.
- Device: `device_code` 32 random bytes; `user_code` 8 letters from `BCDFGHJKLMNPQRSTVWXZ` shown as
  `XXXX-XXXX`; 10 min; `interval` starts at 5 s and grows by 5 s on each `slow_down`.
- Expired and consumed codes are deleted by the existing hourly schedule.

### Schema (approved by the user 2026-12-07: task 1.1 and task 2.1 blocks)

```text
-- task 1.1
users.kind          text not null default 'human' check (kind in ('human','agent'))
issues.delegate_id  uuid null fk users on delete set null; index where delegate_id is not null

-- task 2.1
oauth_clients
  id text pk                         -- uuid string for DCR clients; 'denrei-cli' seeded
  name text not null                 -- <= 100
  redirect_uris jsonb not null       -- array of strings, check jsonb_typeof = 'array' and jsonb_array_length <= 5; >= 1 for DCR clients
                                     -- the app checks each URI <= 500 characters
  created_at timestamptz not null

connections
  id uuid pk
  workspace_id uuid not null fk workspaces on delete cascade
  user_id uuid not null fk users on delete cascade          -- the person
  client_id text null fk oauth_clients on delete cascade    -- null for an API key
  name text null                                            -- API keys, <= 100
  scope text not null check (scope in ('read','write'))
  secret_hash bytea not null
  previous_secret_hash bytea null
  rotated_at timestamptz null
  access_token_hash bytea null
  access_expires_at timestamptz null
  expires_at timestamptz null
  last_used_at timestamptz null
  created_at timestamptz not null
  revoked_at timestamptz null
  index (workspace_id, user_id) where revoked_at is null

oauth_codes
  id uuid pk
  kind text not null check (kind in ('authorization','device'))
  code_hash bytea not null unique
  user_code text null unique                -- device only
  client_id text not null fk oauth_clients on delete cascade
  redirect_uri text null                    -- authorization only
  code_challenge text null                  -- authorization only, S256
  scope text null check (scope in ('read','write'))
  workspace_id uuid null fk workspaces on delete cascade   -- set on approval
  user_id uuid null fk users on delete cascade             -- the person, set on approval
  status text not null default 'pending' check (status in ('pending','approved','denied'))
  interval_seconds int not null default 5
  last_polled_at timestamptz null
  expires_at timestamptz not null
  consumed_at timestamptz null
  connection_id uuid null fk connections on delete cascade
  created_at timestamptz not null
```

Agent email placeholder `agent-<id>@agents.invalid` (bd memory `agents-are-users`). Removing an agent sets
its `workspace_members.removed_at`; no `users` row is deleted (activity, comments and issues reference it).

Schema after the rework: a Connection and a code carry one person, `user_id`. Four columns were dropped (`connections.granted_by`, `oauth_codes.granted_by`, `users.description`, `users.created_by`).

### Rust types

```rust
pub enum UserKind { Human, Agent }
pub enum Scope { Read, Write }

pub struct Principal {
    pub user: User,
    pub connection: Connection,
}

impl Principal {
    pub fn can_write(&self) -> bool;              // connection.scope == Write
}
```

`McpAuth` builds `Principal`; tool handlers read it from extensions. `record_activity` gains
`on_behalf_of: Option<Uuid>`; SPA and MCP handlers pass `None`.

### Metadata

```json
// GET /.well-known/oauth-protected-resource/mcp  (also served without /mcp)
{ "resource": "<APP_URL>/mcp", "authorization_servers": ["<APP_URL>"],
  "scopes_supported": ["read", "write"], "bearer_methods_supported": ["header"] }

// GET /.well-known/oauth-authorization-server
{ "issuer": "<APP_URL>",
  "authorization_endpoint": "<APP_URL>/oauth/authorize",
  "token_endpoint": "<APP_URL>/oauth/token",
  "registration_endpoint": "<APP_URL>/oauth/register",
  "revocation_endpoint": "<APP_URL>/oauth/revoke",
  "device_authorization_endpoint": "<APP_URL>/oauth/device_authorization",
  "response_types_supported": ["code"],
  "grant_types_supported": ["authorization_code", "refresh_token",
                            "urn:ietf:params:oauth:grant-type:device_code"],
  "code_challenge_methods_supported": ["S256"],
  "token_endpoint_auth_methods_supported": ["none"],
  "scopes_supported": ["read", "write"],
  "authorization_response_iss_parameter_supported": true }
```

Scope: omitted → the person picks on the consent screen (default read and write); `read` → read; any value
containing `write` → write. `resource` must equal `<APP_URL>` or `<APP_URL>/mcp` on authorize, device authorization and
token requests; otherwise `invalid_target`. A token works on `/api`, `/mcp` and the runner connection.

## Flows

1. **Agents appear** when a runner connects (`docs/plans/agent-runner.md`): the host finds or creates the
   agent by name per workspace. Settings → Agents lists them with their labels. Remove (admins and owners) sets
   `workspace_members.removed_at`. No create or edit by hand.
2. **Register a client.** `POST /oauth/register` (rate-limited per IP): `redirect_uris` each `https://`
   without fragment or userinfo, or loopback `http://127.0.0.1`, `http://[::1]`, `http://localhost` (any
   port, RFC 8252 §7.3); `token_endpoint_auth_method` must be `none`; `grant_types` ⊆
   `authorization_code, refresh_token`. Clients with no Connection are deleted after 24 h.
3. **Connect Claude Code (consent).** `claude mcp add --transport http denrei <APP_URL>/mcp` → `/mcp` 401
   with `resource_metadata` → metadata → register → browser opens `GET /oauth/authorize?response_type=code&
   client_id&redirect_uri&code_challenge&code_challenge_method=S256&state&resource[&scope]`.
   - The server checks `client_id` and `redirect_uri` first. A bad one shows an error page, never a redirect.
     Other errors (PKCE, `resource`, scope) redirect with `error`, `state`, `iss` (RFC 6749 §4.1.2.1).
   - Not signed in → sign-in, then back; the return path must be a same-origin relative path.
   - Consent page: client name marked "Unverified app", the redirect host, workspace picker, scope. Allow or Deny → `POST /api/oauth/consent` re-validates every parameter and
     returns `redirect_url`: Allow → `code`, `state`, `iss`; Deny → `error=access_denied`, `state`, `iss`.
   - `POST /oauth/token` (`authorization_code`, `code`, `code_verifier` 43–128 chars, `client_id`,
     `redirect_uri`, `resource`) → both must match the code → creates the Connection → access + refresh
     token. Responses carry `Cache-Control: no-store`.
4. **Connect a headless machine (device code).** `denrei login --device <APP_URL>` →
   `POST /oauth/device_authorization` (client `denrei-cli`, `resource`, rate-limited per IP) → prints
   `<APP_URL>/device` and the user code (no `verification_uri_complete`) → the person opens `/device`,
   types the code (5 wrong codes per person per 10 min, then 429), sees "Only enter a code you started
   yourself", then the same consent (workspace picker, scope) → `POST /api/oauth/device` approves or denies → the CLI polls
   `/oauth/token` with `grant_type=urn:ietf:params:oauth:grant-type:device_code`: `authorization_pending`,
   `slow_down` (interval += 5 s), `expired_token`, `access_denied`, then tokens → writes
   `$XDG_CONFIG_HOME/denrei/credentials.json` (0600; per server URL: refresh token, access token, expiry).
   `denrei token [--url]` prints a valid access token, refreshing under a file lock when it expires;
   `denrei token --headers` prints `{"Authorization":"Bearer …"}` for Claude Code's `headersHelper`.
   Both commands run before the app boots (no config or Postgres needed).
5. **API key.** Settings → API keys (personal only): name, scope, expiry → shown
   once → `Authorization: Bearer dr_key_…` on `/api`, `/mcp` or the runner connection.
6. **Delegate.** Issue properties → Agent picker (agents only). If the issue has no assignee, the delegator
   becomes the assignee; an existing assignee stays. `delegate_id` must be an agent; `assignee_id` must be a
   person. Activity "Sam delegated to Builder"; live sync updates open pages.
7. **A connected program works.** `issue_list {assignee: "me"}` → `issue_get` → `issue_update {status}` →
   `comment_create`. Activity "Sam moved to In Progress". Agent activity "Builder (for Sam) …" comes from the
   runner epic.
8. **Revoke.** Settings → Connections (OAuth logins and keys you approved): a member sees and revokes
   their own, admins and owners all of them.
   `POST /oauth/revoke` (RFC 7009): a `dr_at_` or `dr_rt_` token of the given `client_id` revokes its
   Connection; it always answers 200. Removing a member revokes every Connection they approved.

## MCP endpoint

- Built on **rmcp ~3.12** (approved 2026-12-07; features `server`, `macros`, `schemars`,
  `transport-streamable-http-server`), mounted as a Tower service at `/mcp` inside the stateless route group,
  wrapped by `McpAuth`. rmcp speaks MCP `2026-07-28` (stateless, `server/discover`, per-request `_meta`) and
  `2025-11-25`; `with_legacy_session_mode(false)` keeps older versions stateless too. Set its
  `allowed_hosts` to the `APP_URL` host (the default is localhost only).
- rmcp handles JSON-RPC dispatch, version negotiation, notifications (202), and tool schemas. We write
  `McpAuth` (401 with `resource_metadata`), passing `Principal` to tool handlers (task 3.2 checks how rmcp
  exposes request parts), read-only filtering of `tools/list`, and the tools.
- An `Origin` header other than `APP_URL` → 403.
- `tools/list` leaves out write tools for a `read` Connection; calling one returns a tool error
  (`isError: true`, "This key is read-only").
- Tools, workspace = the Connection's:

| Tool | Input | Result |
|---|---|---|
| `project_list` | — | projects: id, key, name |
| `project_get` | `project` (key) | statuses (name, category), labels (name), members (id, name, kind) |
| `issue_list` | `project?` (key), `status?` (name), `assignee?` (member id or `me`), `delegate?` (agent id), `limit?` (≤ 100, default 50) | issues, most recently updated first: key, title, status, assignee, delegate, labels |
| `issue_get` | `key` | issue with markdown description, comments, relations |
| `issue_create` | `project` (key), `title`, `type` (`bug`\|`task`), `description?`, `status?`, `assignee?`, `delegate?`, `labels?` (names) | the issue |
| `issue_update` | `key`, `title?`, `description?`, `status?`, `assignee?`, `delegate?`, `labels?` (names, replaces) | the issue |
| `comment_create` | `key`, `body` (markdown), `parent_comment_id?` | the comment |

  Names match case-insensitively within the project; an unknown name is a tool error listing the valid ones.
  `issue_list` has no cursor (ponytail: 100 most recent; add a cursor when an agent needs more).

## Security headers on `/oauth/authorize` and `/device`

Explicit routes ahead of the SPA fallback (`src/routes/web.rs:169`) serve the SPA with
`Content-Security-Policy: frame-ancestors 'none'`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`,
`Cache-Control: no-store`. `oauth`, `device` and `mcp` join `RESERVED_SLUGS`.

## UI (port from the prototype `../tasktracker/ui`)

| Surface | Port from | Notes |
|---|---|---|
| Consent `/oauth/authorize` | `src/features/auth/consent.tsx`, `ConsentView.tsx`, `routes/oauth/authorize.tsx` | add Unverified app, redirect host; drop the project picker; no Act as |
| Device `/device` | new, composed from the consent form | code input, warning, then the same consent (no Act as) |
| Settings → Agents | `src/features/agents/AgentsDirectory.tsx` | list with labels and Remove only; no create, edit, profile or access page (no `AgentProfile`, `AgentAccess`, `InstallAgentDialog`) |
| Settings → API keys, Connections | `src/features/settings/ApiSection.tsx` | replaces `ui/src/routes/$workspace/settings/api-tokens.tsx`; key shown once |
| Agent (delegate) picker | `src/containers/IssuePropertiesContainer.tsx:141` | beside Assignee in `ui/src/features/issues/IssuePropertyPickers.tsx` |
| Activity "X (for Y)" | — | `ui/src/features/issues/activity-text.ts` |

Every page and dialog gets stories for each state (consent: default, invalid request; device:
code entry, wrong code, consent, done). The consent and device stories are the mockups the user approves
before wiring.

## Acceptance criteria

```
AC-1  As an admin, I want to see and remove agents, so that I control who works in the workspace.
      GIVEN agent "Builder" (created by a runner) WHEN an admin opens Settings → Agents THEN it is listed with
      its labels and Remove only; Remove sets its membership `removed_at`. GIVEN a member WHEN they remove THEN 403. No
      create or edit endpoint exists for agents (POST/PATCH → 404 or 405).
      Verify by: Rust test, live check.
AC-2  As a member, I want to delegate an issue to an agent, so that it works while I stay accountable.
      GIVEN an issue without assignee WHEN I set Agent = Builder THEN delegate = Builder, assignee = me.
      GIVEN an assignee Ann THEN Ann stays. Delegating to a person or assigning an agent → 422.
      Verify by: Rust test.
AC-3  As a member, I want Claude Code to work as me, so that its work is mine.
      GIVEN `claude mcp add --transport http denrei <url>/mcp` WHEN I approve on the consent screen (no Act as
      choice) THEN `issue_list` works in Claude Code. Same with `codex mcp login`.
      Verify by: live check with real Claude Code and Codex.
AC-4  As a member, I want to see who did what.
      GIVEN Sam connected Claude Code WHEN it moves an issue to In Progress and comments THEN activity reads
      "Sam moved to In Progress" (actor_id = Sam, on_behalf_of null) and an open issue page updates without
      reload. GIVEN an activity row with actor Builder and on_behalf_of Sam THEN the text reads
      "Builder (for Sam) …".
      Verify by: Rust test, activity-text unit test, live check.
AC-5  As a member on a headless server, I want a device code login.
      GIVEN `denrei login --device <url>` WHEN I enter the code and allow THEN the CLI stores credentials and
      `denrei token --headers` prints a header that works on /mcp. Before approval the poll answers
      `authorization_pending`; polling too fast → `slow_down` and a longer interval; expired →
      `expired_token`; denied → `access_denied`. Each lookup and approval on /device counts as one try, right or wrong,
      per person (5 per 10 minutes) and per IP (20); once the tries are used, further tries answer 429.
      Verify by: Rust test, live check.
AC-6  As a member, I want API keys for scripts.
      GIVEN Settings → API keys WHEN I create a write key THEN it is shown once and works on /mcp; a read key
      does not list write tools and a write call returns a tool error; an expired key → 401. There is no
      way to create a key for an agent.
      Verify by: Rust test, live check.
AC-7  OAuth happy path: GIVEN a registered client WHEN it exchanges a code with the right verifier THEN it
      gets tokens; WHEN it refreshes THEN it gets a new pair and the old access token → 401.
      Verify by: Rust test.
AC-8  Error: a wrong PKCE verifier, another client_id, another redirect_uri, or a resource other than
      <APP_URL>/mcp → `invalid_grant` / `invalid_target`; a code used twice → `invalid_grant` and the
      Connection from the first use is revoked.
      Verify by: Rust test.
AC-9  Error: a refresh token rotated more than 30 s ago used again → 401 and the Connection is revoked; a
      forged refresh token for a real Connection → `invalid_grant` and the Connection still works.
      Verify by: Rust test.
AC-10 Error: GIVEN a revoked Connection or a removed member WHEN any of its
      tokens is used THEN 401.
      Verify by: Rust test.
AC-11 Error: a Connection for workspace A never reads or writes workspace B, even when its member belongs
      to B. A token on an /api route of workspace B → 404, as for a non-member.
      Verify by: Rust test.
AC-12 Error: /oauth/authorize with an unknown client or unregistered redirect_uri shows an error page and
      does not redirect; with a bad code_challenge_method → redirect with error and state; Deny → redirect
      with `error=access_denied`, state and iss; registering a `javascript:` or non-loopback `http:`
      redirect → 400; a loopback redirect on another port is accepted.
      Verify by: Rust test.
AC-13 Error: /oauth/revoke answers 200 for any token; a token of another client_id is not revoked.
      Verify by: Rust test.
AC-14 /oauth/authorize and /device carry frame-ancestors 'none', X-Frame-Options DENY, no-referrer,
      no-store; /oauth/token carries no-store.
      Verify by: Rust test.
AC-15 Error: the role API refuses an agent; an agent has no role shown in the product; an agent cannot sign in by password; `user:password` on an
      agent fails; no token resolves to an agent.
      Verify by: Rust test.
AC-16 MCP transport: a `2026-07-28` and a `2025-11-25` client both list tools; foreign Origin → 403; no
      token → 401 with `WWW-Authenticate: Bearer resource_metadata=…`.
      Verify by: Rust test.
AC-17 A member sees and revokes only the Connections they approved; an admin sees and revokes all.
      Verify by: Rust test.
```

## Phases and tasks

1. **Agents and delegation**
   - 1.1 Schema approval (`users.kind`; `issues.delegate_id`) + glossary.
   - 1.2 (changed) Agents list and remove API + Settings → Agents list UI (port, no create or edit; labels, no role); role API refusal for agents,
     sign-in refusal (AC-1, AC-15).
   - 1.3 Delegate field: API, picker, rules, activity, live sync (AC-2).
   - 1.4 `record_activity(.., on_behalf_of)` and "X (for Y)" activity text; nothing sets it yet (AC-4 server half).
2. **OAuth and keys**
   - 2.1 Schema approval (`oauth_clients`, `connections`, `oauth_codes`); `RESERVED_SLUGS`.
   - 2.2 Spike: confirm Claude Code and Codex register by DCR and Claude Code's `headersHelper` output
     shape, against a stub; record the result here.
   - 2.3 (changed) Connections core: token shape, `McpAuth`, `Principal` (person only), bearer on `/api`, stateless route group + CORS, personal API keys API
     and UI (no agent keys), Connections list and revoke, member removal revokes (AC-6 server half, AC-10, AC-11, AC-17).
   - 2.4 (changed: consent page has no Act as) OAuth server written in-house on the approved tables (no OAuth crate): metadata, DCR, `/oauth/authorize` + consent page + `/api/oauth/consent`, token
     (code, refresh), revoke, headers (AC-7, AC-8, AC-9, AC-12, AC-13, AC-14). Each endpoint gets a test per security rule it
     owns: PKCE S256 and exact `redirect_uri` match (authorize, token); atomic single-use code, refresh rotation with reuse
     detection, constant-time secret compare, the `resource` check, `iss` in the authorize response (token, authorize).
   - 2.5 (changed: no Act as) Device flow (in-house): endpoints, `/device` page, `/api/oauth/device`, `denrei login --device`,
     `denrei token` (AC-5). Tests: user-code alphabet `BCDFGHJKLMNPQRSTVWXZ`, brute-force limit on user-code entry,
     `slow_down` interval growth, the `resource` check, single-use device code.
3. **MCP**
   - 3.1 Extract issue create/update and comment create from the handlers into actions that take
     `on_behalf_of`; the handlers call them. No behavior change.
   - 3.2 (changed: no `delegate: "me"`, no on_behalf_of) `/mcp` on rmcp: `McpAuth`, Principal into tool handlers, the seven tools (AC-6 MCP half, AC-16).
   - 3.3 Live check on dev with real Claude Code and Codex (AC-3, AC-4, AC-5, AC-6).

## Not building now

- Linear-style OAuth apps with a client secret and `client_credentials`: add with webhooks for agents hosted
  by others.
- Agent sessions and activities, `agent_wait_for_work`, webhooks, the runner: the next epic.
- Agent keys, "Act as" on the consent and device screens, and hand-made agents (create or edit in Settings or
  the API): removed by the 2026-12-07 rework. MCP never creates agents.
- CIMD (unless task 2.2 shows a client needs it), per-agent project limits, scopes finer than read/write,
  `/mcp/readonly`, MCP resources and subscriptions, search and cursors in `issue_list`, agent avatars
  beyond initials.
- An absolute lifetime cap on OAuth Connections: idle expiry (30 days), revoke, and removal of the
  removal of the member cover it.

## Open questions

- ~~Who may act as an agent?~~ No one: credentials authenticate a person only (user, 2026-12-07).
- ~~API keys?~~ Yes, personal only (user, 2026-12-07).
- ~~Who may create agent API keys?~~ No one: there are no agent keys (user, 2026-12-07).
- ~~How do agents come to exist?~~ A runner sends the name at connect; the host finds or creates it per workspace (user, 2026-12-07).
- ~~Where do codes live?~~ `oauth_codes` in Postgres (atomic consume, replay detection).
- ~~Signed or stored access tokens?~~ Stored hash, one check for all three token kinds.
- ~~Tokens on /api?~~ Yes: tokens are general auth on `/api`, `/mcp` and the runner connection (user, 2026-12-07).
- ~~MCP SDK?~~ rmcp ~3.12 (user, 2026-12-07).
- ~~OAuth server crate?~~ None (user, 2026-12-07): the OAuth endpoints are written in-house on the approved tables; oauth-as 1.2.0 needed 4 more tables.

## Review record

- 2026-12-07: draft by the lead (Claude Opus).
- 2026-12-07: crates researched (sonnet); user approved rmcp ~3.12; oauth-as 1.2.0 was approved, then dropped for an in-house server (2026-12-07).
- 2026-12-07: adversarial review by agy neon (gemini-4-neon-high), 24 findings. All accepted except the
  absolute Connection lifetime cap (struck above). Main changes: tokens on `/mcp` only (removed the CSRF,
  workspace-pinning, `/api/me` and `/ws` findings); stored access tokens; refresh reuse detection by the
  previous hash with a 30 s race window; codes in Postgres; grantor must stay a member; DCR and redirect
  rules; consent Deny and error redirects; security headers; device rate limits and `slow_down`; MCP
  transport rules; client commands before app boot; `oauth_clients.id` as text; soft agent removal;
  reserved slugs; glossary fixes; action extraction step; explicit tool inputs; ACs for the missing paths.
- 2026-12-07: user reworked agent identity (bd memory `agent-identity-model`): person-only credentials, runners create agents by name, no Act as, no hand-made agents. Plan edited by the lead.
- 2026-12-07: four unused columns dropped after the identity rework (user approved).
