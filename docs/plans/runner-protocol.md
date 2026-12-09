# Plan: runner protocol, agent sessions and the runner refactor

Status: draft 2026-12-08, design confirmed by the user 2026-12-08 (method set and payload shapes,
schema, the `client/` crate and its dependencies, the runner CLI, agent states); N1-N5 accepted by
the user 2026-12-08. Architecture review run 2026-12-08 (30 findings, applied; see "Review record").
N6-N11 answered by the user 2026-12-08 (N9 rejected, N8 changed; all applied). Nothing open. No code
yet. Extends and partly supersedes `docs/plans/agent-runner.md` (approved) and
`docs/plans/runner-view.md` (draft). AGENTS.md: no runner protocol change without the user's
approval, and the protocol has no version field. The session UI (sessions block, transcript drawer,
diff dialog, answer buttons, and the browser fan-out of live updates) is a separate plan; this plan
ships the server and runner halves it will use.

## Goal

A member delegates an issue to an agent. The agent's runner, on a developer machine, opens a
session for it: it prepares the project's code in its own git worktree, gives the agent the first
prompt, and reports what happens. Denrei stores each session's state and usage, posts the agent's
permission questions as issue comments that any member answers, relays a live transcript to
whoever subscribes, and returns the worktree's diff on request. A comment that mentions the agent
continues its session. Marking the issue done, canceling it or taking the agent off it stops and
closes its sessions and removes their worktrees.

The runner is rebuilt around this: one long-lived agent process hosting all sessions, a supervisor
that restarts it after a crash or an idle stop, and a typed JSON-RPC 2.0 link to Denrei over one
outbound WebSocket. Each agent has at most one runner, which signs in through OAuth as that agent;
any member creates agents in Settings → Members.

## User decisions this plan follows

Read with `bd memories runner`. Where two disagree, the later one wins; each conflict is listed
under "Conflicts found".

| Key | Date | What it fixes here |
|---|---|---|
| `runner-protocol-decision` | 2026-12-08 | Own protocol between Denrei and the runner; the runner alone speaks ACP; no protocol version; every message, field or close code change needs approval |
| `runner-protocol-messages` | 2026-12-08 | JSON-RPC 2.0 through an existing crate; one hello carries everything; the runner computes state and restarts a crashed agent with backoff; worktree per session; transcript on the runner only |
| `runner-protocol-sessions` | 2026-12-08 | Server opens sessions freely; workspace directory with a folder or clone per project; several sessions per issue; permission questions answered by any member as an issue comment; subscriptions in v1 |
| `runner-protocol-sessions-2` | 2026-12-08 | Worktree per session in `<workspace>/<project-key>/`; plain folder shared; project repo URL setting; `session/subscribe` returns the transcript so far then streams; server subscribes once and fans out; `session/state` always sent |
| `runner-protocol-lifecycle` | 2026-12-08 | No agent start/stop commands; transcripts at `<workspace>/.denrei/sessions/<id>.jsonl`, 10 MB cap, deleted 30 days after close; resume open sessions after a runner restart via ACP `session/load`, else ended "runner restarted"; 5 crashes in 10 min with backoff 1 s..60 s → failed; hello may carry nulls with state failed |
| `runner-protocol-agent-process` | 2026-12-08 | The agent starts with the runner; stops after 1 h idle; the next prompt starts it and resumes via `session/load`, else the session ends "agent stopped"; one agent process hosts all sessions; re-send open permission requests on reconnect |
| `runner-protocol-session-triggers` | 2026-12-08 | Delegating opens a session; a comment that mentions the agent goes to its latest session on the issue; first prompt is issue key, title, description and link; done, canceled, duplicate or un-delegated → cancel and close all its sessions |
| `runner-protocol-spec-reconcile` | 2026-12-08 | Denrei stores a session row; session states `working, asking, idle, ended` + reason, spec renamed; usage on `session/state`; the spec's `claude -p` runner delivery is replaced |
| `runner-acp-crate-approved` | 2026-12-08 | `agent-client-protocol` ~5.7 for server and runner (runner adds feature `process`); Lines over WebSocket adapters; protocol v2 off; first task is a spike |
| `runner-view-decisions` | 2026-12-08 | Agent options in `RunnerRegistry` memory only; the runner sends no machine name |
| `runner-61-folded` | 2026-12-08 | The old live test 6.1 is not run; its checks fold into this plan's live test |
| `runner-auth-decision` | 2026-12-08 | Runners sign in with OAuth only (`login --oauth` with PKCE and a loopback redirect, or `login --device`); the agent is picked on the consent or device screen; the token is bound to that agent; the runner stores and refreshes it; no `DENREI_TOKEN`, no API keys for runners; agents are created in Settings → Members, never by runners; hello drops `agent` (approved protocol change) |
| `runner-enrollment-postponed` | 2026-12-08 | Enrollment codes for unattended provisioning postponed; `--name` optional, a docker-like `adjective_noun` name is generated at login and kept; any member may create agents |
| `runner-one-per-agent` | 2026-12-08 | One runner per agent; no runner picking; a second runner login for an agent that has one is refused (delete the old runner first); a mention while the runner is offline is rejected ("agent offline") |
| `runner-catch-up` | 2026-12-08 | No replay of missed mentions; only a runner restarting with interrupted sessions catches up, on current state only; sessions belong to issues and, later, pages; not epics |
| `runner-round-2026-12-08b` | 2026-12-08 | Interrupted sessions: the agent re-reads current state itself through Denrei MCP (no new method); delegating to an agent whose runner is offline records a waiting session, sent as `session/new` when the runner connects; agent states `idle, working, asking, failed, disconnected`; agent names are not unique, mentions pick by id |
| `runner-round-2026-12-08c` | 2026-12-08 | Schema approved (`agent_sessions` without a page anchor, `projects.repo_url`, `users.avatar_hue`, `connections.granted_by` + `oauth_codes.granted_by`); `client/` crate and its dependencies approved; Failed recovers only by restarting the runner; worktrees removed when the issue closes |
| `runner-round-2026-12-08d` | 2026-12-08 | Worktrees removed when the issue closes or after 30 days of inactivity, their branches with them; session UI is a separate plan; runner CLI approved; value types approved (labels `key=value`, later quota fields); `usage.model` decided after measuring the agents |
| `runner-round-2026-12-08e` | 2026-12-08 | `stop_reason` = ACP's five only; a failed turn is a JSON-RPC error and `session/state` carries the reason; `session/update` payloads and permission choices mirror ACP 1:1; simple params are `{session_id}`; `runner/quota` postponed |

The method set (user, 2026-12-08, with every change above applied, and renamed by the user's N8 answer the same day so that no method shares a name with an ACP method: `hello` → `runner/hello`, `session/new` → `session/open`, `session/prompt` → `session/send`, `session/cancel` → `session/stop`, `session/close` → `session/end`, `session/update` → `session/progress`, `session/permission` → `session/ask`; the decision keys above keep the old words):

- runner → Denrei: `runner/hello` (request) `{name, labels, agent_info?, options?}` → `{}` or a JSON-RPC error;
  `runner/state` (notification) `{state: idle|working|asking|failed, reason?}`;
  `session/state` (notification, always sent) `{session_id, state: working|asking|idle|ended, reason?,
  usage?: {input_tokens, output_tokens, cache_read_tokens, active_ms, cost_usd?, model}}`;
  `session/progress` (notification, only while subscribed) `{session_id, update}` with `update` an
  ACP `SessionUpdate` of one of five kinds (N4, accepted);
  `session/ask` (request) `{session_id, title, choices: [ACP PermissionOption]}` → `{choice}`.
- Denrei → runner: `session/open` (request) `{session_id, issue_key, project_key, repo_url?, prompt, model?, effort?, mode?}` → `{}`;
  `session/send` (request) `{session_id, text}` → `{stop_reason}` (ACP's five) or a JSON-RPC error
  for a failed turn (N5, accepted); `session/stop` (notification) `{session_id}`; `session/end` (request)
  `{session_id}` → `{}`; `session/subscribe` (request) `{session_id}` → `{updates: [...]}`, then live
  `session/progress`; `session/unsubscribe` (notification) `{session_id}`; `session/diff` (request)
  `{session_id}` → `{files: [{path, added, removed}], patch (max 1 MB), truncated}`.
- Errors: unknown method `-32601`, bad params `-32602`, failed turn `-32603` (N5). Close codes kept:
  `4401` credential revoked, `4403` agent removed, `4409` replaced, `4429` too many, `1009` too big,
  `4422` no hello in time; `4429` means "too many messages" only, and the runner backs off and
  reconnects (N7, approved). `agent/restart`, `runner/stop` dropped; `runner/quota` postponed. No
  version field anywhere.

## Dependencies

measured = checked today against a live system or the source on this machine. read (source) = read in
a package's source at the named version, not run. assumed (docs) = read in documentation only.

| # | Fact | Tag | Where |
|---|---|---|---|
| D1 | `agent-client-protocol` 5.7.0 exists: roles `Client`, `Agent`, `UntypedRole`; transports `Lines`, `ByteStreams`, `Channel`; `AcpAgent` and `AcpAgentConfig` behind feature `process`; derives `JsonRpcRequest`, `JsonRpcNotification`, `JsonRpcResponse`; v2 behind `unstable_protocol_v2`; no feature on by default | assumed (docs) | docs.rs/agent-client-protocol/5.7.0 |
| D2 | `#[derive(JsonRpcRequest)] #[request(method = "_hello", response = HelloResponse)]` names a custom method and its reply type. The crate is used as JSON-RPC plumbing only: every method of this protocol has a name ACP never uses (D27, N8), so no ACP built-in handler can claim it. Whether `UntypedRole` routes custom names such as `runner/hello` and `session/open` to custom handlers is **unknown**; task 0.1 measures | assumed (docs) | docs.rs .../derive.JsonRpcRequest.html |
| D3 | `Lines::new(outgoing: impl Sink<String, Error = io::Error>, incoming: impl Stream<Item = io::Result<String>>)`; one JSON-RPC message per line; a batch array gets one `-32600` with `id: null`; an `Err` from the incoming stream ends the connection; `Lines` implements `ConnectTo<R>` for every role | assumed (docs) | docs.rs .../struct.Lines.html |
| D4 | How to register custom request and notification handlers on an `UntypedRole` connection, send requests from both sides, and what an unknown method and bad params answer | **unknown**; task 0.1 measures | docs.rs shows no example |
| D5 | `agent-client-protocol` is not in `Cargo.lock` | measured | `grep -c agent-client-protocol Cargo.lock` = 0 |
| D6 | claude-agent-acp 0.115.0 advertises `loadSession: true` and `sessionCapabilities` `close`, `options`, `resume`, `list`, `fork`, `delete`, `status` | read (source) | `dist/v1/acp-agent.js:579-626` in the pnpm cache |
| D7 | claude-agent-acp answers `session/load`, `session/close`, `session/options`, `session/prompt`, `session/set_config_option` and the `session/cancel` notification | read (source) | `dist/v1/acp-agent.js:9246-9272` |
| D8 | claude-agent-acp returns per-turn `usage` `{inputTokens, outputTokens, cachedReadTokens, …}` on the `session/prompt` result, and sends `usage_update` with `cost: {amount, currency: "USD"}` (session total) and the model in `_meta["_claude/model"]` | read (source) | `dist/v1/acp-agent.js:4428-4445`, `:8963-8965`, `:2237-2254` |
| D9 | Whether codex-acp exposes usage, a model, `loadSession`, `session/close` | **unknown**; task 0.2 measures (codex-acp is not cached on this machine) | — |
| D10 | ACP stop reasons are `end_turn`, `max_tokens`, `max_turn_requests`, `refusal`, `cancelled`; an agent that fails a turn answers `session/prompt` with a JSON-RPC error | assumed (docs) | agentclientprotocol.com /protocol/prompt-turn |
| D11 | ACP `session/load` replays the conversation as `session/update` notifications before it answers | assumed (docs); task 0.2 measures with Claude | agentclientprotocol.com /protocol/session-setup |
| D12 | ACP `session/update` params are `{sessionId, update}`; `update` is tagged by `sessionUpdate` with kinds including `agent_message_chunk`, `agent_thought_chunk`, `tool_call`, `tool_call_update`, `plan`; `PermissionOption` is `{optionId, name, kind: allow_once|allow_always|reject_once|reject_always}`; the crate exposes these as `SessionUpdate`, `PermissionOption`, `StopReason` | assumed (docs); task 0.1 confirms the type paths | agentclientprotocol.com /protocol/schema |
| D13 | JSON-RPC 2.0 reserves `-32603` "Internal error" | assumed (docs) | jsonrpc.org/specification §5.1 |
| D14 | Laravel Rust `db::after_commit` runs a callback after the outermost transaction commits, in memory only | read (source) | `laravel-rust-0.2.0/docs/database.md:803-830` |
| D15 | ACP launch commands: `npx -y @agentclientprotocol/claude-agent-acp`, `npx -y @agentclientprotocol/codex-acp` | assumed (docs), from `agent-runner.md:42-47` | agentclientprotocol.com /overview/agents |
| D16 | Every MCP-capable ACP agent must accept a stdio entry in `mcpServers` on `session/new` | assumed (docs) | agentclientprotocol.com /protocol/session-setup |
| D17 | Denrei's `/mcp` (rmcp streamable HTTP, stateless) answers every POST with one JSON body, never SSE: `StreamableHttpServerConfig::with_json_response(true)` | read (source) | `src/http/mcp/mod.rs:40-53` (`:45`); `src/http/mcp.rs` was split into `src/http/mcp/` (`mod.rs`, `issues.rs`, `epics.rs`, `relations.rs`) |
| D18 | RFC 8252 §7.3: for loopback IP redirect URIs the authorization server must allow any port | assumed (docs) | RFC 8252 |
| D19 | `GET /api/me` answers a bearer token with the user's name and workspaces | read (source) | `src/routes/web.rs:144`, `src/http/handlers/me.rs:9-31` |
| D20 | The comment composer shows a refused post's server message as an error toast and keeps the text | read (source) | `ui/src/features/issues/CommentBox.tsx:65-82` |
| D21 | `memories_prompt(workspace_id, project_id)` and `PROMPT_MEMORIES` (50) are specified by the memories plan and built with this plan; the `agent_memories` table, model and actions come from epic dn-1ib, task dn-1ib.7 (in progress) | read (source) | `docs/plans/mcp-addons.md:476`, `:535`, `:714-717` |
| D22 | A refresh rotates the tokens of the same Connection (the id is in the refresh token) and sets its access hash anew, so the previous access token stops working at once | read (source) | `src/actions/oauth.rs:427-470` |
| D23 | `lock_credentials` takes a blocking `File::lock` (`src/cli.rs:193-199`) and `token_at` holds it across the refresh `await` (`:287-326`) | read (source) | `src/cli.rs` |
| D24 | `start_device` serves only `denrei-cli` | read (source) | `src/actions/oauth.rs:300-302` |
| D25 | Today `4429` closes for both "too many runners" (`src/actions/runners.rs:319`) and "too many messages" (`src/http/handlers/runner.rs:162`); the socket cap per Connection answers HTTP `429` (`:92`); the runner stops on HTTP `429` (`STOP_STATUSES`, `runner/src/runner.rs:34`) and on `4429` (`STOP_CLOSE_CODES`, `:37`) | read (source) | as cited |
| D27 | ACP method names (stable and unstable): `initialize`, `authenticate`, `session/new`, `session/load`, `session/prompt`, `session/cancel`, `session/update`, `session/request_permission`, `session/set_mode`, `session/set_model`, `session/set_config_option`, `session/list`, `session/resume`, `session/fork`, `session/close`, `session/delete`, `session/status`, `session/options`, `fs/read_text_file`, `fs/write_text_file`, `terminal/create`, `terminal/output`, `terminal/release`, `terminal/wait_for_exit`, `terminal/kill`, `$/cancel_request`. None is `runner/hello`, `runner/state`, `session/state`, `session/progress`, `session/ask`, `session/open`, `session/send`, `session/stop`, `session/end`, `session/subscribe`, `session/unsubscribe` or `session/diff` | assumed (docs) and read (source) for claude-agent-acp's handlers (D6, D7); task 0.1 checks against the crate's method-name constants | agentclientprotocol.com /protocol/schema; `dist/v1/acp-agent.js:579-626`, `:9246-9272` |
| D26 | Any active member may edit a project today (`update` checks only the membership) | read (source) | `src/http/handlers/projects.rs:105-125` |

## Current state (checked 2026-12-08, working tree on `issues/02-editor`)

Server, runner socket:

- `GET /runner/ws` is mounted at `src/routes/oauth.rs:24-26` behind `Throttle::per_minute(RUNNER_WS_PER_MINUTE)`.
- `show` (`src/http/handlers/runner.rs:63-111`) refuses an `Origin` (`:64-66`), accepts only a `dr_key_` with write scope (`:68-82`), parses one `Denrei-Runner` header into `RunnerHello` (`:84-88`), counts the socket per Connection (`:90-97`) and caps frames at `MAX_RUNNER_FRAME_BYTES` 256 KiB (`:22`, `:107-110`).
- `serve` (`:113-136`) runs `connect`, then `drive`, then `disconnect`. `drive` (`:138-186`) sends ACP `initialize` first (`:146`, built at `:307-318`), counts every inbound frame against 50 per second (`:23`, `:161`, `within_rate` `:291-305`), re-checks the token and the agent on every ping tick (`:175-178`, `check_credentials` `:275-289`), closes `4422` when `initialize` misses `initialize_timeout` (`:180-182`). `handle_text` (`:188-239`) answers every agent request with `-32601`, registers on the `initialize` reply (`:219-232`) and feeds `AcpTraffic`. `runner_close` (`:354-367`) maps the runner's close reason to three fixed forms.
- `src/runner.rs`: `RunnerConfig` (`:40-59`, `initialize_timeout` 60 s at `:16`), `RunnerKey {workspace_id, user_id, name}` (`:61-66`), `AgentState` with `Starting` (`:68-76`), `AgentChoice` and `AgentOptions` (`:78-89`, runner-view task 1.1, committed in b3359f6), `RunnerHandle` (`:91-96`), `RunnerRegistry` with `active`, `starting`, `sockets` (`:98-206`), `AcpTraffic` (`:208-248`), `request_id` (`:254-260`), `RunnerHello` with the header parser and validators (`:262-336`, base64 at `:6-7`).
- `src/actions/runners.rs`: caps `MAX_RUNNERS_PER_AGENT` 20 and `MAX_RUNNERS_PER_WORKSPACE` 200 (`:18-19`, checked at `:293`), `AgentInfo` (`:23-28`), `RunnerView` with `agent_options` (`:30-42`, `:71`), list and hub views (`:79-121`), startup sweep (`:123-157`), `delete_agent_runners` (`:159-179`), `delete_runner` (`:181-206`, refuses a live runner with `409` at `:193-195`), `agent_info` and `info_text` (`:208-216`, `:258-267`), the ACP config option parser `agent_options`, `choices`, `choice` (`:218-256`, b3359f6), `connect` that **creates the agent by name** (`:296-379`, the `create!` at `:323-346`), `register` (`:381-415`), `disconnect` (`:417-459`), `publish_state` (`:461-473`).
- `runners` table: unique `(workspace_id, user_id, name)`, status `online|disconnected` (`database/migrations/0001_01_01_000023_create_runners_table.rs:5-30`). `DELETE /api/workspaces/{slug}/runners/{runner_id}` is for managers (`src/http/handlers/runners.rs:32-44`, route `src/routes/web.rs:149`).
- `tests/runner.rs` (hello parsing, registry, `AcpTraffic`), `tests/runner_socket.rs` (live socket with a fake runner, `initialize` at `:201-212`), `tests/runner_api.rs` (list and delete), `tests/runner_options.rs` (the ACP parser, b3359f6).
- `src/hub.rs:193-248` loads live rows by model name; the `runners` arm is `:236`. Fan-out is one broadcast channel per workspace (`:27`, `:117`) fed by Postgres `NOTIFY` (`listen` `:76-92`).
- The browser socket (`src/http/handlers/live.rs`) takes one client frame type, `auth` (`:36-40`), caps client frames at 4096 bytes (`:21`), sends `hello`, `delta`, `resync` (`:89-110`).

Server, issues and auth:

- `update_issue` (`src/actions/issues.rs:575-677`) runs in one transaction under `lock_workspace`; it sets `delegate_id` (`:597-620`), defaults the assignee to the delegator (`:601-604`) and records `issue.changed` activity per field. `create_issue` (`:497-573`) also takes a `delegate_id` (`:524-531`, `:552`) under `lock_workspace`. `set_deleted_at` at `:422-454`.
- `create_comment` (`src/actions/comments.rs:117-167`) inserts a comment in a transaction under `lock_workspace` (`:135`). Mentions are `[[user:<uuid>]]` in the body (`ui/src/features/issues/Issue.page.stories.tsx:906`), so a mention names one user by id. The server has no parser for them: `src/actions/mentions.rs` is about issues that mention an issue (`mentioned_in`, `:8`).
- `principal` (`src/http/principal.rs:24-61`) resolves a token to `Principal { user, connection }` and checks that the connection's user is an active member. Connections have `user_id` and `client_id` (`src/models/oauth.rs:17-34`) and no `granted_by` (dropped by `database/migrations/0001_01_01_000021_drop_unused_agent_columns.rs`). `connections::revoke(condition)` revokes every matching live connection (`src/actions/connections.rs:149-155`). `visible_to` (`:104-106`) shows a member only the connections whose `user_id` is theirs.
- OAuth: `consent` (`src/http/handlers/oauth.rs:305-329`) and `device_decision` (`:268-292`) issue a code for `user.id`; the token exchange calls `issue_connection` (`src/actions/oauth.rs:277-298`), which inserts the Connection without a lock; `start_device` (`:300`) serves only `denrei-cli`; `registered_client` (`src/actions/oauth.rs:154-161`) matches a redirect URI exactly; `is_redirect_uri_allowed` (`:100-117`) allows `http` only for loopback hosts. Access tokens live 3600 s and refresh windows 30 days idle (`:16-17`). The seeded first-party client is `denrei-cli` with no redirect URIs (`database/migrations/0001_01_01_000022_seed_denrei_cli_client.rs`).
- `denrei login --device` and `denrei token` live in `src/cli.rs`: device flow `login` (`:216-270`), credentials file `~/.config/denrei/credentials.json` keyed by server URL (`credentials_path` `:159-166`, lock `:193-199`, read `:201-207`, write `:209-214`), refresh in `token_at` (`:287-326`, holding the blocking lock across the refresh `await`, D23). They run before the app boots (`run` `:66-89`).
- `/mcp` is `src/http/mcp/mod.rs` (`serve` `:40-53`), with tools in `src/http/mcp/{issues,epics,relations}.rs`; it answers JSON only (D17).
- `PATCH …/projects/{project_id}` (`src/http/handlers/projects.rs:105`) lets any active member edit a project (D26).
- Settings → Agents (`ui/src/features/settings/agents/AgentsSection.tsx`) lists agents with Remove (`DELETE /api/workspaces/{slug}/agents/{agent_id}`, `src/routes/web.rs:147`, `src/http/handlers/agents.rs`). Its nav item is `ui/src/layouts/SettingsLayout.tsx:16`. Members avatars use one hue for people (`ui/src/features/settings/members/MembersSection.tsx:250`); the kit has `HuePicker` (`packages/kit/src/components/app/hue-picker.tsx`).
- No table or model for agent sessions exists. `users`, `sessions` (framework login sessions) and `docs/spec/domain-model.md:37-40` (`AGENT_SESSION`, concept only) are the only hits.

Runner crate (`runner/`):

- `runner/src/options.rs:6-28` (`--url`, `--agent`, `--name`, `--label`, `-- <agent command>`); `runner/src/main.rs` reads `DENREI_TOKEN` (`:38-41`) and logs `runner exited` (`:45`).
- `runner/src/runner.rs`: connect loop with backoff 1 s..30 s, reset after 60 s (`:26-28`, `:57-84`, `:156-185`); the hello header (`:237-252`); a pipe that starts a fresh agent after each upgrade and exits when it exits (`:254-295`, `:396-431`). Tracing events (commit 94bf9af): `runner stopped` (`:117`), `invalid configuration` (`:140`), `cannot listen for signals` (`:148`), `connected` (`:167`), `connect failed` (`:178`), `reconnecting` (`:188`), `connecting` (`:197-202`), `host refused the connection` (`:214`), `session aborted` (`:298`), `connection lost` (`:305`), `agent started` (`:327`), `host closed the connection` (`:386`, `:391`), `agent exited` (`:404`), `agent killed by signal` (`:408`), `agent status unavailable` (`:415`). A `#[cfg(test)] mod tests` sits at `:447-461`, against the testing rule.
- `runner/tests/connect.rs` and `runner/tests/options.rs` test it against a fake host with `sh -c` agents.

This plan adds: a shared crate `client/` (`denrei-client`) with the protocol types and the OAuth login code; the `agent_sessions` table and `projects.repo_url`; agents created by any member with an avatar hue; agent-bound OAuth connections, one runner per agent; the protocol on `/runner/ws` in place of ACP; session actions, issue triggers, waiting sessions, permission comments and diff on the server with the API the session UI plan will use (`session/subscribe` is in the protocol and the runner; its server consumer and the browser fan-out come with the session UI plan); a rebuilt runner (supervisor, ACP bridge, sessions, worktrees, transcripts, MCP bridge, OAuth login); agents in Settings → Members.

## Conflicts found

1. ~~`runner-protocol-decision` names a `{type,…}` format and the commands `agent.restart`, `runner.stop`.~~ Later `runner-protocol-messages` (JSON-RPC 2.0) and `runner-protocol-lifecycle` (both commands dropped) win.
2. ~~`runner-protocol-lifecycle`: the runner spawns the agent when there is a task.~~ Later `runner-protocol-agent-process` wins: the agent starts with the runner.
3. ~~`runner-view-decisions`: the server asks `session/options` once per connection with `cwd "/"`.~~ Later `runner-protocol-agent-process` wins: `hello` carries `options`. runner-view task 1.2 is replaced.
4. ~~`agent-runner.md`: a lost socket kills the agent; the runner exits when the agent exits; the host is the ACP client and reads state from ACP traffic.~~ Later decisions win.
5. ~~`agent-identity-model` and `agent-runner.md`: runners create agents by name; credentials authenticate a person; runners use `dr_key_`.~~ Later `runner-auth-decision` wins.
6. ~~`agent-state-approved` shows `Starting`.~~ Later `runner-round-2026-12-08b` wins: `idle, working, asking, failed, disconnected`.
7. ~~`runner-one-per-agent`: a runner that comes back catches up on the entities that mentioned it while away.~~ Later `runner-catch-up` and `runner-round-2026-12-08b` win: no replay; only interrupted sessions catch up, and the agent does it through MCP.
8. ~~`runner-protocol-messages`: quota when the agent exposes it.~~ Later `runner-round-2026-12-08e` wins: `runner/quota` postponed.
9. ~~`runner-auth-decision` (this plan's earlier draft): owners and admins create agents, names unique.~~ Later `runner-enrollment-postponed` and `runner-round-2026-12-08b` win: any member, names not unique.
10. ~~`runner-protocol-lifecycle`: transcripts kept 30 days after close (the earlier draft kept worktrees with them).~~ Later `runner-round-2026-12-08c/d` win for worktrees: removed with their branch at close or after 30 days of inactivity. Transcripts keep the 30-day rule.
11. ~~**N4.**~~ Accepted by the user 2026-12-08. The approved method set wrote `session/update` as `{session_id, kind, ...}`; `runner-round-2026-12-08e` says payloads mirror ACP 1:1. A flat `{session_id, kind, ...ACP fields}` cannot mirror ACP: ACP's `tool_call` has its own `kind` field (read, edit, execute…). The design uses ACP's own envelope, `{session_id, update}`, with ACP's `sessionUpdate` tag in place of `kind`.
12. ~~**N3.**~~ Accepted by the user 2026-12-08. `runner-round-2026-12-08c/d` remove worktrees "when the issue closes". `session/end` carries only `{session_id}`, so the runner cannot tell an issue close from a member's Close or an un-delegation. The design removes the worktree and branch on every `session/end`.

## Glossary changes (task 1.1, before any code)

```text
**Agent**
: A workspace member of kind agent. Any member creates it in Settings → Members with a name and an
  avatar hue; two agents may share a name, and mentions pick an agent by id. It takes delegated
  issues; the person who delegates stays accountable. It has at most one runner.

**Runner**
: A program on a person's machine that signs in as one agent, starts that agent's coding program
  (an ACP agent) and runs its sessions, talking to Denrei over one outbound connection. An agent has
  at most one runner; more capacity means another agent.

**Agent state**
: What an agent does now: `idle`, `working`, `asking`, `failed` or `disconnected`. Its runner reports
  it; Denrei keeps it in memory only. `failed` lasts until the runner process restarts.
  _Avoid_: status (a runner row's `status` is only online or disconnected)

**Session**
: One piece of work by one agent on one issue, run by the agent's runner. An issue may have several.
  Its state is `waiting` (delegated while the runner is offline), `working`, `asking`, `idle` or
  `ended`, with an optional reason.
  _Avoid_: run, job, thread

**Transcript**
: What an agent said and did in a session. It lives on the runner's disk only and is deleted 30 days
  after the session closes.

**Repository URL**
: A project setting: the git repository a runner clones for the project's sessions.
```

"Agent options" stays as written.

## Architecture

```
 developer machine: denrei-runner run                                      Denrei server (one process)
┌──────────────────────────────────────────────────────────────┐        ┌──────────────────────────────────────────┐
│ main ── options, logging, signals                            │        │ /runner/ws handler (one task per socket) │
│  │                                                            │        │  ws adapter ⇄ Lines ⇄ UntypedRole conn   │
│  ├─ Link ── ws adapter ⇄ Lines ⇄ UntypedRole conn ═══════════╪═ wss ══╪═► runner/hello → RunnerRegistry (memory) │
│  │    ▲ StateBoard (latest runner/session state, permissions)│ 1 JSON │   runner/state → registry, hub, waiting  │
│  │    │ Outbox (bounded, 40/s, ordered with replies)         │ per    │   session/state → agent_sessions row     │
│  │    ▼ commands                                              │ frame  │   session/progress → validated, dropped  │
│  ├─ Sessions ── one actor per session (state machine, queue) │        │   session/ask → comment + memory         │
│  │    │ ├─ Workspace: clone, worktree, diff, removal (git)    │        │ actions::agent_sessions ◄─ issue hooks  │
│  │    │ └─ Transcripts: <ws>/.denrei/sessions/<id>.jsonl+.json│        │   (delegate, mention, status, delete)    │
│  │    ▼ ACP calls                                             │        │ /api …/sessions/* (list, cancel, close, │
│  ├─ Supervisor ── agent process: start, idle stop, backoff    │        │   answer, diff)                          │
│  │    └─ ACP bridge (Client role over stdio, feature process) │        └──────────────────────────────────────────┘
│  │         ◄─stdio─► coding agent (claude-agent-acp, codex)   │
│  └─ `denrei-runner mcp`: stdio MCP bridge the agent starts ───┼─ https ─► /mcp as the agent (fresh token)
└──────────────────────────────────────────────────────────────┘
```

### Decided

- **One shared crate, `client/` (`denrei-client`), for what both ends of the link need**: the protocol types and their limits (module `protocol`), and the OAuth login, credentials file and refresh moved out of `src/cli.rs` (module `login`). The root package and `runner/` both depend on it; `src/cli.rs` keeps only command parsing. Reason: the quality bar forbids a second copy of the login code and of every message struct, and the runner cannot depend on the root package (it boots Laravel and Postgres).
- **Runner auth is OAuth only, bound to one agent.** `denrei-runner login --oauth` (authorization code + PKCE S256 + loopback redirect `http://127.0.0.1:<port>/callback`) or `login --device`. Both use the first-party client `denrei-runner` (seeded by migration). For that client the consent and device screens require an agent from the workspace ("Act as"; any active member may pick any active agent); the code and the Connection get `user_id` = the agent and `granted_by` = the person. `start_device` serves `denrei-runner` as well as `denrei-cli` (D24). `/runner/ws` accepts only access tokens of client `denrei-runner` (else `403`).
- **One runner per agent.** An agent's runner is its one live Connection of client `denrei-runner` (not revoked, refresh window open). The consent and device decision for `denrei-runner` refuse an agent that already has one. The refusal names who can free the agent: with a runner row, "Builder already has a runner (laptop). Delete it in Settings → Runners first."; without one (signed in, never said hello), "Builder is already signed in on a runner by Alex that has not connected yet. Alex can revoke it in Settings → Connections." (Alex = the connection's `granted_by`). `issue_connection` checks again under `lock_workspace` at the token exchange and answers `invalid_grant` "the agent already has a runner" when another live `denrei-runner` connection for the agent exists, so two codes approved at once cannot both become connections (N6, accepted: no database constraint; this locked re-check is enough). `delete_runner` works on a live runner: the `409` guard (`src/actions/runners.rs:193-195`) goes; in one transaction it deletes the row and revokes the agent's `denrei-runner` connections, and after commit it pushes `4401` "runner deleted" through the registry's close channel (`RunnerRegistry::close`), so the old machine stops at once, not at the next tick. Revoking that connection on the granter's Connections page frees the agent too: `visible_to` (`src/actions/connections.rs:104-106`) shows a member the connections with `user_id` = them or `granted_by` = them. The agent has at most one `runners` row: hello finds the agent's row whatever its name and updates it, else inserts one. `RunnerKey` loses `name`, so a second socket with the same credentials replaces the first (`4409`). `MAX_RUNNERS_PER_AGENT` goes; `MAX_RUNNERS_PER_WORKSPACE` (200) stays.
- **Runner name.** `login --name` is optional; without it the runner generates `adjective_noun` from two fixed word lists (`runner/src/names.rs`) and keeps it as the key of its credential in `~/.config/denrei/runners.json` (`"<url> <name>"`, same lock, `0600` mode and refresh code as `denrei token`). `run` and `mcp` take `--name`; `run` without it uses the only runner signed in for that URL, else stops with "several runners are signed in for <url>; pass --name (a, b)". After the token exchange the runner calls `GET /api/me` (D19) and prints "Signed in as Builder. Runner name: brave_otter."
- **Loopback redirects match without the port**, for every client, when the scheme is `http` and the host is `127.0.0.1` or `[::1]` (RFC 8252 §7.3, D18). `localhost` still matches exactly. The token exchange still compares the exact redirect URI of the code (`src/actions/oauth.rs:262`).
- **The socket checks the Connection, not the access token, on each tick.** An access token lives 1 h and dies on refresh; the socket outlives both (a refresh keeps the Connection id, D22). On each ping tick the server reloads the Connection by id and closes `4401` if it is revoked or its refresh window expired, or if `granted_by` is no longer an active member; `4403` if the agent is no longer an active member.
- **A connected runner keeps its refresh window open.** The window is 30 days idle and only a refresh extends it, so a quiet, healthy socket would close `4401` after 30 days. The Link refreshes the credential every `TOKEN_REFRESH_EVERY` (50 min) while connected, through `access_token` (under the credentials lock), and uses nothing from the result.
- **Token rotation races.** A refresh by one process (the Link's timer, the MCP bridge) kills the access token another process just read (D22). The Link treats an upgrade answered `401` once as stale: it reads the credential again (refreshing if due) and retries at once; a second `401` stops the runner. The MCP bridge retries a `401` from `/mcp` once the same way. The credentials lock is taken with `tokio::task::spawn_blocking` (D23), so waiting for another process's refresh never blocks an async worker.
- **Runners never create agents; any member does.** `connect` loses the find-or-create (`src/actions/runners.rs:323-346`). Any active member adds an agent in Settings → Members (name, avatar hue). Names are not unique; every reference to an agent (mention, delegate, Act as) is by id. Only people (`kind = human`) create agents, and a workspace holds at most `MAX_AGENTS_PER_WORKSPACE` (50) (N10, accepted).
- **Hello is the first message and starts everything.** The server knows the agent from the token, but not the runner's name, until `runner/hello`. On a valid hello, one transaction under `lock_workspace` finds or inserts the agent's runner row, sets name, `labels`, `agent_info` and `online`, registers the connection (replacing an older one with `4409`) and records a `runners` change. Then the server replies `{}`. A hello that fails validation gets `-32602` with the reason; the server keeps waiting for a valid hello until `hello_timeout` (10 s), then closes `4422` "no hello in time". A hello that would insert the workspace's 201st runner row gets `-32602` "too many runners in this workspace" (N7, approved; today it closes `4429`, D25). A second hello on a connection that already said hello gets `-32602` "hello already received" and changes nothing. The runner stops on a hello error.
- **The server no longer speaks ACP.** `AcpTraffic`, `request_id`, `initialize_request`, `initialize_result`, `INITIALIZE_ID`, `PROTOCOL_VERSION` and the `Denrei-Runner` header parser are deleted. `RunnerConfig.initialize_timeout` becomes `hello_timeout`.
- **Agent states.** `AgentState` becomes `Idle, Working, Asking, Failed, Disconnected`; `RunnerRegistry.starting` and `fail_start` are deleted. A registered connection has no state until its first `runner/state` and reads Idle meanwhile; after that it is the last `runner/state`. The agent's state is its runner's. A runner row reads Failed with the runner's reason in `status_reason` of the view. Failed lasts until the runner process restarts (a new hello).
- **A runner accepts work** when it is registered and its last `runner/state` is idle, working or asking (`RunnerRegistry::accepts_work`). Delegation and mentions use this one test.
- **A runner accepts work for an issue** only when it accepts work and its connection's `project_ids` allow the issue's project (a connection with `project_ids` NULL allows all; see `connection-projects.md`, "Runner sessions"). `open_session`, `dispatch_waiting` and `require_mentioned_agents_online` read the Connection row inside their transaction, not the copy the registry kept from the upgrade, so an edit applies at the next dispatch. Outside the scope the agent counts as offline for that issue: delegation inserts the session `waiting`, `dispatch_waiting` skips it, and a mention answers `409` "Builder is offline.". A session already open when its project leaves the scope is not ended. No protocol message changes.
- **Delegating to an agent whose runner does not accept work records a waiting session.** The row is inserted `waiting` with `runner_id` null; nothing is sent. When a connection's first `runner/state` that is not `failed` arrives, the server takes `lock_workspace`, sets the agent's `waiting` rows (oldest first) to `working` with this `runner_id`, and after commit sends `session/open` for each, with the prompt built from the issue as it is then. Race: the registry state is set before that lock is taken, and delegation reads the registry under the same lock, so a row is either seen as waiting by the dispatch or sent directly. The runner does not run them all at once: turns share `MAX_RUNNING_TURNS` slots (below).
- **A send that does not reach the runner puts the session back to waiting.** When `session/open` cannot be sent (the agent has no registered link any more, or the send fails because the socket closed), one transaction under `lock_workspace` sets the row back to `waiting` with `runner_id` null, unless it ended meanwhile; if the agent's runner accepts work by then (a new connection whose dispatch already ran), the same transaction sends it again, as `open_session` does. The row ends "runner did not accept the session" only when the runner answers with a JSON-RPC error, or when `REQUEST_TIMEOUT` passes while the same connection is still registered.
- **A mention while the runner does not accept work is refused.** Inside `create_comment`'s transaction, after `lock_workspace` and before the insert, `require_mentioned_agents_online` reads the mentioned agents: Disconnected → `409` "Builder is offline."; Failed → `409` "Builder's runner failed. Restart it." Nothing is saved; the composer shows the message and keeps the text (D20). No mention is queued or replayed. Comments written by an agent are never parsed for mentions and never trigger sessions.
- **Mention parsing.** `mentioned_user_ids(body)` (new, `src/actions/mentions.rs`) returns the distinct ids of `[[user:<uuid>]]` outside fenced code blocks and inline code spans, in order of first appearance, at most `MAX_MENTIONED_AGENTS` (10); further ones are ignored. One query keeps those that are active agents of the workspace. A backslash-escaped `\[\[user:…\]\]` is not a mention.
- **A mention that finds a waiting session dispatches it.** When the agent's latest session on the issue is `waiting` and the runner accepts work (its dispatch has not taken the lock yet), the comment's transaction sets that row `working` and sends `session/open` with the issue prompt followed by the comment; the later dispatch no longer sees it.
- **The agent process outlives the socket.** A socket drop changes nothing on the agent or its sessions; turns keep running. The runner reconnects with the existing backoff and, after hello, sends `runner/state`, the latest `session/state` of every open session, and every open `session/ask` again.
- **One supervisor owns the agent process.** It starts the agent before the first connect, runs ACP `initialize` (protocol version 1, no fs, no terminal) and `session/options` (when advertised, `cwd` = the workspace directory), and keeps the result for `runner/hello`. Idle stop after `AGENT_IDLE_STOP` (1 h) with no turn running and no permission open. A crash restarts it with backoff `1 s, 2 s … 60 s`, each jittered; the 5th crash within 10 min makes it `failed` until the runner process restarts. A failed start: hello carries `agent_info: null, options: null`, then `runner/state failed` with a fixed reason ("agent did not start" or "agent crashed 5 times in 10 minutes"); the agent's own error text goes to the runner's local log only.
- **One ACP session per Denrei session, resumed by `session/load`.** The runner maps `session_id` ↔ the ACP `sessionId` in a meta file. A stopped or restarted agent has no live ACP sessions; the next prompt on a session loads it (`session/load` with the worktree as `cwd`); updates the agent replays during the load are not recorded or forwarded (D11). An agent without `loadSession` ends the session with "agent stopped" (idle stop or crash) or "runner restarted" (runner restart).
- **Interrupted sessions catch up through MCP.** The meta file records `turn_running` (set when a turn starts, cleared when it ends). A runner that starts with open sessions loads each interrupted one (`turn_running` true) and prompts it with "The runner restarted while you were working on DEN-12. Read the issue and its newest comments with the denrei MCP tools, then continue." Open sessions that were not mid-turn wait as `idle` for the next prompt. A fresh start, or one with no open sessions, sends nothing. No new method.
- **The runner validates every server field it uses as a path or a command argument.** `project_key` must match `^[A-Z][A-Z0-9]{1,4}$` (the DB check `projects_key_check`), so it is safe as a directory name. `repo_url` must be `https://…`, `ssh://…` or `git@host:path`, and is passed after `--` to `git -c protocol.allow=never -c protocol.https.allow=always -c protocol.ssh.allow=always clone`. It is never logged (it may carry credentials).
- **Project folders and worktrees.** `<workspace>/<PROJECT_KEY>/` is cloned from `repo_url` on first use (one clone at a time per project), or created empty when there is no URL. If that folder is a git repository, each session gets `git worktree add -b denrei/<issue-key-lowercase>-<first 8 hex of session_id> <workspace>/.denrei/worktrees/<session_id> <base>` where `<base>` is `origin/HEAD` after a best-effort `git fetch`, else `HEAD`; the branch and base commit are kept in the meta file. A changed `repo_url` does not touch an existing clone.
- **A project without a git repository is the one exception to "a worktree per session"** (user, `runner-protocol-sessions-2`: "plain folder shared"). Its folder is shared by all the project's sessions, which may edit the same files at once; it has no diff (`{files: [], patch: "", truncated: false}`), and closing a session removes nothing from it. Setting a repository URL is the way to get isolation.
- **Worktrees go with their session (N3, accepted).** On `session/end`, and when the runner itself ends a session, it cancels the running turn, waits for it to end for at most `CLOSE_CANCEL_WAIT` (10 s), closes the ACP session when supported, then runs `git worktree remove --force` on the session's worktree and then `git branch -D` on its branch (the branch name from the meta file, checked against `^denrei/[a-z0-9-]+-[0-9a-f]{8}$` before use). The issue closing is the usual cause (done, canceled, duplicate, deleted); a member's Close and un-delegation do the same. Work the agent pushed stays on the remote.
- **Garbage collection.** At start and once a day the runner ends every open session with no activity (no turn, no update) for `INACTIVE_LIMIT` (30 days): worktree and branch removed, `session/state ended "inactive for 30 days"`. Transcripts and metas of sessions closed more than `RETENTION` (30 days) ago are deleted.
- **Diff** never touches the worktree's own index: the runner copies it (`git rev-parse --git-path index`) to a temporary file, and with `GIT_INDEX_FILE` set to that copy runs `git add --intent-to-add .`, then `git diff --no-ext-diff --no-textconv --numstat <base>` and `git diff --no-ext-diff --no-textconv <base>`; the copy is deleted after. At most `MAX_DIFF_FILES` (1000) files; the patch is cut at a line boundary at `MAX_PATCH_BYTES` (1 MiB) with `truncated: true`. A plain folder answers `{files: [], patch: "", truncated: false}`.
- **Updates mirror ACP.** The runner forwards and stores five ACP `SessionUpdate` kinds as the agent sent them: `agent_message_chunk`, `agent_thought_chunk`, `tool_call`, `tool_call_update`, `plan`. It drops `rawInput`, `rawOutput` and `_meta` (debug payloads), and drops any update still over `MAX_UPDATE_BYTES` (256 KiB serialized), counted in `updates dropped`. Other kinds (`user_message_chunk`, `available_commands_update`, `current_mode_update`, `usage_update`, …) feed usage and state but are not forwarded.
- **Transcript store.** Every forwarded update is appended to `<workspace>/.denrei/sessions/<session_id>.jsonl` (one `SessionUpdate` per line), whether or not anyone subscribed. When an append would pass `MAX_TRANSCRIPT_BYTES` (10 MiB), the runner rewrites the file keeping the newest lines that fit `TRANSCRIPT_KEEP_BYTES` (5 MiB), then appends (warn `transcript trimmed` once per session); the newest updates, which subscribe returns, are never the ones lost. The meta file `<session_id>.json` holds `SessionMeta`.
- **Subscribe returns the tail, then streams in order.** `session/subscribe` answers with the newest updates that fit `MAX_SUBSCRIBE_BYTES` (2 MiB serialized) and `MAX_SUBSCRIBE_UPDATES` (5000), oldest first, then the session streams live updates until `session/unsubscribe` or the socket drops. The session actor reads the tail and marks the subscription in one step, and the reply goes through the `Outbox`, the same FIFO as the live updates, so the subscriber sees the reply before any update produced after the tail, every update exactly once. A socket drop ends every subscription on both sides. In this plan nothing on the server sends `session/subscribe`, and an inbound `session/progress` is validated and dropped; the subscriber (the browser fan-out) comes with the session UI plan, which must buffer a session's updates that arrive while its subscribe is in flight and apply them after the reply (the crate delivers replies and notifications on different paths).
- **Frame caps.** The diff (1 MiB raw, up to about 2 MiB escaped) and the subscribe tail (2 MiB) do not fit today's 256 KiB. `MAX_RUNNER_FRAME_BYTES` becomes 4 MiB, accepted by the server only while a `session/diff` or `session/subscribe` request is in flight on that connection; every other frame, both ways, is capped at `MAX_MESSAGE_BYTES` (512 KiB); over a cap → `1009`, which keeps its meaning.
- **Rate.** The server keeps 50 inbound messages per second (pings included) and adds `MAX_INBOUND_BYTES_PER_SECOND` (8 MiB); over either it closes `4429` "too many messages". The runner sends at most `OUTBOUND_PER_SECOND` (40): consecutive `agent_message_chunk` and `agent_thought_chunk` updates of a session merge for `COALESCE_WINDOW` (250 ms) into one update of the same kind with the texts joined; other updates wait. After `4429`, and after an HTTP `429` at the upgrade, the runner backs off and reconnects instead of stopping (N7, approved; D25).
- **Every back-off delay is jittered** (N7). Each reconnect delay of the Link (after a drop, a `429` or a `4429`) and each agent restart delay of the supervisor is its nominal value times a random factor in `BACKOFF_JITTER` (0.5..=1.0), from `denrei_client::random::jittered`, so runners do not reconnect in lockstep after a server restart.
- **Back-pressure.** Session actors never block on the link: state changes and open permissions go to the `StateBoard` (latest value per key, drained by the link when live); live updates go to a per-subscription buffer of `FEED_BUFFER` (1000) items that drops the oldest on overflow (warn once per subscription; the transcript on disk stays whole). ACP notifications reach a session actor through a bounded channel (`ACP_INBOX` 1024), which back-pressures the agent's stdout if the actor falls behind.
- **Prompts queue per session.** One turn at a time; up to `MAX_QUEUED_PROMPTS` (20) wait; one more gets `-32602` "too many queued prompts". `session/stop` cancels the running turn (ACP `session/cancel`, open permission resolved as cancelled) and answers every queued prompt with `stop_reason: "cancelled"`.
- **Turns share a few slots per runner.** A turn starts only when it holds one of `MAX_RUNNING_TURNS` (4) slots (a `tokio::sync::Semaphore` in `Sessions`); a dispatch of many waiting sessions, or many mentions at once, queue there. The session reports `working` once its prompt is accepted; `active_ms` counts from the slot.
- **Turn results.** A turn that ends answers `session/send` with `{stop_reason}`, one of ACP's five (D10), passed through. A turn the agent fails, or that an agent crash ends, answers with JSON-RPC error `-32603` and the message "turn failed" or "agent crashed" (N5), and the session reports `session/state {state: idle, reason: "turn failed"}` or `"agent crashed"`. Every member sees a reason, and the agent's error text may carry secrets (a key in a failed request), so reasons on the wire are the fixed words listed under "Session state machine"; the agent's text goes to the runner's local log (`turn failed`, warn, `error` capped at `MAX_REASON_CHARS`). The server reads only `session/state`; it logs the stop reason or error code and stores nothing from it.
- **Usage.** The runner sums the per-turn token usage the agent returns (D8), measures `active_ms` as time with a turn running (waiting for a permission answer does not count, as the spec says), takes `cost_usd` from the agent's latest session total when it reports one, and `model` from the agent's report or else the current value of the session's model config option (task 0.2 decides whether `model` may be missing). The running totals live in `SessionMeta.usage`, written with every change, so a runner restart continues from them instead of zero. Every `session/state` carries the cumulative usage. The server stores it on the row; the last one wins. A `session/state` whose usage fails validation still applies its state and reason; only the usage is dropped (warn `runner usage dropped`).
- **The agent reaches Denrei MCP as itself.** On ACP `session/new` and `session/load` the runner passes one stdio MCP server: `{name: "denrei", command: <path of the runner binary>, args: ["mcp", "--url", <url>, "--name", <runner name>]}`. `denrei-runner mcp` reads JSON-RPC lines on stdin, POSTs each to `<url>/mcp` with a fresh access token from the runner's credentials file (refreshing under its lock, retrying a `401` once), and writes each JSON reply as one line on stdout (`/mcp` never answers SSE, D17). The token never enters the agent's config, and MCP writes are the agent's.
- **Session dispatch never runs on the request path.** The issue and comment actions insert or update `agent_sessions` rows inside their transaction and register `db::after_commit` work (D14) that spawns (`laravel::task::spawn`) the RPCs to the runner. A process that stops between commit and spawn leaves a row that a member closes by hand (Close works when the runner is offline or does not know the session).
- **Inbound session ids are checked by agent, not by runner row.** A `session_id` from a runner is accepted when it is a row of this connection's agent in this workspace, whatever its `runner_id`; so sessions survive a deleted runner row and a new login for the same agent. Each accepted `session/state` sets the row's `runner_id` to this runner's row in the same update. A `session/state` for an id that is no row of this agent gets `session/end` once per connection (the runner cleans its worktree); a `session/ask` for one gets `-32602`; a `session/progress` for one is dropped. The other way, a runner that answers a server request (`session/send`, `session/end`, `session/diff`) with `-32602` "unknown session" ends the row "unknown to the runner".
- **Permission questions are comments by the agent.** The server creates a comment authored by the agent: `Permission needed: <title>` and one bullet per choice `name`. Every ASCII punctuation character of the title and the names is backslash-escaped (CommonMark), so a `[[user:…]]` mention, a link, an image or HTML in them renders as plain text, and the comment is never parsed for mentions (agent-authored). The row's `asking_comment_id` points at it. The open request (its JSON-RPC responder and the choices) lives in memory, keyed by session. A re-sent request for a session whose `asking_comment_id` is set reuses that comment. At most `MAX_QUESTION_COMMENTS_PER_HOUR` (30) question comments per agent; one more is answered `-32602` "too many questions" with no comment, and the runner resolves the ACP request as cancelled. A member answers through the API with an `optionId`; the first answer takes the responder from `OpenQuestions` (`409` after) and sends `{choice: <optionId>}` to the runner first; only when that send succeeds does the transaction post the member's reply comment `Chose <name>.` and clear `asking_comment_id` (a failed send → `409` "The runner is offline.", nothing saved). When `session/state` leaves `asking` without an answer (turn cancelled), the server clears `asking_comment_id` and drops the open request.
- **Any active member acts on any session of the workspace**: cancel, close, answer, diff.
- **Sessions belong to issues only.** Page sessions come with pages; `agent_sessions` gets its page anchor then.
- **Single server process** (existing ceiling, `agent-runner.md:146`): registry and open permission requests live in memory.

### What survives what

| Event | Agent process | Runner sessions | Transcripts, metas | Worktrees and branches | Subscriptions | Open permission requests | Server memory (registry, open questions) | `agent_sessions` rows |
|---|---|---|---|---|---|---|---|---|
| Socket drop | kept | kept, turns go on | kept | kept | end on both sides (the subscriber subscribes again after hello) | runner keeps them and re-sends after hello; server drops its responders | connection unregistered | kept; runner re-sends latest state after hello; new delegations wait |
| Agent crash | restarted with backoff, or failed | kept; the running turn gets `-32603`, session `idle` "agent crashed"; next prompt loads | kept | kept | kept (nothing to stream) | resolved by the runner; server sees the state leave `asking` | unchanged | updated by `session/state` |
| Agent idle stop (1 h) | stopped | kept; next prompt starts the agent and loads | kept | kept | kept | none (idle means none open) | unchanged | unchanged |
| Runner restart | new process | read back from metas; interrupted ones load and get the catch-up prompt; others `idle`; `ended "runner restarted"` without `loadSession` | kept | kept (removed for sessions it ends) | gone (the subscriber subscribes again after hello) | gone (the ACP requests died with the agent) | as socket drop | updated after hello; waiting rows sent |
| Server restart | kept | kept | kept | kept | gone | runner re-sends after hello | empty; startup sweep marks runner rows disconnected | kept |
| Session close | kept | removed from memory; meta gets `closed_at` | kept 30 days | removed | ended | resolved as cancelled | question dropped | `ended` |
| 30 days inactive | kept | ended "inactive for 30 days" | kept 30 more days | removed | ended | none | unchanged | `ended` |

### Runner state machine (`runner/state`)

```text
 supervisor:  Starting ──initialize ok──► Ready ──1 h idle──► Stopped ──prompt──► Starting
                 │  ▲                       │
                 │  └──backoff 1..60 s── Crashed ◄──exit──┘
                 └──5th crash in 10 min, or start failed 5 times──► Failed (until the runner process restarts)

 reported:    failed   if supervisor is Failed
              asking   else if any session is asking
              working  else if any session is working
              idle     otherwise (Starting, Ready, Stopped, Crashed all count as idle or by their sessions)
```

The runner sends `runner/state` after hello and whenever the reported value or its reason changes.

### Session state machine

```text
 server only:  waiting ──runner accepts work──► (session/open sent) working

 runner (values of session/state):
 session/open ──► working (first prompt) ──turn ends──► idle ──session/send──► working
                    │   ▲
      agent asks ── ▼   │ ── member answers, or turn cancelled
                  asking
 any state ──session/end, clone/worktree failure, load impossible, 30 days inactive──► ended (terminal)
```

Reasons the runner sends (each at most `MAX_REASON_CHARS`): `closed`, `agent stopped`, `runner restarted`, `agent failed`, `agent crashed`, `turn failed`, `clone failed`, `git not found`, `worktree failed`, `workspace not writable`, `inactive for 30 days`. Reasons the server writes on the row: `runner did not accept the session`, `unknown to the runner`, `closed while the runner was offline`, `issue done`, `issue canceled`, `issue is a duplicate`, `issue deleted`, `agent removed from the issue`, `closed by a member`. A row that is `ended` never changes state again; a later `session/state` only updates its usage, and the server answers it by sending `session/end` once per connection.

### How the pieces connect

- **Runner start.** `main` parses `run`, loads the credential for `"<url> <name>"` (or exits with "run `denrei-runner login`"), builds `Workspace`, `Transcripts` (reads open metas), `Supervisor` (starts the agent) and `Sessions` (resumes interrupted sessions), then hands all to `Link`.
- **Link.** Connects with `Authorization: Bearer <access token>` (refreshed first when it expires within 60 s; a `401` re-reads and retries once), and refreshes every `TOKEN_REFRESH_EVERY` while connected. After the upgrade it wraps the socket in `WsLines` and runs the crate connection with `UntypedRole`. It sends `runner/hello` with the supervisor's `agent_info`/`options`; a `-32602` reply stops the runner. Then it drains the `StateBoard` and the `Outbox`, and routes Denrei requests to `Sessions` with a `oneshot` for the reply.
- **Sessions → Supervisor.** A session actor takes a turn slot (`MAX_RUNNING_TURNS`), then asks the supervisor for a ready ACP handle (`Supervisor::acp()` starts or restarts the agent if needed and waits); it then calls ACP `session/new`/`load`/`prompt`/`cancel`/`close`/`set_config_option` on it.
- **ACP bridge → Sessions.** The bridge's `Client` handlers route `session/update` notifications and `session/request_permission` requests by ACP `sessionId` to the owning actor's inbox; an unknown `sessionId` is answered with cancelled (requests) or dropped.
- **Session actor → Transcripts and Link.** Each forwarded update is appended to the transcript, then offered to the subscription buffer if subscribed. Usage changes are written to the meta file. Each state change writes the `StateBoard`. A permission question writes the `StateBoard` (so it is re-sent after reconnect) and waits for the answer `oneshot`.
- **Server socket task.** Owns the connection state, the heartbeat, the hello deadline and the close channel. Crate handlers forward each typed message into the task's `mpsc` inbox; the task validates and calls `actions::runners` (hello, state), `actions::agent_sessions` (session state, permission, waiting dispatch); `session/progress` is validated and dropped (no subscriber in this plan). The task also owns the byte budget and the in-flight count of `session/diff` and `session/subscribe` requests that allows a 4 MiB frame.
- **Server → runner calls.** `RunnerRegistry` keeps, per registered connection, a clone of the crate's connection handle (`RunnerLink`, the exact type from task 0.1). `actions::agent_sessions` looks up the agent's runner by `RunnerKey {workspace_id, user_id: agent_id}` and calls it with a timeout (`REQUEST_TIMEOUT` 30 s, `DIFF_TIMEOUT` 60 s; `session/send` has none).
- **Rows → browsers.** Every row change records a change with model `agent_sessions`; `hub::load` gains an arm that returns `SessionView` (with `question` from memory). The session UI plan registers the model in the browser.

## Protocol types (code, `client/src/protocol.rs`)

Attribute names follow D2; task 0.1 confirms the notification and response attributes and the paths of the ACP types (D12), imported here as `acp`.

```rust
pub const MAX_RUNNER_FRAME_BYTES: usize = 4 * 1024 * 1024;
pub const MAX_MESSAGE_BYTES: usize = 512 * 1024;
pub const MAX_NAME_CHARS: usize = 64;
pub const MAX_LABELS: usize = 16;
pub const MAX_LABEL_KEY_CHARS: usize = 32;
pub const MAX_INFO_CHARS: usize = 100;
pub const MAX_CHOICES: usize = 50;
pub const MAX_REASON_CHARS: usize = 200;
pub const MAX_TOKENS: u64 = 1_000_000_000_000;
pub const MAX_ACTIVE_MS: u64 = 100_000_000_000;
pub const MAX_COST_USD: f64 = 1_000_000.0;
pub const MAX_UPDATE_BYTES: usize = 256 * 1024;
pub const MAX_SUBSCRIBE_BYTES: usize = 2 * 1024 * 1024;
pub const MAX_SUBSCRIBE_UPDATES: usize = 5000;
pub const MAX_QUESTION_TITLE_CHARS: usize = 500;
pub const MAX_QUESTION_CHOICES: usize = 10;
pub const MAX_PROMPT_BYTES: usize = 256 * 1024;
pub const MAX_REPO_URL_CHARS: usize = 2048;
pub const MAX_DIFF_FILES: usize = 1000;
pub const MAX_PATH_CHARS: usize = 1024;
pub const MAX_LINE_COUNT: u64 = 1_000_000_000;
pub const MAX_PATCH_BYTES: usize = 1024 * 1024;

// runner → Denrei

#[derive(Serialize, Deserialize, JsonRpcRequest)]
#[request(method = "runner/hello", response = Empty)]
pub struct Hello {
    pub name: String,
    pub labels: Vec<String>,
    pub agent_info: Option<AgentInfo>,
    pub options: Option<AgentOptions>,
}

#[derive(Serialize, Deserialize)]
pub struct AgentInfo {
    pub name: String,
    pub title: Option<String>,
    pub version: Option<String>,
}

#[derive(Clone, Default, Serialize, Deserialize)]
pub struct AgentOptions {
    pub models: Vec<Choice>,
    pub efforts: Vec<Choice>,
    pub modes: Vec<Choice>,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Choice {
    pub id: String,
    pub name: String,
}

#[derive(Serialize, Deserialize, JsonRpcNotification)]
#[notification(method = "runner/state")]
pub struct RunnerStateChanged {
    pub state: RunnerState,
    pub reason: Option<String>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RunnerState {
    Idle,
    Working,
    Asking,
    Failed,
}

#[derive(Serialize, Deserialize, JsonRpcNotification)]
#[notification(method = "session/state")]
pub struct SessionStateChanged {
    pub session_id: Uuid,
    pub state: SessionState,
    pub reason: Option<String>,
    pub usage: Option<SessionUsage>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SessionState {
    Working,
    Asking,
    Idle,
    Ended,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct SessionUsage {
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cache_read_tokens: u64,
    pub active_ms: u64,
    pub cost_usd: Option<f64>,
    pub model: String,
}

#[derive(Serialize, Deserialize, JsonRpcNotification)]
#[notification(method = "session/progress")]
pub struct SessionProgress {
    pub session_id: Uuid,
    pub update: acp::SessionUpdate,
}

#[derive(Serialize, Deserialize, JsonRpcRequest)]
#[request(method = "session/ask", response = PermissionAnswer)]
pub struct PermissionQuestion {
    pub session_id: Uuid,
    pub title: String,
    pub choices: Vec<acp::PermissionOption>,
}

#[derive(Serialize, Deserialize)]
pub struct PermissionAnswer {
    pub choice: String,
}

// Denrei → runner

#[derive(Serialize, Deserialize, JsonRpcRequest)]
#[request(method = "session/open", response = Empty)]
pub struct OpenSession {
    pub session_id: Uuid,
    pub issue_key: String,
    pub project_key: String,
    pub repo_url: Option<String>,
    pub prompt: String,
    pub model: Option<String>,
    pub effort: Option<String>,
    pub mode: Option<String>,
}

#[derive(Serialize, Deserialize, JsonRpcRequest)]
#[request(method = "session/send", response = PromptDone)]
pub struct SendPrompt {
    pub session_id: Uuid,
    pub text: String,
}

#[derive(Serialize, Deserialize)]
pub struct PromptDone {
    pub stop_reason: acp::StopReason,
}

#[derive(Serialize, Deserialize, JsonRpcNotification)]
#[notification(method = "session/stop")]
pub struct StopSession {
    pub session_id: Uuid,
}

#[derive(Serialize, Deserialize, JsonRpcRequest)]
#[request(method = "session/end", response = Empty)]
pub struct EndSession {
    pub session_id: Uuid,
}

#[derive(Serialize, Deserialize, JsonRpcRequest)]
#[request(method = "session/subscribe", response = Subscribed)]
pub struct Subscribe {
    pub session_id: Uuid,
}

#[derive(Serialize, Deserialize)]
pub struct Subscribed {
    pub updates: Vec<acp::SessionUpdate>,
}

#[derive(Serialize, Deserialize, JsonRpcNotification)]
#[notification(method = "session/unsubscribe")]
pub struct Unsubscribe {
    pub session_id: Uuid,
}

#[derive(Serialize, Deserialize, JsonRpcRequest)]
#[request(method = "session/diff", response = Diff)]
pub struct DiffRequest {
    pub session_id: Uuid,
}

#[derive(Serialize, Deserialize)]
pub struct Diff {
    pub files: Vec<DiffFile>,
    pub patch: String,
    pub truncated: bool,
}

#[derive(Serialize, Deserialize)]
pub struct DiffFile {
    pub path: String,
    pub added: u64,
    pub removed: u64,
}

#[derive(Serialize, Deserialize)]
pub struct Empty {}

pub const METHOD_NOT_FOUND: i64 = -32601;
pub const INVALID_PARAMS: i64 = -32602;
pub const TURN_FAILED: i64 = -32603;

pub const CLOSE_TOO_BIG: u16 = 1009;
pub const CLOSE_CREDENTIAL_REVOKED: u16 = 4401;
pub const CLOSE_AGENT_REMOVED: u16 = 4403;
pub const CLOSE_REPLACED: u16 = 4409;
pub const CLOSE_NO_HELLO: u16 = 4422;
pub const CLOSE_TOO_MANY: u16 = 4429;
```

`acp::StopReason` serializes to ACP's five snake_case values (D10, D12). Unchanged from today and kept: `1003` (binary frame), `1011` (server error, heartbeat), the runner's `1000` "runner stopped". The runner stops on `4401, 4403, 4409, 4422, 1003, 1009` and reconnects with backoff on anything else, `4429` included (N7, approved; today `4429` stops too, `runner/src/runner.rs:37`).

### Hostile-input limits (one copy, `client/src/protocol.rs`, used by both ends)

Each type above gets a `validate(&self) -> Result<(), &'static str>` (or a sanitizing constructor on the side that builds it). The server validates every inbound message and answers a bad request with `-32602` and the reason, and drops a bad notification (except a `session/state` whose only fault is its usage: the state applies, the usage is dropped). The runner validates every Denrei request the same way.

| Field | Rule |
|---|---|
| `Hello.name` | 1..=64 chars, `^[A-Za-z0-9][A-Za-z0-9_.-]*$` (today's `is_name`, `src/runner.rs:315-321`) |
| `Hello.labels` | ≤ 16; `key=value`; key `^[a-z][a-z0-9_.-]{0,31}$`; value 1..=64 chars of `[A-Za-z0-9_.@/:+-]`; unique keys (today's rules, `src/runner.rs:269-336`) |
| `AgentInfo` | `name` 1..=100 chars, `title`/`version` ≤ 100; no control character in any (else the whole `agent_info` is null, as today) |
| `AgentOptions` | ≤ 50 choices per list; `Choice.id` and `.name` 1..=100 chars, no control character (else that choice is dropped, as `src/actions/runners.rs:251-267`) |
| reasons | ≤ 200 chars after cutting; control characters replaced by spaces; the runner sends only the fixed reasons of "Session state machine" and the runner-state reasons of "Decided" |
| `SessionUsage` | tokens ≤ 10^12; `active_ms` ≤ 10^11; `cost_usd` finite, 0..=10^6, stored as integer micro-dollars; `model` 1..=100 chars, no control character; a bad usage is dropped and the rest of its `session/state` applied |
| `session_id` (inbound) | a session row of this connection's agent (`agent_sessions.agent_id`) in this workspace, whatever its `runner_id`; else `-32602` (`session/ask`), `session/end` once per connection (`session/state`) or dropped (`session/progress`) |
| `SessionProgress.update` | one of the five forwarded kinds; ≤ 256 KiB serialized; in this plan dropped after validation (no subscriber yet). The server never interprets its text; the session UI plan relays it and renders it as text |
| `Subscribed.updates` | ≤ 5000 items (`MAX_SUBSCRIBE_UPDATES`), ≤ 2 MiB serialized, each item as above; the runner builds the tail within both |
| `PermissionQuestion` | `title` 1..=500 chars; 1..=10 choices with unique `optionId`s; `optionId` and `name` 1..=100 chars, no control character; `kind` one of ACP's four |
| `PermissionAnswer.choice` | one of the question's `optionId`s |
| `Diff` | ≤ 1000 files; `path` 1..=1024 chars, no control character; counts ≤ 10^9; `patch` ≤ 1 MiB |
| `OpenSession.issue_key` | `^[A-Z][A-Z0-9]{1,4}-[1-9][0-9]{0,9}$` |
| `OpenSession.project_key` | `^[A-Z][A-Z0-9]{1,4}$` (used as a directory name) |
| `OpenSession.repo_url` | ≤ 2048 chars; `https://`, `ssh://` or `git@<host>:<path>`; no whitespace, no control character, does not start with `-` |
| `prompt`, `text` | 1..=256 KiB |
| any frame | ≤ `MAX_MESSAGE_BYTES` (512 KiB), except a reply to an in-flight `session/diff` or `session/subscribe`, ≤ `MAX_RUNNER_FRAME_BYTES` (4 MiB); else `1009` |
| `model`, `effort`, `mode` | one of the agent's option ids of that category, else `-32602` |

## Schema (approved 2026-12-08; N1 and N2 accepted the same day)

### `agent_sessions` (new)

```text
agent_sessions
  id uuid pk                                     -- v7; the session_id sent to the runner
  workspace_id uuid not null references workspaces (id) on delete cascade
  issue_id uuid not null references issues (id) on delete cascade
  agent_id uuid not null references users (id) on delete cascade
  runner_id uuid null references runners (id) on delete set null
  state text not null check (state in ('waiting', 'working', 'asking', 'idle', 'ended'))
  state_reason text null check (char_length(state_reason) <= 200)
  asking_comment_id uuid null references comments (id) on delete set null
  input_tokens bigint not null default 0 check (input_tokens >= 0)
  output_tokens bigint not null default 0 check (output_tokens >= 0)
  cache_read_tokens bigint not null default 0 check (cache_read_tokens >= 0)
  active_ms bigint not null default 0 check (active_ms >= 0)
  cost_micro_usd bigint null check (cost_micro_usd >= 0)
  model text null check (char_length(model) between 1 and 100)
  started_at timestamptz not null
  ended_at timestamptz null
  check ((state = 'ended') = (ended_at is not null))
  index (issue_id, agent_id, started_at desc)
  index (runner_id) where ended_at is null
  index (agent_id) where state = 'waiting'
```

`'waiting'` and the third index are N1 (accepted 2026-12-08): a fifth, server-only value, never sent on the wire.

Why each column exists:

- `issue_id`, `agent_id`: "the sessions of this issue" and "the latest session of this agent on this issue" (mention routing) — the first index serves both. `workspace_id`: every query is scoped by it.
- `runner_id`: which runner row last ran it, for display; null while `waiting`. `set null` keeps history when a manager deletes the runner. Inbound messages are checked by `agent_id`, not by this column, so the agent's next runner continues the session and sets the column again.
- `state`, `state_reason`: the protocol's state and reason, plus `waiting`.
- `asking_comment_id`: the open question's comment, so a re-sent question after a reconnect or a server restart reuses it instead of posting a duplicate.
- Usage columns: the spec's usage record (`agents-and-delegation.md:33`); money as integer micro-dollars (code-style); `cost_micro_usd` null = "–". `started_at`/`ended_at`: the spec's `startedAt`/`endedAt`.
- The partial index on open sessions of a runner serves the `set null` when a runner row is deleted; the one on waiting sessions serves the dispatch when the runner comes back.
- Not stored: transcript and diff (runner only), the first prompt (built from the issue when sent), trigger kind, who delegated (the issue's activity has it), cost `source` (see Struck), a page anchor (pages come later).

```rust
#[model]
pub struct AgentSession {
    #[key]
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub issue_id: Uuid,
    pub agent_id: Uuid,
    pub runner_id: Option<Uuid>,
    pub state: String,
    pub state_reason: Option<String>,
    pub asking_comment_id: Option<Uuid>,
    #[default]
    pub input_tokens: i64,
    #[default]
    pub output_tokens: i64,
    #[default]
    pub cache_read_tokens: i64,
    #[default]
    pub active_ms: i64,
    pub cost_micro_usd: Option<i64>,
    pub model: Option<String>,
    pub started_at: Timestamp,
    pub ended_at: Option<Timestamp>,
}
```

### `projects.repo_url` (new column, approved)

```text
projects
  + repo_url text null check (repo_url is null or (char_length(repo_url) <= 2048
        and repo_url ~ '^(https://|ssh://|git@)[^[:space:][:cntrl:]]+$'))
```

Set in the project settings by any member who may edit the project, as the project's name (D26; N9, the user kept this rule). Sent to the runner in `session/open`, never shown to non-members, never logged. The trust boundary is under "Security".

### `users.avatar_hue` (new column, approved)

```text
users
  + avatar_hue text null check (avatar_hue is null or avatar_hue in
        ('red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink'))
```

Set for agents only (the Add agent dialog); people keep the shared hue (`MembersSection.tsx:250`). The same nine hues as `projects_hue_check`.

### `connections.granted_by` and `oauth_codes.granted_by` (re-added, approved)

```text
connections
  + granted_by uuid null references users (id) on delete cascade
oauth_codes
  + granted_by uuid null references users (id) on delete cascade
```

Null for a person's own connection. For an agent-bound runner connection, `user_id` is the agent and `granted_by` the person who chose "Act as". Needed to stop the runner when that person leaves (tick check), and to show and revoke the runner's connection on that person's Connections page.

### `runners` unique key (N2, accepted 2026-12-08)

```text
runners
  - unique (workspace_id, user_id, name)
  + unique (workspace_id, user_id)
```

One runner per agent, held by the database as well as by hello's find-or-update under `lock_workspace`. Today an agent may have up to 20 rows (`MAX_RUNNERS_PER_AGENT`, migration 000023), so the migration first keeps each agent's newest row (by `status_changed_at`, then `id`) and deletes the others, then swaps the key. A deleted row costs nothing: the runner's next hello finds or inserts the agent's row.

### Seed: OAuth client `denrei-runner`

```text
INSERT INTO oauth_clients (id, name, redirect_uris, created_at)
VALUES ('denrei-runner', 'Denrei runner', '["http://127.0.0.1/callback"]', now()) ON CONFLICT DO NOTHING
```

A data migration, not a schema change. The sweep of unused clients skips it as it skips `denrei-cli` (`src/actions/oauth.rs:128-146`).

## Server types (code)

```rust
// src/runner.rs
const PING_EVERY: Duration = Duration::from_secs(15);
const HEARTBEAT_TIMEOUT: Duration = Duration::from_secs(30);
const HELLO_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_SOCKETS_PER_CONNECTION: usize = 20;

// src/http/handlers/runner.rs (beside today's MAX_MESSAGES_PER_SECOND, :23)
const MAX_INBOUND_BYTES_PER_SECOND: usize = 8 * 1024 * 1024;

pub struct RunnerConfig {
    pub ping_every: Duration,
    pub heartbeat_timeout: Duration,
    pub hello_timeout: Duration,
}

#[derive(Clone, PartialEq, Eq, Hash)]
pub struct RunnerKey {
    pub workspace_id: Uuid,
    pub user_id: Uuid,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AgentState {
    Idle,
    Working,
    Asking,
    Failed,
    Disconnected,
}

struct RunnerHandle {
    generation: u64,
    runner_id: Uuid,
    close: mpsc::Sender<Close>,
    link: RunnerLink,
    state: Option<RunnerState>,
    reason: Option<String>,
    options: Option<AgentOptions>,
}

pub enum StateChange {
    Stale,
    Updated,
    Ready,
}

impl RunnerRegistry {
    pub fn register(&self, key: RunnerKey, runner_id: Uuid, close: mpsc::Sender<Close>, link: RunnerLink, options: Option<AgentOptions>) -> u64;
    pub fn unregister(&self, key: &RunnerKey, generation: u64) -> bool;
    pub fn state(&self, key: &RunnerKey) -> AgentState;
    pub fn reason(&self, key: &RunnerKey) -> Option<String>;
    pub fn set_state(&self, key: &RunnerKey, generation: u64, state: RunnerState, reason: Option<String>) -> StateChange;
    pub fn accepts_work(&self, key: &RunnerKey) -> bool;
    pub fn options(&self, key: &RunnerKey) -> Option<AgentOptions>;
    pub fn link(&self, key: &RunnerKey) -> Option<(Uuid, RunnerLink)>;
    pub fn close(&self, key: &RunnerKey, close: Close);
}
```

`StateChange::Ready` = the connection's first `runner/state` that is not `failed`; it triggers the waiting dispatch. `close` sends a close to the agent's registered connection, if any (used by `delete_runner` after commit). `RunnerLink` is the crate's cloneable connection handle (named in task 0.1). `AgentChoice` (b3359f6) becomes `denrei_client::protocol::Choice`; `AgentOptions` and `AgentInfo` move to the protocol module and are re-used by `RunnerView`.

```rust
// src/actions/runners.rs
#[derive(Serialize)]
pub struct RunnerView {
    runner_id: Uuid,
    name: String,
    agent_user_id: Uuid,
    agent_name: String,
    labels: BTreeMap<String, String>,
    agent_info: Option<AgentInfo>,
    agent_options: Option<AgentOptions>,
    state: AgentState,
    status_reason: Option<String>,
    status_changed_at: Timestamp,
}
```

`status_reason` is the row's reason when Disconnected and the registry's reason when Failed.

```rust
// src/actions/agent_sessions.rs
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
const DIFF_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_LISTED_SESSIONS: i64 = 100;
const MAX_QUESTION_COMMENTS_PER_HOUR: i64 = 30;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AgentSessionState {
    Waiting,
    Working,
    Asking,
    Idle,
    Ended,
}

#[derive(Serialize)]
pub struct SessionView {
    session_id: Uuid,
    issue_id: Uuid,
    agent_id: Uuid,
    runner_id: Option<Uuid>,
    state: AgentSessionState,
    state_reason: Option<String>,
    question: Option<QuestionView>,
    usage: UsageView,
    started_at: Timestamp,
    ended_at: Option<Timestamp>,
}

#[derive(Serialize)]
pub struct QuestionView {
    comment_id: Uuid,
    choices: Vec<acp::PermissionOption>,
}

#[derive(Serialize)]
pub struct UsageView {
    input_tokens: i64,
    output_tokens: i64,
    cache_read_tokens: i64,
    active_ms: i64,
    cost_micro_usd: Option<i64>,
    model: Option<String>,
}

pub struct OpenQuestions(Mutex<HashMap<Uuid, OpenQuestion>>);

struct OpenQuestion {
    generation: u64,
    choices: Vec<acp::PermissionOption>,
    answer: oneshot::Sender<PermissionAnswer>,
}

pub async fn open_session(workspace_id: Uuid, issue: &Issue, agent_id: Uuid, comment: Option<&Comment>) -> laravel::Result<Change>;
pub async fn dispatch_waiting(key: &RunnerKey, runner_id: Uuid) -> laravel::Result<Vec<Change>>;
pub async fn require_mentioned_agents_online(workspace_id: Uuid, body: &str) -> laravel::Result<Vec<Uuid>>;
pub async fn prompt_session(session: &AgentSession, text: String) -> laravel::Result<()>;
pub async fn cancel_session(workspace_id: Uuid, session_id: Uuid) -> laravel::Result<()>;
pub async fn close_session(workspace_id: Uuid, session_id: Uuid, reason: &str) -> laravel::Result<i64>;
pub async fn close_issue_sessions(workspace_id: Uuid, issue_id: Uuid, agent_id: Option<Uuid>, reason: &'static str) -> laravel::Result<Vec<Change>>;
pub async fn session_state_changed(key: &RunnerKey, runner_id: Uuid, message: SessionStateChanged) -> laravel::Result<()>;
pub async fn question_asked(key: &RunnerKey, generation: u64, runner_id: Uuid, question: PermissionQuestion, answer: oneshot::Sender<PermissionAnswer>) -> laravel::Result<()>;
pub async fn answer_question(workspace_id: Uuid, member_id: Uuid, session_id: Uuid, choice: &str) -> laravel::Result<i64>;
pub async fn session_diff(workspace_id: Uuid, session_id: Uuid) -> laravel::Result<Diff>;
pub async fn issue_sessions(workspace_id: Uuid, issue_id: Uuid) -> laravel::Result<Vec<SessionView>>;
pub async fn session_view(workspace_id: Uuid, session_id: Uuid) -> laravel::Result<Option<SessionView>>;
```

`open_session` inserts `working` and registers the `session/open` dispatch when the runner accepts work, else inserts `waiting`; a send that does not reach the runner reverts the row to `waiting` (Decided). Its prompt is `DEN-12: <title>\n\n<description>\n\n<APP_URL>/<slug>/issue/DEN-12`, then the comment body and link when a mention opened it, then `memories_prompt(workspace_id, project_id)` when it is not empty (D21). `require_mentioned_agents_online` runs inside the comment's transaction after `lock_workspace`, refuses with `409` as Decided, and returns the mentioned active agents to act on. `answer_question` sends the answer before it commits (Decided).

```rust
// src/actions/mentions.rs (beside mentioned_in)
const MAX_MENTIONED_AGENTS: usize = 10;

pub fn mentioned_user_ids(body: &str) -> Vec<Uuid>;

// src/actions/agents.rs
const MAX_AGENTS_PER_WORKSPACE: i64 = 50; // N10

pub async fn create_agent(workspace_id: Uuid, creator: &User, name: &str, avatar_hue: &str) -> laravel::Result<(User, i64)>;
```

`create_agent` refuses a creator whose `kind` is not human with `403` and the 51st agent with `422` "This workspace has 50 agents." (N10), under `lock_workspace`; it returns the agent and the `sync_id`. `OpenQuestions` is a singleton (`#[singleton]`, like `RunnerRegistry`, `src/runner.rs:106-109`).

## Runner types (code)

```rust
// runner/src/options.rs
#[derive(Parser)]
#[command(name = "denrei-runner", about = "Run a Denrei agent's sessions on this machine")]
pub enum Command {
    /// Sign this runner in as an agent; the agent is chosen in the browser
    Login {
        #[arg(long, required_unless_present = "device", conflicts_with = "device")]
        oauth: bool,
        #[arg(long)]
        device: bool,
        #[arg(long, value_parser = parse_url)]
        url: Url,
        #[arg(long)]
        name: Option<String>,
    },
    /// Connect to Denrei and run sessions until stopped
    Run {
        #[arg(long, value_parser = parse_url)]
        url: Url,
        #[arg(long)]
        name: Option<String>,
        #[arg(long = "label", value_parser = parse_label)]
        labels: Vec<(String, String)>,
        #[arg(long)]
        workspace: PathBuf,
        #[arg(last = true, required = true)]
        agent_command: Vec<String>,
    },
    /// Serve Denrei MCP over stdio as this runner's agent (started by the agent, not by people)
    #[command(hide = true)]
    Mcp {
        #[arg(long, value_parser = parse_url)]
        url: Url,
        #[arg(long)]
        name: String,
    },
}

// runner/src/names.rs
const ADJECTIVES: [&str; 64] = [/* "brave", "calm", … */];
const NOUNS: [&str; 64] = [/* "otter", "falcon", … */];

pub fn generate_name() -> String;

// runner/src/link.rs
const RECONNECT_FIRST_DELAY: Duration = Duration::from_secs(1);
const RECONNECT_MAX_DELAY: Duration = Duration::from_secs(30);
const BACKOFF_RESET: Duration = Duration::from_secs(60);
const PING_TIMEOUT: Duration = Duration::from_secs(30);
const CLOSE_WAIT: Duration = Duration::from_secs(1);
const OUTBOX: usize = 256;
const OUTBOUND_PER_SECOND: u32 = 40;
const TOKEN_REFRESH_EVERY: Duration = Duration::from_secs(50 * 60);
const STOP_STATUSES: [u16; 2] = [400, 403]; // 401: re-read and retry once, then stop; 429: back off (N7)
const STOP_CLOSE_CODES: [u16; 6] = [4401, 4403, 4409, 4422, 1003, 1009]; // 4429 backs off (N7)

pub struct StateBoard {
    runner: Mutex<Option<RunnerStateChanged>>,
    sessions: Mutex<BTreeMap<Uuid, SessionStateChanged>>,
    questions: Mutex<BTreeMap<Uuid, OpenAsk>>,
    changed: Notify,
}

pub struct OpenAsk {
    pub question: PermissionQuestion,
    pub answer: mpsc::Sender<PermissionAnswer>,
}

pub struct Link { /* owns the socket loop; built from the parts below */ }
pub struct WsLines; // adapter: tungstenite stream → Lines (Sink<String> + Stream<io::Result<String>>)

// runner/src/supervisor.rs
pub struct Supervisor { /* status: watch::Sender<AgentStatus>, profile: AgentProfile */ }

impl Supervisor {
    pub async fn acp(&self) -> Result<AcpHandle, String>;
    pub fn profile(&self) -> &AgentProfile;
}

const AGENT_START_TIMEOUT: Duration = Duration::from_secs(120);
const AGENT_IDLE_STOP: Duration = Duration::from_secs(60 * 60);
const RESTART_FIRST_DELAY: Duration = Duration::from_secs(1);
const RESTART_MAX_DELAY: Duration = Duration::from_secs(60);
const MAX_CRASHES: usize = 5;
const CRASH_WINDOW: Duration = Duration::from_secs(10 * 60);

pub enum AgentStatus {
    Stopped,
    Starting,
    Ready(AcpHandle),
    Crashed { restart_at: Instant },
    Failed { reason: String },
}

pub struct AgentProfile {
    pub info: Option<AgentInfo>,
    pub options: Option<AgentOptions>,
    pub can_load: bool,
    pub can_close: bool,
    pub config_ids: ConfigIds,
}

pub struct ConfigIds {
    pub model: Option<String>,
    pub effort: Option<String>,
    pub mode: Option<String>,
}

// runner/src/acp.rs
pub fn agent_options(reply: &Value) -> (AgentOptions, ConfigIds);
pub fn forwarded(update: acp::SessionUpdate) -> Option<acp::SessionUpdate>;

// runner/src/sessions.rs
pub struct Sessions { /* session_id → actor inbox; ACP session id → session_id */ }

const MAX_QUEUED_PROMPTS: usize = 20;
const MAX_RUNNING_TURNS: usize = 4;
const CLOSE_CANCEL_WAIT: Duration = Duration::from_secs(10);
const ACP_INBOX: usize = 1024;
const FEED_BUFFER: usize = 1000;
const COALESCE_WINDOW: Duration = Duration::from_millis(250);

enum SessionCommand {
    Prompt { text: String, reply: oneshot::Sender<Result<PromptDone, RpcError>> },
    Cancel,
    Close { reply: oneshot::Sender<()> },
    Subscribe { reply: oneshot::Sender<Subscribed> },
    Unsubscribe,
    Diff { reply: oneshot::Sender<Diff> },
    Agent(AcpEvent),
}

enum Turn {
    None,
    Running { started_at: Instant, cancel: oneshot::Sender<()> },
    Asking { started_at: Instant, question_id: Uuid },
}

// runner/src/workspace.rs
const GIT_CLONE_TIMEOUT: Duration = Duration::from_secs(10 * 60);
const GIT_TIMEOUT: Duration = Duration::from_secs(60);

pub struct Workspace { /* root: PathBuf, one clone lock per project key */ }

impl Workspace {
    pub async fn remove_worktree(&self, meta: &SessionMeta) -> Result<(), String>;
}

pub enum ProjectDir {
    Git { root: PathBuf },
    Plain { root: PathBuf },
}

// runner/src/transcript.rs
const MAX_TRANSCRIPT_BYTES: u64 = 10 * 1024 * 1024;
const TRANSCRIPT_KEEP_BYTES: u64 = 5 * 1024 * 1024;
const RETENTION: Duration = Duration::from_secs(30 * 24 * 60 * 60);
const INACTIVE_LIMIT: Duration = Duration::from_secs(30 * 24 * 60 * 60);
const CLEANUP_EVERY: Duration = Duration::from_secs(24 * 60 * 60);

pub struct Transcripts { /* root: <workspace>/.denrei/sessions */ }

#[derive(Serialize, Deserialize)]
pub struct SessionMeta {
    pub session_id: Uuid,
    pub issue_key: String,
    pub project_key: String,
    pub acp_session_id: Option<String>,
    pub worktree: Option<PathBuf>,
    pub branch: Option<String>,
    pub base_commit: Option<String>,
    pub turn_running: bool,
    pub usage: Option<SessionUsage>,
    pub opened_at: String,
    pub last_active_at: String,
    pub closed_at: Option<String>,
}
```

`RpcError` is the crate's error type for a JSON-RPC error reply (named in task 0.1). `AcpHandle` is the crate's `Client` connection handle to the agent; `AcpEvent` is the routed ACP `session/update` or `session/request_permission`. `forwarded` keeps the five forwarded kinds, strips `rawInput`, `rawOutput` and `_meta`, and returns `None` for the rest or for one over `MAX_UPDATE_BYTES`.

```rust
// client/src/login.rs
pub const CLI_CLIENT_ID: &str = "denrei-cli";
pub const RUNNER_CLIENT_ID: &str = "denrei-runner";
const LOGIN_WAIT: Duration = Duration::from_secs(10 * 60);
const REFRESH_MARGIN_SECONDS: i64 = 60;

pub struct Credential { access_token: String, refresh_token: String, expires_at: i64 }
pub type Credentials = BTreeMap<String, Credential>;

pub async fn login_device(url: &str, client_id: &str, resource: &str) -> Result<Credential, ClientError>;
pub async fn login_browser(url: &str, client_id: &str, resource: &str) -> Result<Credential, ClientError>;
pub async fn access_token(path: &Path, key: &str, url: &str, client_id: &str) -> Result<String, ClientError>;
pub fn store(path: &Path, key: &str, credential: Credential) -> Result<(), ClientError>;
pub fn keys(path: &Path) -> Result<Vec<String>, ClientError>;
pub fn config_file(name: &str) -> Result<PathBuf, ClientError>;

// client/src/random.rs
pub const BACKOFF_JITTER: RangeInclusive<f64> = 0.5..=1.0;

pub fn jittered(delay: Duration) -> Duration;
pub fn below(n: usize) -> usize;
```

`src/cli.rs` keeps `ClientCommand`, `run` and `dispatch`, and calls `login_device(url, CLI_CLIENT_ID, "<url>/mcp")`, `store(config_file("credentials.json"), url, …)` and `access_token`. The runner calls the same functions with `RUNNER_CLIENT_ID`, resource `<url>`, file `runners.json`, key `"<url> <name>"`; `keys` finds the only runner of a URL when `run` has no `--name`. `random` draws from `getrandom`: `jittered` multiplies a delay by a factor in `BACKOFF_JITTER` (the Link's reconnects, the supervisor's restarts), `below` picks the words of `generate_name`.

## Flows

1. **A member adds an agent.** Settings → Members → Add agent → name "Builder", hue indigo. `POST /api/workspaces/{slug}/agents` (any active member who is a person, write; at most 50 agents per workspace, N10) creates a `users` row (kind agent, `avatar_hue`, email `agent-<uuid>@agents.invalid` as today) and its membership in one transaction under `lock_workspace`. A second "Builder" is allowed; it has its own id and avatar. Live sync adds the row to Members → Agents.
2. **A developer signs a runner in (browser).** `denrei-runner login --oauth --url https://denrei.dev`. No `--name`, so the runner generates `brave_otter`. It binds `127.0.0.1:0`, prints and opens `…/oauth/authorize?response_type=code&client_id=denrei-runner&redirect_uri=http://127.0.0.1:<port>/callback&code_challenge=<S256>&code_challenge_method=S256&state=<random>&scope=write&resource=<url>`. The consent screen shows "Act as" with the workspace's active agents (required for this client). Allow → the server checks Builder has no runner → code for `user_id = agent`, `granted_by = person` → redirect to the loopback port (matched without the port) → the runner checks `state`, exchanges the code with the verifier, stores the credential under `"https://denrei.dev brave_otter"` in `runners.json` (0600, locked), calls `GET /api/me`, prints "Signed in as Builder. Runner name: brave_otter."
3. **The same on a headless machine.** `denrei-runner login --device …` prints the verification URL and code; the device page shows "Act as" for client `denrei-runner`; the runner polls and stores the credential.
4. **A second runner for Builder.** On another machine, `login` with Act as Builder → the consent screen answers "Builder already has a runner (brave_otter). Delete it in Settings → Runners first." and issues no code; the runner times out with "sign-in was refused". A manager deletes brave_otter in Settings → Runners, online or not: the row goes and Builder's `denrei-runner` connections are revoked in the same transaction; after commit the registry closes the old socket `4401` "runner deleted" at once and the old machine stops. The second login now succeeds. If the first runner signed in but never connected (no row), the refusal names its granter, who revokes it in Settings → Connections. If two consents for Builder are approved at once, the second token exchange is refused `invalid_grant` by `issue_connection`'s check under the lock.
5. **A runner starts.** `denrei-runner run --url … --workspace ~/work -- npx -y @agentclientprotocol/claude-agent-acp` (the only runner signed in for that URL). The supervisor starts the agent, `initialize`, `session/options` (cwd `~/work`). The link connects with a fresh access token; the server checks no `Origin`, an access token of client `denrei-runner`, write scope, user of kind agent and active, socket cap; upgrades. The runner sends `runner/hello {name: "brave_otter", labels: ["os=linux","arch=x86_64"], agent_info, options}`. The server validates, runs the hello transaction (the agent's row found or inserted, online, registry, `runners` change), replies `{}`. The runner sends `runner/state idle` → `StateChange::Ready` → `dispatch_waiting` sends Builder's waiting sessions. Then the runner re-sends open session states and questions. Settings → Runners shows brave_otter Idle with its options.
6. **Delegation opens a session.** A member sets Delegate = Builder on DEN-12, or creates DEN-12 with Delegate = Builder. In `update_issue`'s (or `create_issue`'s) transaction: `open_session` reads `accepts_work`; true → inserts the row `working` with the runner's id, records a change, and `db::after_commit` spawns `session/open {session_id, issue_key: "DEN-12", project_key: "DEN", repo_url, prompt}`, where `prompt` is the issue text, then `memories_prompt(workspace_id, project_id)` (D21): current memories that are pinned or decisions, pinned first, newest first, at most `PROMPT_MEMORIES`, as `Project memories:\n- (decision) <text>` lines; empty when there are none. The runner validates, creates the actor and meta, replies `{}`; the server does nothing more on `{}`. A JSON-RPC error, or no reply within 30 s while the same connection is still registered, sets the row `ended` "runner did not accept the session". No link, or a send that fails because the socket closed, puts the row back to `waiting` (sent again at once if a new connection already accepts work). False (offline or Failed) → the row is inserted `waiting` and nothing is sent until flow 5's dispatch.
7. **The runner works the session.** The actor ensures `~/work/DEN/` (clone or folder), creates the worktree and branch, asks the supervisor for the ACP handle, calls ACP `session/new {cwd: worktree, mcpServers: [denrei stdio bridge]}`, applies `model`/`effort`/`mode` with `session/set_config_option` when sent, and prompts. Forwarded ACP updates go to the transcript. `session/state working` → `runner/state working`. The turn ends: usage summed, `session/state idle` with usage → row `idle`, usage stored, `agent_sessions` change. A failure before the prompt (clone, worktree, git missing) → `session/state ended` with the reason.
8. **A mention continues it.** A member comments "[[user:<Builder id>]] please add tests" on DEN-12. In `create_comment`'s transaction, after `lock_workspace` and only when the author is not an agent: `mentioned_user_ids` finds Builder (not inside code, deduped, at most 10), `require_mentioned_agents_online` finds Builder accepts work, the comment is inserted. Builder's latest session on DEN-12: `idle`, `working` or `asking` → `after_commit` `session/send {session_id, text: <comment body>\n\n<comment link>}`; `waiting` → it is set `working` and sent as `session/open` with the issue prompt followed by the comment; `ended` or none → `open_session` with the comment. The runner queues or runs it. If Builder's runner is offline → `409` "Builder is offline.", no comment saved, the composer shows the message and keeps the text.
9. **The agent asks.** ACP `session/request_permission` → the actor sets `asking`, writes the question to the `StateBoard` → `session/state asking` and `session/ask {session_id, title: <toolCall title>, choices: <ACP options>}`. The server validates, creates the agent's comment (or reuses `asking_comment_id`), stores the responder in `OpenQuestions`, sets `asking_comment_id`, records changes; `SessionView.question` carries the choices. A member answers `POST …/sessions/{id}/answer {choice: "allow_once_1"}` → the first answer takes the responder and sends `{choice}`; on success the transaction posts "Chose Allow once." as the member and clears `asking_comment_id`; a failed send answers `409` and saves nothing. A title such as `[[user:<id>]] see [x](https://evil)` is escaped and mentions or links no one. The 31st question comment of an agent within an hour gets `-32602` and no comment. The runner answers ACP with that `optionId`, the turn continues, `session/state working`.
10. **A host subscribes (runner half).** `session/subscribe` → the actor reads the transcript tail (≤ 2 MiB, ≤ 5000 updates) and marks the subscription in one step → the reply goes into the `Outbox` → later updates follow it in the same FIFO. `session/unsubscribe` or a socket drop ends it. In this plan the server never subscribes; the browser fan-out (`watch` frames, one subscription per session, the server-side buffer until the reply) is the session UI plan's.
11. **A member reads the diff.** `GET …/sessions/{id}/diff` → `session/diff` (60 s) → `{files, patch, truncated}`; runner offline → `409` "The runner is offline."
12. **A member stops or closes.** Stop → `POST …/sessions/{id}/cancel` → `session/stop`. Close → `POST …/sessions/{id}/close` → `session/end`; the runner cancels, waits for the turn to end (at most 10 s), closes the ACP session when supported, removes the worktree, then deletes the branch, writes `closed_at`, removes the actor, sends `session/state ended "closed"`, replies `{}`; the server sets `ended` "closed by a member". A `waiting` row closes with no runner call. Runner offline or `-32602` (unknown session) → the server sets `ended` "closed while the runner was offline" or "unknown to the runner"; a runner that comes back and reports that session gets `session/end`.
13. **The issue ends.** A status change into category `completed`, `canceled` or `duplicate`, a soft delete, or a delegate change away from an agent: in the same transaction the matching open rows (all of the issue's for a status or delete; that agent's for un-delegation) become `ended` with the server reason; `after_commit` sends `session/stop` and `session/end` for each that has a runner; the runner removes their worktrees and branches. Reopening the issue does not reopen sessions.
14. **Socket drop.** As "What survives what". Server: disconnect transaction (row disconnected, registry unregistered); `OpenQuestions` entries of that generation are dropped (their comments stay with `asking_comment_id`). Mentions are refused and delegations wait until the runner is back. Runner: reconnect with backoff; hello; re-send board.
15. **Agent crash and failed turns.** The supervisor sees the exit, logs `agent crashed`, resolves the bridge's open requests, tells every actor; each running turn answers its `session/send` with `-32603` "agent crashed" and reports `idle` "agent crashed"; restart after the backoff. 5 crashes in 10 min → `Failed`, `runner/state failed` "agent crashed 5 times in 10 minutes"; the agent shows Failed until the runner process restarts. A turn the agent fails with an ACP error → `-32603` "turn failed", `session/state idle "turn failed"`; the agent's message goes to the runner's local log only.
16. **Idle stop and resume.** 1 h with no turn and no question → the supervisor stops the agent (`agent stopped idle`). A later prompt → `Supervisor::acp()` starts it → the actor calls `session/load` (updates ignored until it returns) → prompts. No `loadSession` → `session/state ended "agent stopped"`.
17. **Runner restart.** Metas with no `closed_at` become actors. With `loadSession`: each with `turn_running` loads and gets the catch-up prompt (reports `working`); the others report `idle` "runner restarted". Without it: all report `ended "runner restarted"`, worktrees and branches removed, `closed_at` written. Then hello; `runner/state idle` dispatches waiting rows.
18. **Server restart.** Startup sweep marks runner rows disconnected (as today). Runners reconnect; each hello re-registers; session states and questions are restored as above; waiting rows are sent on the first healthy `runner/state`. A `session/state` for a row the server holds as `ended` → usage only, then one `session/end`.
19. **Garbage collection.** Once a day: an open session with `last_active_at` older than 30 days → worktree and branch removed, `session/state ended "inactive for 30 days"`, `closed_at` written. Closed sessions older than 30 days → transcript and meta deleted.
20. **Credential revoked, person removed, agent removed.** Each ping tick reloads the Connection: revoked, refresh window over, or `granted_by` no longer an active member → `4401`; the agent no longer an active member → `4403` (the removal already deleted its runner row, as today). The runner stops and prints "run `denrei-runner login`" for `4401`. Its sessions stay open on disk; their rows stay as they were. A new login for the same agent continues them: inbound ids are checked by agent, and the next `session/state` sets the new `runner_id`.
22. **A quiet runner stays signed in.** Every 50 min while connected the Link refreshes the credential, which keeps the Connection's 30-day window open; the MCP bridge, holding the access token from before, gets `401` once, reads the credential again and retries. A `session/state` for a session the server does not know as this agent's (a meta left from an earlier agent) gets `session/end`, and the runner removes its worktree.
21. **A runner tries to connect with a person's token, a `denrei-cli` token or an API key.** `403` "sign the runner in with `denrei-runner login`"; the runner stops.

## API

What the session UI plan will use; this plan's live test drives sessions through it.

| Method and path | Who | Result |
|---|---|---|
| `GET /runner/ws` | OAuth access token of client `denrei-runner` acting as an active agent, write scope | WebSocket, JSON-RPC per frame |
| `POST /api/workspaces/{slug}/agents` | active member of kind human, write (N10) | `201 {user_id, name, avatar_hue, sync_id}`; `422` on a bad name or hue, or at 50 agents (N10); `403` for an agent |
| `DELETE /api/workspaces/{slug}/agents/{agent_id}` | owner or admin | unchanged (`src/http/handlers/agents.rs`) |
| `DELETE /api/workspaces/{slug}/runners/{runner_id}` | owner or admin | as today, but a live runner too (no `409`); revokes the agent's `denrei-runner` connections and closes its socket `4401` |
| `POST /api/workspaces/{slug}/projects/{project_id}/issues/{issue_id}/comments` | as today | `409` "Builder is offline." or "Builder's runner failed. Restart it." when a mentioned agent's runner does not accept work |
| `GET /api/workspaces/{slug}/issues/{issue_id}/sessions` | active member | `SessionView[]`, newest first; at most 100 |
| `POST /api/workspaces/{slug}/sessions/{session_id}/cancel` | active member, write | `202`; `409` if not working or asking, or the runner is offline |
| `POST /api/workspaces/{slug}/sessions/{session_id}/close` | active member, write | `200 {sync_id}`; ended already → `200` with no change |
| `POST /api/workspaces/{slug}/sessions/{session_id}/answer` | active member, write | `200 {sync_id}`; `422` for an unknown choice; `409` if there is no open question (answered, or the runner is offline) |
| `GET /api/workspaces/{slug}/sessions/{session_id}/diff` | active member | `Diff`; `409` runner offline or session waiting; `504` runner timeout |
| `PATCH /api/workspaces/{slug}/projects/{project_id}` | as today | accepts `repo_url` (string or null, rules of the schema check); `422` when it breaks them |
| `GET /api/workspaces/{slug}/connections`, `DELETE …/connections/{connection_id}` | active member | as today, plus the connections the member granted (`granted_by`) |
| consent `POST` and device decision `POST` | signed-in member | accept `agent_id`; required and checked (active agent of the chosen workspace, no live runner) when the client is `denrei-runner`; refused for other clients |

Every query filters by the membership's `workspace_id`; a session or agent of another workspace is `404`. The issue's session list is one query plus one registry read.

## UI

Only what this plan needs; the session UI is a separate plan. Library first (`docs/ui/components/porting.md`, the `port-component` skill), screenshots at 375 and 1280, light and dark.

| Piece | Where | Port from |
|---|---|---|
| `PresenceLabel`: drop `starting`, add `failed` (`CircleAlert`, `--error`, word "Failed") | `packages/kit/src/components/app/presence.tsx` | existing; prototype `SessionStateIcon` (`../tasktracker/ui/src/features/agents/parts.tsx:369-393`) for the icon |
| Members → Agents: rows (avatar with hue, name, labels, `PresenceLabel`, ⋯ Remove for managers) and an "Add agent" button for every person opening `AddAgentDialog` (name, `HuePicker`) | `ui/src/features/settings/members/` | existing `AgentsSection.tsx` (moved), `label-dialogs.tsx:72` (hue field) |
| Settings nav: "Agents" item removed; route `settings/agents` redirects to `settings/members` | `ui/src/layouts/SettingsLayout.tsx:16`, `ui/src/routes/$workspace/settings/` | — |
| Consent and device screens: "Act as" select of active agents for client `denrei-runner`; the refusal message for an agent with a runner | `ui/src/features/auth/ConsentScreen.tsx`, `ui/src/routes/device.tsx` | existing |
| Project settings: "Repository URL" text field with the schema's rule as the hint | `ui/src/features/projects/ProjectFields.tsx` | existing fields |
| Runner dialog: Failed state with its reason | `ui/src/features/settings/runners/RunnerDialog.tsx` (runner-view 2.2) | runner-view plan |
| Comment composer: the offline refusal | `ui/src/features/issues/CommentBox.tsx` | no change (D20); a story with the `409` |

States with a story: Add agent dialog (empty, filled, error, agent limit reached), two agents with one name, Act as with agents, Act as refused (with a runner, signed in but never connected), Repository URL (empty, set, invalid), PresenceLabel each state, Runner dialog Failed, comment refused offline.

## Security

- **Credentials:** OAuth only; the access token goes in `Authorization` over `wss` (http only to loopback, `runner/src/options.rs` URL rule kept); the refresh token stays in `runners.json` (0600, locked). The token is never logged and never put in the agent's config: the MCP bridge reads it per request.
- **Bound to one agent:** `/runner/ws` accepts only access tokens of client `denrei-runner`, whose user is an active agent; only that client can get an agent-bound token, and only through the consent or device screen of a signed-in member; at most one live such connection per agent, checked at consent and again under `lock_workspace` at the token exchange.
- **Loopback redirect:** the port is ignored only for `http://127.0.0.1` and `http://[::1]` with the registered path; `state` and PKCE S256 protect the code.
- **Who may act as an agent:** any active member of the workspace (`agent-access-direction`, confirmed 2026-12-08). The tick stops the runner when that person (`granted_by`) leaves.
- **Hostile input both ways:** the limits table; typed structs rebuilt from validated fields; nothing from a message reaches a log except ids, sizes, counts and enum values. ACP updates are relayed, never interpreted or rendered as HTML by the server.
- **Paths and commands on the developer machine:** `project_key` regex before it becomes a path; worktree paths built from the session UUID only; branches deleted only when they match `^denrei/[a-z0-9-]+-[0-9a-f]{8}$` and come from the runner's own meta file (the server never names a branch); `repo_url` allowlisted, after `--`, with git's protocol allowlist (no `ext::`, no `file://`); git runs with `Command` args, never a shell.
- **Markdown injection and comment spam:** every ASCII punctuation character of question titles and choice names is backslash-escaped, so no mention, link, image or HTML survives; agent-authored comments are never parsed for mentions; at most 30 question comments per agent per hour. React renders comments through the existing markdown renderer.
- **The repository URL runs code on members' machines.** A runner checks out the project's repository and the agent runs in it, so the repository's `.claude/` hooks, `.mcp.json`, git hooks and build scripts run on the developer's machine with their account. Any member who may edit the project sets `repo_url` (N9), and every runner in the workspace trusts it: running a runner means trusting every member of the workspace with code execution on that machine.
- **Reasons are shown to every member:** the runner sends only fixed reasons; the agent's error text, which may hold a secret, stays in the runner's local log.
- **Agents are capped:** only people create agents, at most 50 per workspace (N10, accepted).
- **Tenancy:** the workspace comes from the token's Connection; every session query filters by `workspace_id`; a runner can address only rows of its own agent (`agent_id`).
- **Rate and size:** 50 inbound messages and 8 MiB per second, 512 KiB frames (4 MiB only for an awaited diff or subscribe reply), `MAX_SOCKETS_PER_CONNECTION` 20, 200 runners per workspace (unchanged), one per agent; on the runner, `MAX_RUNNING_TURNS` 4.
- **The agent can do what the developer account can** (by design, as `agent-runner.md`). Its MCP writes are the agent's, attributable.

## Logging

Runner (`tracing`, JSON with `LOG_FORMAT=json`, as `runner/src/main.rs:19-30`). Kept unchanged where the event still happens: `connecting`, `connected`, `connect failed`, `reconnecting`, `host refused the connection`, `connection lost`, `host closed the connection`, `runner stopped`, `invalid configuration`, `cannot listen for signals`, `runner exited`, `agent started`, `agent exited`, `agent killed by signal`, `agent status unavailable`. `session aborted` goes (the runner no longer aborts on agent output). New: `agent initialized` (info: `agent`, `version`), `agent stopped idle` (info), `agent crashed` (warn: `exit_code` or `signal`, `crashes`), `agent failed` (error: `crashes`), `signed in` (info: `agent`, `runner`), `hello refused` (error: `reason`), `session opened` (info: `session_id`, `issue_key`), `session resumed` (info: `session_id`), `session ended` (info: `session_id`, `reason`), `turn ended` (debug: `session_id`, `stop_reason`, `duration_ms`), `turn failed` (warn: `session_id`, `error` = the agent's message cut at 200 chars; local only, never sent), `permission asked` (info: `session_id`), `project cloned` (info: `project_key`, `duration_ms`), `clone failed` (warn: `project_key`), `worktree removed` (info: `session_id`), `transcript trimmed` (warn: `session_id`), `updates dropped` (warn: `session_id`, `count`), `transcripts cleaned` (info: `count`). Never: prompts, transcript text, question titles, repo URLs, tokens.

Server: `agent session opened` (info: `session_id`, `issue_id`, `agent_id`, `state`), `waiting sessions sent` (info: `agent_id`, `count`), `agent session ended` (info: `session_id`, `reason`), `runner call failed` (warn: `method`, `session_id`, error chain), `runner hello refused` (warn: `reason`), `runner usage dropped` (warn: `session_id`, `reason`), `agent session waiting again` (info: `session_id`), `permission question refused` (warn: `agent_id`, too many questions). `workspace_id` comes from context.

## Acceptance criteria

```
AC-1  As a member, I want to add agents by hand, so that I decide which agents exist.
      GIVEN Settings → Members WHEN any member chooses Add agent, name "Builder", hue indigo THEN
      Builder appears under Agents for everyone without reload, with an indigo avatar. GIVEN an
      agent "Builder" WHEN I add another "Builder" THEN both exist with their own ids, and a mention
      or a delegation of one never reaches the other. GIVEN an agent's token WHEN it calls Add agent
      THEN 403; GIVEN 50 agents WHEN a member adds one more THEN 422 "This workspace has 50 agents."
      and nothing is created (N10).
      Verify by: tests/agents.rs; Members stories; live check 7.1.
AC-2  As a developer, I want to sign a runner in through my browser, so that I never copy a key.
      GIVEN `denrei-runner login --oauth --url …` without --name WHEN I pick "Act as: Builder" and
      Allow THEN the runner prints "Signed in as Builder. Runner name: <adjective_noun>." and
      runners.json holds the credential under "<url> <that name>" with mode 0600. With --name laptop
      the name is laptop. The redirect to http://127.0.0.1:<random port>/callback is accepted. A wrong
      `state` is refused and nothing is stored.
      Verify by: tests/oauth.rs (loopback port match, agent_id required for denrei-runner);
      client/tests/login.rs and runner/tests/names.rs; live check 7.1.
AC-3  As a developer on a headless machine, I want the device flow.
      GIVEN `denrei-runner login --device` WHEN I enter the code and pick Builder THEN the same as AC-2.
      Verify by: tests/oauth.rs (device decision with agent_id); live check 7.1.
AC-4  As a member, I want one runner per agent, so that work never goes to the wrong machine.
      GIVEN Builder has a runner WHEN anyone signs a second runner in as Builder THEN the consent and
      device screens refuse with "Builder already has a runner (<name>). Delete it in Settings →
      Runners first." and no code is issued. WHEN a manager deletes the runner while it is online
      THEN the delete succeeds (no 409), its connection is revoked, the old runner closes 4401 at once,
      and the second login succeeds. GIVEN Builder's runner signed in by Alex but never connected
      THEN the refusal reads "Builder is already signed in on a runner by Alex that has not connected
      yet. Alex can revoke it in Settings → Connections.", Alex sees that connection there, and
      revoking it frees Builder. GIVEN two codes for Builder approved before either is exchanged THEN
      the second exchange answers invalid_grant and creates no connection. GIVEN two `run` processes
      with the same credential THEN the second socket replaces the first (4409).
      Verify by: tests/oauth.rs (race forced by holding the workspace lock); tests/runner_api.rs;
      tests/connections.rs; tests/runner_socket.rs; live check 7.1.
AC-5  Error: GIVEN a personal API key, a person's OAuth token, a denrei-cli token, or a read token
      WHEN a runner connects THEN 403 and no row; the runner stops and prints "sign the runner in with
      `denrei-runner login`". GIVEN a consent for client denrei-cli with an agent_id THEN 422; GIVEN a
      consent for denrei-runner without one THEN 422.
      Verify by: tests/runner_socket.rs; tests/oauth.rs.
AC-6  As a member, I want a runner to appear only after it says who it is.
      GIVEN a valid token WHEN the runner sends hello {name, labels, agent_info, options} THEN the reply
      is {}, the agent's one runner row is online with that name, labels and agent_info, the registry
      holds the options, and a runners delta reaches open browsers. GIVEN the agent's row exists under
      another name THEN that row is renamed, not a second one added. No agent is ever created by a
      connect. GIVEN a registered connection WHEN it sends a second hello THEN -32602 "hello already
      received" and the row and registry are unchanged. GIVEN 200 runner rows in the workspace WHEN a
      new agent's runner says hello THEN -32602 "too many runners in this workspace", no row, and the
      runner stops (N7).
      Verify by: tests/runner_socket.rs; runner/tests/link.rs.
AC-7  Error: GIVEN a hello with a bad name, 17 labels, a repeated label key, or an options list with
      a control character THEN the bad hello gets -32602 with the reason (or the bad choice is
      dropped), and a socket that sends no valid hello within 10 s closes 4422 "no hello in time".
      A request before hello gets -32601. Unknown methods get -32601 at any time.
      Verify by: tests/runner_socket.rs; client/tests/protocol.rs (validation table).
AC-8  As a developer, I want my runner to keep working through a network blip.
      GIVEN a session working WHEN the socket drops for 5 s THEN the agent keeps running, the turn
      finishes, and after the reconnect the server receives hello, runner/state, the session's latest
      session/state (with the final usage) and any open session/ask again.
      Verify by: runner/tests/link.rs against a fake host; live check 7.1.
AC-9  As a member, I want delegating to start work.
      GIVEN Builder's runner Idle WHEN I delegate DEN-12 to Builder, or create DEN-12 with Builder as
      delegate, THEN a session row appears on DEN-12 Working, the runner gets session/open with
      issue_key "DEN-12", project_key "DEN", the repo URL and a prompt that starts "DEN-12: <title>",
      then the issue link, then "Project memories:" and the project's pinned memories and decisions (nothing
      after the link when there are none), and the issue request returns before the runner answers.
      GIVEN the runner answers session/open with an error, or not within 30 s while still connected,
      THEN Ended "runner did not accept the session". GIVEN the socket closes before session/open is
      sent THEN the session reads Waiting again and is sent when the runner is back.
      Verify by: tests/agent_sessions.rs with a fake runner socket.
AC-10 As a member, I want to delegate even while the agent's runner is offline.
      GIVEN Builder's runner Disconnected (or Failed) WHEN I delegate DEN-12 THEN the session reads
      Waiting and nothing is sent. WHEN the runner connects and reports idle THEN the session becomes
      Working and the runner gets session/open, with the prompt built from DEN-12 as it is then. GIVEN
      the runner reports failed first THEN the session keeps waiting. GIVEN I close the waiting session,
      or DEN-12 moves to Done, THEN it ends with no runner call. GIVEN the runner reported idle but
      its dispatch has not taken the lock WHEN I mention Builder on DEN-12 THEN that waiting session
      gets one session/open carrying the issue prompt and my comment, and the dispatch does not send it
      again.
      Verify by: tests/agent_sessions.rs (the delegation-versus-connect and mention-versus-dispatch
      races, forced by holding the workspace lock).
AC-11 As a developer, I want each session in its own worktree.
      GIVEN a project DEN with a repo URL and no folder WHEN two sessions start at once THEN the repo
      is cloned once into <workspace>/DEN, and each session has <workspace>/.denrei/worktrees/<id> on
      its own branch denrei/den-12-<8 hex>. GIVEN no repo URL THEN <workspace>/DEN is created empty
      and both sessions share it.
      Verify by: runner/tests/workspace.rs (the test runs `git init` in <workspace>/DEN itself; the URL
      allowlist is AC-12); the clone itself in live check 7.1.
AC-12 Error: hostile session fields. GIVEN project_key "../X", issue_key "DEN-0", a repo URL
      "ext::sh -c id", "file:///etc", "-uhack", or a 300 KiB prompt THEN the runner answers -32602 and
      touches no file. GIVEN git is missing THEN session/state ended "git not found".
      Verify by: runner/tests/sessions.rs; client/tests/protocol.rs.
AC-13 As a member, I want a mention to continue the agent's work.
      GIVEN Builder's session on DEN-12 is Idle WHEN I comment "[[user:<Builder>]] add tests" THEN
      that session gets session/send with my comment and its link. GIVEN its latest session ended
      THEN a new session opens whose prompt is the issue prompt followed by my comment. GIVEN a comment
      by an agent that mentions Builder THEN nothing is sent. GIVEN Builder mentioned twice, or only
      inside `code` or a fenced block, or as \[\[user:…\]\] THEN one prompt, or none. GIVEN 12
      agents mentioned THEN only the first 10 count.
      Verify by: tests/agent_sessions.rs; tests/mentions.rs (the parser table).
AC-14 Error: GIVEN Builder's runner Disconnected WHEN I post a comment mentioning Builder THEN 409
      "Builder is offline.", the comment is not saved and the composer keeps my text; Failed → "Builder's
      runner failed. Restart it." WHEN the runner comes back THEN it receives nothing for that comment.
      Verify by: tests/agent_sessions.rs; CommentBox story; live check 7.1.
AC-15 As a member, I want the agent's question on the issue, so that anyone can answer it.
      GIVEN a turn that asks "Run just test" with ACP options Allow once / Allow always / Reject THEN a
      comment by Builder reads "Permission needed: Run `just test`" with the three names, the session
      reads Asking, and its question lists the three options as ACP sent them. WHEN a member answers
      with the Allow once optionId THEN the runner gets {choice: <that optionId>}, a comment by the
      member reads "Chose Allow once.", the question goes, and the session reads Working. GIVEN a
      title "[[user:<Alex>]] open [x](https://e.test)" THEN the comment shows that text literally,
      Alex is not mentioned, and there is no link.
      Verify by: tests/agent_sessions.rs; live check 7.1 (answer through the API).
AC-16 Error: GIVEN two members answer at once THEN the first wins and the second gets 409. GIVEN an
      optionId that was not offered THEN 422. GIVEN the runner reconnects (or the server restarts)
      while asking THEN no second comment appears and the question is back. GIVEN the turn is
      cancelled while asking THEN the question goes and nothing is sent. GIVEN the runner's socket
      closed between the question and the answer THEN the answer gets 409 and no "Chose" comment is
      saved. GIVEN an agent with 30 question comments in the last hour THEN the 31st question gets
      -32602 and no comment.
      Verify by: tests/agent_sessions.rs (race forced by holding the first answer's lock).
AC-17 As a member, I want the live transcript to arrive whole and in order, so that what I read
      is what the agent did.
      GIVEN a session streaming updates WHEN the host sends session/subscribe THEN the reply holds the
      newest updates within 2 MiB and 5000 items, oldest first, every later update arrives after the
      reply, none is in both the reply and the stream, and none is missing. WHEN the host
      unsubscribes, or the socket drops, THEN no more updates are sent.
      Verify by: runner/tests/transcript.rs with a fake host and a fake agent streaming during the
      subscribe.
AC-18 Error: GIVEN a session/progress of a kind not forwarded (usage_update) or over 256 KiB THEN the
      runner neither stores nor sends it. GIVEN a tool_call_update with rawOutput THEN the runner
      stores and sends it without rawOutput. GIVEN a transcript at 10 MiB WHEN one more update comes
      THEN the file is cut to its newest 5 MiB plus that update, and subscribe returns the newest
      updates. GIVEN any session/progress at the server THEN it is validated and dropped, and one for a
      session of another agent changes nothing.
      Verify by: runner/tests/transcript.rs; tests/runner_socket.rs.
AC-19 As a member, I want to see what the agent changed.
      GIVEN a session that edited two files and added one THEN the diff endpoint lists the three with
      their line counts and the patch, and `git status` in the worktree reads the same before and after
      (its index is untouched). GIVEN a patch over 1 MiB THEN it is cut at a line boundary with
      truncated true. GIVEN a repository whose .gitattributes names a diff driver or textconv THEN
      neither runs. GIVEN the runner is offline THEN 409 "The runner is offline."
      Verify by: runner/tests/workspace.rs; tests/agent_sessions.rs; live check 7.1.
AC-20 As a member, I want to stop or close a session.
      GIVEN a working session WHEN I cancel it THEN the runner gets session/stop and the session
      becomes Idle. WHEN I close it THEN it becomes Ended "closed by a member" and its worktree and
      branch are gone, removed only after the turn ended (or 10 s passed) and in that order. GIVEN its
      runner is offline WHEN I close THEN Ended "closed while the runner was offline", and when the
      runner comes back and reports it, it gets session/end. GIVEN the runner no longer knows a
      session (its meta was deleted) WHEN a mention prompts it THEN the runner answers -32602 and the
      session reads Ended "unknown to the runner".
      Verify by: tests/agent_sessions.rs; runner/tests/sessions.rs.
AC-21 As a member, I want an issue's sessions to end with the issue.
      GIVEN two open sessions on DEN-12 WHEN DEN-12 moves to Done (or Canceled, Duplicate, or is
      deleted) THEN both become Ended with "issue done" (or the matching reason) in the same
      transaction, the runner gets session/stop and session/end for each, and their worktrees and
      branches are removed. GIVEN DEN-12's delegate changes from Builder to nobody THEN Builder's
      sessions end with "agent removed from the issue" and others stay.
      Verify by: tests/agent_sessions.rs; runner/tests/sessions.rs.
AC-22 As a member, I want each session's usage kept.
      GIVEN a session/state with usage {1000, 200, 50, 60000, 0.42, "claude-opus-4"} THEN the row holds
      those numbers and 420000 micro-dollars, and the session list returns them. GIVEN no cost_usd THEN
      cost_micro_usd is null. GIVEN cost_usd NaN, -1 or 2e6, or tokens over 10^12 THEN the state and
      reason of that message apply and the row keeps its last usage. GIVEN a session with usage WHEN
      the runner restarts THEN its next session/state carries the same totals, not zero.
      Verify by: tests/agent_sessions.rs; client/tests/protocol.rs; runner/tests/sessions.rs.
AC-23 As a developer, I want the agent restarted after a crash.
      GIVEN a fake agent that exits WHEN it crashes THEN the runner restarts it after about 1 s, 2 s, 4 s … (each jittered within BACKOFF_JITTER)
      (at most 60 s), the running turn's session/send gets -32603 and the session reads Idle "agent
      crashed", and the next prompt loads the session (session/load) and continues. GIVEN 5 crashes in
      10 minutes THEN runner/state failed and the runner row reads Failed with the reason until the
      runner process restarts.
      Verify by: runner/tests/supervisor.rs with a fake ACP agent and a test clock; live check 7.1.
AC-24 As a developer, I want an idle agent to free my machine.
      GIVEN no turn and no question for 1 h THEN the agent process stops and runner/state stays idle.
      WHEN a prompt arrives THEN the agent starts, the session loads, and the prompt runs. GIVEN an
      agent without loadSession THEN that session ends "agent stopped".
      Verify by: runner/tests/supervisor.rs (test clock).
AC-25 As a developer, I want interrupted work to continue after I restart the runner.
      GIVEN one session mid-turn and one idle WHEN the runner restarts THEN the first is loaded and
      prompted to re-read DEN-12 through the denrei MCP tools and reports Working; the second reports
      Idle "runner restarted"; transcripts are intact. GIVEN a fresh start with no metas THEN the
      runner sends no session message. GIVEN an agent without loadSession THEN both end "runner
      restarted" and their worktrees go.
      Verify by: runner/tests/sessions.rs.
AC-26 As a developer, I want abandoned worktrees cleaned up.
      GIVEN an open session with no activity for 30 days THEN the daily cleanup removes its worktree and
      branch and reports Ended "inactive for 30 days". GIVEN a session closed 31 days ago THEN its
      transcript and meta are deleted. GIVEN a meta whose branch does not match denrei/<key>-<8 hex>
      THEN no branch is deleted.
      Verify by: runner/tests/transcript.rs and runner/tests/workspace.rs (test clock).
AC-27 Error: a session/state, session/progress or session/ask for a session id that is not
      this agent's (another workspace's, another agent's, or unknown) changes no row: a session/state
      gets one session/end per connection, a session/ask -32602, a session/progress is dropped.
      GIVEN Builder's runner deleted and Builder signed in again on a new machine with the old metas
      THEN its session/state for Builder's open sessions is accepted and sets the new runner_id.
      Verify by: tests/runner_socket.rs (tenancy); tests/agent_sessions.rs.
AC-28 As an operator, I want a revoked runner to stop.
      GIVEN a connected runner WHEN its connection is revoked in Settings → Connections, or the person
      who signed it in is removed THEN within one ping tick (15 s) the socket closes 4401, the row reads
      Disconnected "token revoked or expired", and the runner stops. GIVEN the agent is removed THEN
      4403 and its runner row is gone. GIVEN a socket open longer than the 1 h access token THEN it
      stays open. GIVEN a connected runner WHEN 50 minutes pass THEN it refreshes its credential and
      the Connection's refresh window moves forward, so a quiet runner is never closed 4401 for an
      expired window.
      Verify by: tests/runner_socket.rs (connection-based tick, token past expiry);
      runner/tests/link.rs (refresh timer, paused clock).
AC-29 As a developer, I want my agent to use Denrei MCP as itself.
      GIVEN a session WHEN the agent calls comment_create through the denrei MCP server THEN the
      comment's author is Builder, and the bridge refreshed the token itself when it was within 60 s of
      expiry. GIVEN another process refreshed the credential after the bridge read it THEN /mcp
      answers 401 once, the bridge reads the credential again and the call succeeds; a second 401 is
      returned to the agent as an error. GIVEN the Link's upgrade answered 401 once THEN it reads the
      credential again and connects; twice THEN it stops.
      Verify by: runner/tests/mcp_bridge.rs against a fake /mcp (JSON replies); runner/tests/link.rs;
      live check 7.1.
AC-30 As a member, I want to see each agent's state, including a failed one.
      GIVEN Builder's runner Idle, Working, Asking, Failed or Disconnected THEN Members → Agents and
      Settings → Runners show the matching word and icon; Failed shows its reason. No "Starting"
      anywhere.
      Verify by: PresenceLabel and Members stories; useAgentPresence unit test.
AC-31 As a member, I want a turn's end reported truthfully.
      GIVEN a turn that ends normally THEN session/send answers one of end_turn, max_tokens,
      max_turn_requests, refusal, cancelled. GIVEN the agent fails the turn THEN session/send answers
      -32603 and session/state reads idle "turn failed", with no agent text on the wire. GIVEN a cancel
      with two prompts queued THEN both answer cancelled. GIVEN six sessions dispatched at once THEN at
      most four turns run together and the others start as slots free.
      Verify by: runner/tests/sessions.rs with the fake agent.
AC-32 Every new UI state renders at 375 and 1280, light and dark, axe clean, no counters, menus text
      only; opening the Add agent dialog reaches the next frame within 16.7 ms (p95).
      Verify by: stories, a Perf story, screenshots, `just verify`.
AC-33 `just verify` builds, lints and tests all three crates with zero warnings; no `#[cfg(test)]`
      module remains in runner/src.
      Verify by: `just verify`.
AC-34 As a developer, I want a busy server to slow my runner down, not stop it (N7).
      GIVEN the upgrade answers HTTP 429 THEN the runner backs off and connects again. GIVEN the server
      closes 4429 "too many messages" THEN the runner reconnects with backoff. GIVEN a nominal delay d
      THEN every reconnect and agent-restart delay lies in BACKOFF_JITTER × d (0.5 d..=d), and two
      runners dropped at the same moment do not reconnect at the same moment (seeded draws differ). GIVEN 9 MiB in one
      second from a runner THEN the server closes 4429. GIVEN a 600 KiB frame with no diff or
      subscribe in flight THEN 1009; GIVEN a 3 MiB diff reply to an awaited session/diff THEN it is
      read.
      Verify by: runner/tests/link.rs; tests/runner_socket.rs.
AC-35 As a member, I want to set a project's repository URL, so that runners work in its code.
      GIVEN a member who may edit the project WHEN they save "git@github.com:acme/app.git" THEN the URL
      is stored and the next session/open carries it. GIVEN "ext::sh -c id" or "-uhack" THEN 422 and
      the URL is unchanged.
      Verify by: tests/projects.rs; ProjectFields stories.
AC-36 As a member, I want a runner limited to PAY to work only on PAY issues.
      GIVEN a runner connection limited to PAY WHEN WEB-1 is delegated to its agent THEN the session waits;
      WHEN PAY-1 is delegated THEN session/open is sent; a mention of the agent on WEB-1 gives 409
      "Builder is offline.".
      Verify by: a_limited_runner_gets_only_its_projects (tests/agent_sessions.rs).
```

## Tasks

Builder: sonnet unless marked. Each task names its files, its source sections and its ACs; "Verify" is what the builder runs before reporting. Every task ends with `just fmt` and `just verify` clean.

0. **Spike and measurements**
   - **0.1 Spike** (sonnet, throwaway worktree `.claude/worktrees/runner-spike`, nothing merged). Add `agent-client-protocol =5.7.0` to a scratch crate; an axum WebSocket server and a tokio-tungstenite client, each wrapped as `Lines` through a small adapter; `UntypedRole` on both; one custom request each way (`runner/hello` up, `session/open` down), one notification each way (`session/progress` down and up), an unknown method, bad params, a `-32603` error reply, and a response followed by a notification sent from one task (do they leave in that order?). The crate is JSON-RPC plumbing only; the spike confirms that custom method names reach our handlers. Record in this plan's Dependencies (D2 and D4: custom names route to custom handlers; D27: none of our names is among the crate's ACP method-name constants; the attribute names for notifications and responses, the cloneable handle type for `RunnerLink`, the error type for `RpcError`, the paths of `SessionUpdate`, `PermissionOption`, `StopReason` (D12), what the crate does on a closed stream), then delete the worktree. Verify: the scratch test passes; the plan is updated. Depends on: none.
   - **0.2 Measure the agents** (sonnet, on the user's machine with Claude and Codex signed in). Run claude-agent-acp and codex-acp under a throwaway ACP client: `initialize` capabilities (`loadSession`, `sessionCapabilities`), `session/options`, one prompt with a permission request (record the options), the `usage` on the prompt result, `usage_update` (cost, model), a failed turn's error, `session/load` replay. Turn D8-D11 into measured rows; propose whether `usage.model` may be missing (to the user). Verify: the plan's Dependencies updated. Depends on: none.
1. **Gates**
   - **1.1 Glossary, specs and FEATURES.md** (haiku). Apply "Glossary changes" to `GLOSSARY.md`. Apply "Spec changes" below to `docs/spec/agents-and-delegation.md` and `docs/spec/mcp-server.md`. `FEATURES.md`: add "🚧 Runner: sessions on delegated issues (runner protocol)" and update the existing runner line. Verify: `rg -n "pending, active, awaiting_input|denrei agent run|claude -p" docs/spec` is empty. Depends on: none.
   - **1.2 Schema** (sonnet). Migrations for `agent_sessions` (with `waiting` and its index, N1), `projects.repo_url`, `users.avatar_hue`, `connections.granted_by`, `oauth_codes.granted_by`, the `runners` unique key (N2: first delete all but each agent's newest row, then swap the key), the `denrei-runner` client seed; models `AgentSession` (`src/models/agent_session.rs`), fields on `Project`, `User`, `Connection`, `OauthCode`. Verify: `just test` (migrations run on a fresh database, and on one with three runner rows for one agent). Depends on: 1.1.
2. **Shared crate**
   - **2.1 `client/` crate** (sonnet). Workspace member `client` (`denrei-client`); `protocol.rs` with every type, constant and `validate` of "Protocol types" and the limits table; `client/tests/protocol.rs` (one table test per limits row, happy and refused). Move `AgentInfo` (`src/actions/runners.rs:23-28`), `AgentChoice`→`Choice` and `AgentOptions` (`src/runner.rs:78-89`) into it and point the server at them. Verify: `just test`. Depends on: 0.1. ACs: AC-7 (validation half), AC-12 (validation half), AC-22 (limits), AC-33.
   - **2.2 Login code moves** (sonnet). Move `Credential`, the credentials file, lock, read, write, device login and refresh from `src/cli.rs:58-326` into `client/src/login.rs` with the signatures under "Runner types"; `src/cli.rs` calls them; add `login_browser` (PKCE S256, loopback listener, `state`) and `keys`; take the credentials lock through `tokio::task::spawn_blocking` (D23). `client/tests/login.rs` against a fake HTTP server. Verify: existing `denrei login`/`denrei token` tests still pass. Depends on: 2.1. ACs: AC-2 (client half).
3. **Server**
   - **3.1 Agents in Members, OAuth "Act as", one runner per agent, loopback redirect** (sonnet). `create_agent` and `POST …/agents` (people only, at most `MAX_AGENTS_PER_WORKSPACE`, N10; with hue, names not unique); `registered_client` port-free loopback match; `start_device` serves `denrei-runner` (D24); consent and device decision take `agent_id` for `denrei-runner` (code `user_id` = agent, `granted_by` = person), refuse it for other clients, refuse an agent with a live `denrei-runner` connection with the two messages of "Decided"; `issue_connection` copies `granted_by` and re-checks under `lock_workspace`; `delete_runner` drops the `409` guard, revokes the agent's `denrei-runner` connections and, after commit, calls `RunnerRegistry::close` (new, on today's close channel) with `4401`; `principal` knows `granted_by`; `visible_to` adds `granted_by`; `PATCH` project accepts `repo_url` (any project editor, N9). It does not touch `connect` (task 3.2 replaces it). Tests: `tests/agents.rs`, `tests/oauth.rs`, `tests/runner_api.rs`, `tests/connections.rs`, `tests/projects.rs`. Verify: `just test`. Depends on: 1.2. ACs: AC-1 (API), AC-2, AC-3, AC-4 (OAuth, connections and delete half), AC-5 (OAuth half), AC-35 (API).
   - **3.2 The protocol on `/runner/ws`** (sonnet). WS adapter to `Lines` (`src/http/handlers/runner.rs`), crate connection with `UntypedRole`, handlers into the socket task; accept only `denrei-runner` access tokens; `connect` becomes the hello transaction and loses the agent find-or-create (`src/actions/runners.rs:296-379`; find the agent's row whatever its name or insert, online, register with link and options), `-32602` on a bad hello, a second hello and the workspace cap (N7), `4422` after `hello_timeout`; frame caps (`MAX_MESSAGE_BYTES`, 4 MiB only while a diff or subscribe is in flight) and `MAX_INBOUND_BYTES_PER_SECOND`; inbound `session/progress` validated and dropped; `RunnerKey` without `name`; `runner/state` into the registry (`StateChange`) and a `runners` change; connection-based tick (`4401`/`4403`); frame cap 4 MiB; delete `AcpTraffic`, `request_id`, `initialize_*`, `RunnerHello`, `starting`, `fail_start`, `MAX_RUNNERS_PER_AGENT`, the `Denrei-Runner` header and the root `base64` dependency; `AgentState` loses `Starting`, gains `Failed`. Rewrite `tests/runner.rs` and `tests/runner_socket.rs` for the new protocol (fake runner sends JSON lines). Verify: `just test runner`. Depends on: 2.1, 3.1. ACs: AC-4 (4409 half), AC-5, AC-6, AC-7, AC-18 (server half), AC-27 (socket half), AC-28, AC-34 (server half).
   - **3.3 Sessions: open, wait, dispatch, prompt, mention refusal, state, close, issue triggers** (sonnet). `src/actions/agent_sessions.rs` (all but questions and diff), `RunnerRegistry::accepts_work` and `link`, `dispatch_waiting` on `StateChange::Ready`, hub arm `agent_sessions`, hooks in `update_issue` (delegate set and cleared, status category, `src/actions/issues.rs:575-677`), `create_issue` (a delegate at creation, `:497-573`), `set_deleted_at` (`:422`) and `create_comment` (`src/actions/comments.rs:117-167`, after `lock_workspace`, the `409` before the insert; agent authors skipped), `mentioned_user_ids` in `src/actions/mentions.rs` with its table test in `tests/mentions.rs`, a mention that dispatches a waiting session, the revert to `waiting` when a send does not reach the runner, inbound ids checked by agent with `runner_id` set from `session/state` and `session/end` for unknown ids, `-32602` to a server request ending the row "unknown to the runner", list, cancel and close endpoints (`src/http/handlers/agent_sessions.rs`, routes in `src/routes/web.rs`), `session/state` handling with usage limits (a bad usage dropped, the state applied) and the ended-row rule, `memories_prompt` for the first prompt (D21, mcp-addons.md Flows 6). Tests `tests/agent_sessions.rs` with a fake runner socket. Verify: `just test agent_sessions`. Depends on: 3.2, dn-1ib.7 (the `agent_memories` table and model). ACs: AC-9, AC-10, AC-13, AC-14 (server), AC-20 (server), AC-21 (server), AC-22, AC-27.
   - **3.4 Questions** (sonnet). `OpenQuestions`, `question_asked` (comment by the agent, every ASCII punctuation escaped, reuse by `asking_comment_id`, `MAX_QUESTION_COMMENTS_PER_HOUR`), `answer_question` endpoint (send first, commit on success), clearing on state change and on disconnect, `SessionView.question`. Tests in `tests/agent_sessions.rs`. Verify: `just test agent_sessions`. Depends on: 3.3. ACs: AC-15, AC-16.
   - **3.5 Diff** (sonnet). `session_diff` and the diff endpoint (`DIFF_TIMEOUT`, `409` offline or waiting, `504`), with the 4 MiB frame allowed while it is in flight. Tests in `tests/agent_sessions.rs`. Verify: `just test agent_sessions`. Depends on: 3.3. ACs: AC-19 (server).
4. **Runner** (can run beside 3.x against a fake host)
   - **4.1 Commands, names, link and board** (sonnet). `runner/src/options.rs` (`login`, `run`, `mcp`), `names.rs`, `main.rs`, `link.rs` (WS adapter to `Lines`, crate connection, hello, reconnect with the existing backoff, stop statuses and codes per N7, `401` re-read and retry once, `TOKEN_REFRESH_EVERY` timer, `StateBoard`, `Outbox` carrying replies and notifications in one FIFO, 40/s limiter, `MAX_MESSAGE_BYTES` on inbound frames), `login` subcommand calling `denrei-client` and `GET /api/me`; delete `runner/src/runner.rs`'s pipe and its `#[cfg(test)]` module (the backoff test moves to `runner/tests/link.rs`); remove `base64` from `runner/Cargo.toml`. Keep the tracing events listed under Logging. Tests: `runner/tests/link.rs` (fake host: hello, stop codes, `429` and `4429` back-off, `401` retry, refresh timer with a paused clock, re-send of board after reconnect), `runner/tests/names.rs`, adapt `runner/tests/options.rs`. Verify: `just test -p denrei-runner`. Depends on: 2.1, 2.2. ACs: AC-2 (runner half), AC-3, AC-6 (runner stops on the cap), AC-7 (runner half), AC-8, AC-28 (timer), AC-29 (Link half), AC-33, AC-34 (runner half).
   - **4.2 Supervisor and ACP bridge** (sonnet). `supervisor.rs` (start, initialize, options, idle stop, backoff, crash window, failed), `acp.rs` (`Client` role over the agent's stdio with feature `process`, routing by ACP session id, `forwarded`, `agent_options` moved from `src/actions/runners.rs:218-256` with its tests from `tests/runner_options.rs` to `runner/tests/agent_options.rs`). A fake ACP agent as the test bin `fake-acp-agent` (`runner/tests/support/fake_agent.rs`, `[[bin]]` with `test = false`). Tests: `runner/tests/supervisor.rs` with tokio's paused clock. Verify: `just test -p denrei-runner`. Depends on: 4.1. ACs: AC-23, AC-24.
   - **4.3 Workspace** (sonnet). `workspace.rs`: project dir, clone with the allowlist and per-project lock, worktree and branch, diff with caps on a temporary `GIT_INDEX_FILE` with `--no-ext-diff --no-textconv`, `remove_worktree` (worktree first, then the branch, with the branch check). Tests `runner/tests/workspace.rs` with a local repository in a scratch directory. Verify: `just test -p denrei-runner`. Depends on: 4.1. ACs: AC-11, AC-12 (runner half), AC-19 (runner half), AC-26 (branch check).
   - **4.4 Sessions** (sonnet). `sessions.rs`: actor per session, state machine, prompt queue, `MAX_RUNNING_TURNS` slots, cancel, close (cancel, wait at most `CLOSE_CANCEL_WAIT`, ACP close, worktree, branch), permission relay through the board (ACP options passed through; a `-32602` from the server resolves it as cancelled), usage summing and `active_ms` kept in `SessionMeta.usage`, fixed reasons only (the agent's text to the local log), `session/load` on resume, the catch-up prompt for interrupted sessions, model/effort/mode via `session/set_config_option`, turn results per "Decided". Tests `runner/tests/sessions.rs` with the fake agent. Verify: `just test -p denrei-runner`. Depends on: 4.2, 4.3. ACs: AC-12, AC-20 (runner), AC-21 (runner), AC-22 (restart half), AC-25, AC-31.
   - **4.5 Transcripts, subscriptions and cleanup** (sonnet). `transcript.rs` (append, trim to the newest `TRANSCRIPT_KEEP_BYTES` at the cap, metas, tail for subscribe within both subscribe caps, daily cleanup of old transcripts and inactive sessions), subscription buffer and coalescing, the subscribe reply ordered ahead of later updates through the `Outbox`. Tests `runner/tests/transcript.rs`. Verify: `just test -p denrei-runner`. Depends on: 4.4. ACs: AC-17 (runner), AC-18 (runner), AC-26.
   - **4.6 MCP bridge** (sonnet). `mcp_bridge.rs` (stdio ↔ `/mcp`, JSON replies only (D17), token from the credentials file, a `401` re-read and retried once), the stdio entry on ACP `session/new` and `session/load`. Tests `runner/tests/mcp_bridge.rs`. Verify: `just test -p denrei-runner`. Depends on: 4.4. ACs: AC-29.
5. **UI** (only what this plan needs)
   - **5.1 Kit** (sonnet). `PresenceLabel` (Failed in, Starting out), stories per state. Screenshots. Depends on: none. ACs: AC-30, AC-32.
   - **5.2 Members → Agents and Add agent** (sonnet). Move `AgentsSection` into `MembersSection`, `AddAgentDialog` for every person (with the agent limit error, N10), nav item and route redirect, stories; delete `ui/src/features/settings/agents/` and `Agents.page.stories.tsx` after the move. Depends on: 3.1 (mock first). ACs: AC-1, AC-30, AC-32.
   - **5.3 Consent and device "Act as"; project Repository URL; offline comment story** (sonnet). `ConsentScreen.tsx`, `routes/device.tsx` (select and both refusals), `ProjectFields.tsx`, a `CommentBox` story with the `409`. Depends on: 3.1. ACs: AC-2, AC-3, AC-4, AC-14, AC-32, AC-35 (UI).
   - **5.4 Runner view follow-up** (sonnet). runner-view tasks 2.2 and 2.3 with the Failed state. Depends on: 5.1, 3.2. ACs: AC-30.
6. **Docs** (haiku)
   - **6.1** Apply "Changes to runner-view.md" and "Changes to agent-runner.md" (the `FEATURES.md` line is task 1.1's, its ✅ task 7.1's). Depends on: 3.2. Verify: `rg -n "initialize|DENREI_TOKEN|--agent" docs/plans/runner-view.md` shows only struck or historical lines.
7. **Live test**
   - **7.1 Dev, end to end** (sonnet, with the user for the sign-ins). `just deploy-dev`. Sessions are driven through the API with `curl` and a `denrei token` bearer (no session UI yet). Add agent Builder in Members as a plain member. `denrei-runner login --oauth` on a desktop (no `--name`: a generated name), then `login --device` for Builder on a second shell (refused), delete the runner while it runs (the first process stops at once with `4401`), sign in again; `run` with claude-agent-acp, then with codex-acp. Check: connect (Runners shows Idle and the options); set a project's repo URL; stop the runner and delegate an issue (`GET …/sessions` shows `waiting`), start it (session `working`) → a worktree and branch on disk → the agent comments through MCP as Builder → a mention prompts it → with the runner stopped a mention is refused in the browser with "Builder is offline." → a permission question appears as a comment and is answered by a second member with `POST …/answer` → `GET …/diff` shows the change → `POST …/cancel` stops a running turn (session `idle`) → `POST …/close` on a second session (`ended`, its worktree and branch gone) → mark the issue Done (sessions `ended`, worktree and branch gone). Then: kill the agent mid-turn (session `idle` "agent crashed", next mention resumes via load); stop and start the runner mid-turn (the agent re-reads the issue through MCP and continues); restart the server (`just deploy-dev` again: runner reconnects, states and questions come back); revoke the runner's connection in Connections (4401 within 15 s, runner stops). Screenshots of Members, Add agent, Act as, Repository URL and the Runner dialog at 375 and 1280, light and dark. Folds the old agent-runner 6.1 (connect, agent crash, server restart, key revoke). Subscriptions and watch frames are checked live in the session UI plan. When everything passes, `FEATURES.md`'s line becomes ✅. Depends on: all above. ACs: AC-1, AC-2, AC-3, AC-4, AC-8, AC-10, AC-11, AC-14, AC-15, AC-19, AC-20, AC-21, AC-23, AC-25, AC-28, AC-29.

## Spec changes (task 1.1)

`docs/spec/agents-and-delegation.md`:

- Line 12, replace with: "- Session states: `waiting` (delegated while the agent's runner is offline; Denrei sends the session when the runner connects), then, as the runner reports them, `working`, `asking`, `idle`, `ended`, each with an optional reason."
- Line 15, replace with: "- A session whose runner is disconnected keeps its last state; the issue shows the runner as Disconnected beside it. A comment that mentions an agent whose runner is offline is refused (\"Builder is offline.\")."
- Line 16, replace with: "- **Stop** cancels the running turn (the session becomes `idle`); **Close** ends the session (`ended`) and removes its worktree."
- Line 28 (Runner row), replace the mechanism with: "`denrei-runner run` signs in as one agent (OAuth; one runner per agent), keeps one long-lived ACP agent process and one outbound WebSocket (`docs/plans/runner-protocol.md`); each session gets a git worktree, removed when the session closes; the agent reads the issue through MCP as itself; the runner reports state, usage and permission questions." Keep "Default for Codex".
- Line 35, add after "`session_usage`, `mcp-server.md`": "; a runner reports them on `session/state` instead".

`docs/spec/mcp-server.md`:

- Line 82, replace "The runner reports usage itself from the wrapped CLI's output where it can." with "A runner reports usage on `session/state` (`docs/plans/runner-protocol.md`), not through this tool."

## Changes to runner-view.md (task 6.1)

- Status line: "Task 1.2 is replaced by `hello.options` (`runner-protocol.md`)."
- F1, F2 and the Architecture diagram: struck and pointed at `runner-protocol.md` (the server no longer sends `initialize` or `session/options`).
- Task 1.1: "Done; the parser moved to the runner in runner-protocol 4.2, the types to `denrei-client` in 2.1."
- Task 1.2: struck, "replaced by `hello.options`".
- Types: `AgentChoice` → `Choice`; `Registered.probe_until`, `OPTIONS_ID`, `offers_options`, `options_request`, `save_options` struck.
- Flows 1-3: options arrive with hello; "None reported." when the agent advertises no options or its start failed (a Failed runner shows "None reported.").
- AC-2, AC-3, AC-6, AC-9: rewritten to `hello.options`; AC-6's timeout case struck.
- UI: the dialog gains the Failed state (runner-protocol AC-30). One runner per agent: the runners list shows at most one row per agent.

What happens to runner-view task 1.1 (committed in b3359f6): keep it. `AgentOptions`, `RunnerHandle.options`, `RunnerRegistry::options`/`set_options` and `RunnerView.agent_options` survive (the hello sets them at registration). `AgentChoice` and `AgentOptions` move to `denrei-client` in task 2.1; `agent_options`, `choices`, `choice` (`src/actions/runners.rs:218-256`) and `tests/runner_options.rs` move to the runner in task 4.2; `info_text` and `MAX_CHOICES` become the protocol crate's validation. Both moves show as diffs against b3359f6.

## Changes to agent-runner.md (task 6.1)

A note under its Status line: "Superseded in part by `runner-protocol.md` (2026-12-08): agents are created in Members by any member, each agent has at most one runner, runners sign in with OAuth as that agent, the server no longer speaks ACP, the agent outlives the socket, `Starting` is replaced by `Failed`." Sections superseded, marked, not rewritten: "The runner connection" (upgrade header, `initialize`, ACP message rules), "The runner binary", Decided items on keys, agent creation, the pipe and agent state from ACP, flow 11, AC-1, AC-4, AC-5, AC-12, AC-13, AC-20 to AC-24, and task 6.1 (folded into runner-protocol 7.1).

## Dependencies (approved 2026-12-08)

| Package | Crate | Version | Why |
|---|---|---|---|
| `agent-client-protocol` | root, `client`, runner (`process`) | ~5.7 (5.7.0) | the JSON-RPC link and the ACP types |
| `reqwest` | `client` | =0.13.5 (in the root) | OAuth calls, moved from `src/cli.rs`; the runner and the MCP bridge use it |
| `serde`, `serde_json`, `thiserror`, `tokio` | `client` | as the root | types, errors, async |
| `sha2` | `client` | =0.11.3 (in the root) | PKCE S256 challenge |
| `base64` | `client` | =0.22.1 (in the lock) | base64url of the PKCE challenge |
| `getrandom` | `client` | =0.3.4 (in the lock) | PKCE verifier, `state`, generated runner names, back-off jitter (module `random`, used by the runner through `denrei-client`) |
| `uuid` | `client` | as in the lock (laravel's `Uuid`) with `serde` | `session_id` fields |
| `denrei-client` | root, runner | path | the shared crate |

Removed: `base64` from the root (`Cargo.toml`, only `src/runner.rs:6-7` used it) and from `runner/Cargo.toml`. The runner gains `reqwest` through `denrei-client`.

## Struck

- ~~`agent/restart`, `runner/stop`~~ (user: no use case).
- ~~A protocol version field~~ (user).
- ~~The `Denrei-Runner` upgrade header~~ (user: one hello carries everything).
- ~~`--agent`, `DENREI_TOKEN`, API keys for runners, agents created by a connect~~ (`runner-auth-decision`).
- ~~The server speaking ACP or reading state from ACP traffic~~ (later decisions).
- ~~`Starting` as an agent state~~ (`runner-round-2026-12-08b`).
- ~~A `session/transcript` method~~ (user: subscribe returns the transcript).
- ~~A `session/context` method or any replay of missed mentions~~ (`runner-catch-up`, `runner-round-2026-12-08b`): interrupted sessions re-read through MCP; offline mentions are refused.
- ~~Several runners per agent and picking a runner~~ (`runner-one-per-agent`): more capacity is another agent.
- ~~Unique agent names; only managers add agents~~ (`runner-round-2026-12-08b`, `runner-enrollment-postponed`).
- ~~A session Ended "no runner online" on delegation~~ (`runner-round-2026-12-08b`): it waits.
- ~~Storing transcripts, diffs or prompts in Denrei~~ (user: transcript on the runner only).
- ~~A trigger kind, `source` and estimated cost on the session row~~: no screen reads the trigger; the estimate needs the price table of `ai-and-internal-agents.md`, which does not exist yet. Add a `cost_source` column and the estimate with that table.
- ~~ACP `session/resume`~~: unstable; `session/load` is what the user chose.
- ~~Editing an agent's name or hue~~: not asked; Remove and add again. Add a rename when people ask.
- ~~A runner-side `git` crate~~: the `git` binary through `Command`.
- ~~Several server instances~~: the registry and open questions are in memory (existing ceiling).
- ~~A model, effort and mode picker when delegating~~: the protocol carries them; the server sends none in v1.
- ~~Keeping worktrees 30 days after close; never deleting branches~~ (`runner-round-2026-12-08c/d`).
- ~~A shared `protocol` crate apart from the login crate~~: one `denrei-client` crate holds both.
- ~~A "the transcript was cut" marker in the subscribe reply~~: needs a field; add when someone misses it.
- ~~A `failed` stop reason~~ (`runner-round-2026-12-08e`): a failed turn is a JSON-RPC error.
- ~~`git init` and worktrees for a project without a repository URL~~ (review finding 23): the user chose a shared plain folder (`runner-protocol-sessions-2`); the exception is stated under "Decided" instead.
- ~~`SessionUsage.model: Option<String>` now~~ (review finding 21, that part): the user decided to settle `usage.model` after task 0.2 measures the agents (`runner-round-2026-12-08d`); task 0.2 brings the proposal.
- ~~The agent's error text in `session/state` reasons~~ (review finding 27): every member sees reasons, and the text may hold secrets; fixed reasons only.
- ~~Stopping transcript appends at 10 MiB~~ (review finding 26): it lost the newest updates, which subscribe returns; the file is trimmed to its newest half instead.
- ~~Owners and admins only for `repo_url`~~ (user, N9 rejected): any project editor sets it; the trust boundary is stated under "Security".
- ~~An `_denrei/` prefix as a fallback for ACP-named methods~~ (user, N8): no method uses an ACP name, so no fallback exists.
- ~~The browser fan-out in this plan~~ (review finding 18): `SessionFeeds`, `/ws` watch frames and `tests/agent_sessions_watch.rs` had no consumer before the session UI; they move to that plan (see "Later").

Later, not in this plan:

- **`runner/quota`** (postponed 2026-12-08). When it comes back: `{limits: [{name, used_percent, resets_at}]}`, `used_percent` a number 0-100, `resets_at` an RFC 3339 string or null (types approved 2026-12-08); Claude exposes it through `usage_update._meta["_claude/rateLimit"]` (`dist/v1/acp-agent.js:5461-5478`, read in source).
- **Enrollment codes** for unattended provisioning (postponed 2026-12-08): an admin-created code, 1 h expiry, N uses, `denrei-runner login --enroll <code>` traded once for the runner's own refresh token.
- **Page sessions**: an agent mentioned on a page discusses it; `agent_sessions` gets a page anchor when pages ship. Never epics.
- **The session UI**: sessions block, transcript drawer, diff dialog, answer buttons; a separate plan on top of this plan's API and `session/subscribe`. It also owns the browser fan-out, designed here and moved there: `/ws` client frames `{type: "watch" | "unwatch", session_id}` and a server frame `{type: "session", session_id, reset, updates}`; a `SessionFeeds` singleton beside `Hub` with one feed per watched session (a broadcast channel, a backlog of at most 2 MiB, a watcher count); the first watcher sends `session/subscribe`, the last `unwatch` or socket close sends `session/unsubscribe`; at most 4 watches per browser socket, a watch outside the socket's workspace ignored; after a runner's hello every feed of its sessions subscribes again and sends `reset: true`; updates that arrive while a subscribe is in flight are buffered and applied after its reply (review finding 12). The server subscribes once per session and fans out (`runner-protocol-sessions-2`).

## Protocol changes needing approval

- ~~**P-1 (N5) Error code of a failed turn: `-32603`.**~~ Approved 2026-12-08.
- ~~**P-2 (N4) `session/progress` envelope `{session_id, update}`.**~~ Approved 2026-12-08.
- ~~**P-3 (N7) `4429` means "too many messages" only and no longer stops the runner; the workspace runner cap moves to a hello error.**~~ Approved 2026-12-08, with jitter on every back-off delay.
- ~~**P-4 (N8) Method names.**~~ Changed by the user 2026-12-08: no method uses an ACP name (`runner/hello`, `session/open`, `session/send`, `session/stop`, `session/end`, `session/progress`, `session/ask`; the rest unchanged, D27); no prefix fallback.

## Open questions

Closed (user, 2026-12-08):

- ~~Q1 Agent state set.~~ `idle, working, asking, failed, disconnected`; Starting dropped.
- ~~Q2 `agent_sessions` table.~~ Approved, without a page anchor until pages ship.
- ~~Q3 `projects.repo_url`.~~ Approved.
- ~~Q4 `users.avatar_hue`.~~ Approved.
- ~~Q5 `connections.granted_by`, `oauth_codes.granted_by`.~~ Approved.
- ~~Q6 Dependency table and the `client/` crate.~~ Approved.
- ~~Q7 Delegating to an agent with no connected runner.~~ A waiting session, sent as `session/open` when the runner connects; offline mentions are refused.
- ~~Q8 A Failed runner stays failed until restarted.~~ Yes; only a runner process restart recovers it.
- ~~Q9 Who may pick "Act as".~~ Any active member.
- ~~Q10 Unique agent names.~~ No; mentions and delegations pick by id.
- ~~Q11 The session UI in this plan.~~ No; a separate plan. This plan keeps the API and `session/subscribe`; the browser fan-out (watch frames, `SessionFeeds`) moved to the session UI plan after the review (finding 18, N11).
- ~~Q12 Worktrees after close.~~ Removed when the issue closes or after 30 days of inactivity, their branches with them.
- ~~Q13 Runner CLI.~~ Approved: `login --oauth|--device [--name]`, `run --workspace <dir> [--name] -- <agent command>`, internal `mcp`.
- ~~Q14 Protocol changes.~~ `stop_reason` = ACP's five, a failed turn is a JSON-RPC error with the reason on `session/state`; update payloads and permission choices mirror ACP; simple params `{session_id}`; `runner/quota` postponed; labels `key=value`; `usage.model` after task 0.2.
- ~~Enrollment codes.~~ Postponed.
- ~~One or several runners per agent.~~ One; a second login is refused until the old runner is deleted.

Closed while planning:

- ~~Does Denrei already have an agent sessions table?~~ No (`database/migrations`, `src/models`).
- ~~How does the agent reach Denrei MCP as the agent, given a 1 h access token?~~ A stdio MCP bridge in the runner binary that reads a fresh token per request.
- ~~How does the server know the agent when hello has no `agent`?~~ From the token's Connection (`user_id` = agent).
- ~~What does a bad hello close with, given no new close code?~~ `-32602`, then `4422` at the hello deadline.
- ~~How do diff and the subscribe tail fit 256 KiB frames?~~ The frame cap becomes 4 MiB.
- ~~What does a permission question look like after a reconnect?~~ The same comment, through `asking_comment_id`.
- ~~How does the socket outlive a 1 h access token?~~ The tick checks the Connection by id.
- ~~Where does the login code live without a copy?~~ `denrei-client`.
- ~~A mention when the agent's latest session ended?~~ A new session (the spec's "@mention opens a session").
- ~~What becomes of runner-view task 1.1?~~ Kept; types to `denrei-client`, parser to the runner.
- ~~How does the runner print the agent's name after login?~~ `GET /api/me` with the new token (D19).
- ~~Where is "one runner per agent" enforced?~~ At consent and device decision (one live `denrei-runner` connection per agent), again in `issue_connection` under `lock_workspace`, in hello (one row per agent), in the database (N2), and in the registry (`RunnerKey` per agent, `4409`).
- ~~How do waiting sessions avoid a race with the runner connecting?~~ Delegation and dispatch both run under `lock_workspace`, and the registry state is set before the dispatch takes the lock.

Closed by the user (2026-12-08), each as recommended:

- ~~N1 `agent_sessions.state` gains `waiting`~~ and the partial index `(agent_id) where state = 'waiting'`. Accepted.
- ~~N2 `runners` unique key `(workspace_id, user_id)`~~. Accepted; the migration drops extra rows first (review finding 22).
- ~~N3 Every `session/end` removes the worktree and its branch~~. Accepted.
- ~~N4 `session/progress` = `{session_id, update}`~~ (P-2). Accepted.
- ~~N5 Failed-turn error code `-32603`~~ (P-1). Accepted.
- A Failed runner is treated like an offline one: delegations wait and mentions are refused ("Builder's runner failed. Restart it."). Listed so the user sees it, no answer needed.

Closed by the user (2026-12-08), raised by the review:

- ~~N6 A database constraint for one runner per agent (finding 4).~~ Accepted: no index; the locked re-check in `issue_connection` is enough.
- ~~N7 Close code `4429` and HTTP `429` (finding 8, P-3).~~ Approved, plus jitter: `4429` means "too many messages" only and the runner backs off; HTTP `429` at the upgrade backs off too; the runner cap is a hello `-32602` "too many runners in this workspace"; every reconnect and restart delay is jittered by `BACKOFF_JITTER` (AC-34).
- ~~N8 Method names (finding 13, P-4).~~ Changed: the crate is JSON-RPC plumbing only, and every method takes a name ACP never uses: `runner/hello`, `runner/state`, `session/state`, `session/progress` (was `session/update`), `session/ask` (was `session/permission`), `session/open` (was `session/new`), `session/send` (was `session/prompt`), `session/stop` (was `session/cancel`), `session/end` (was `session/close`), `session/subscribe`, `session/unsubscribe`, `session/diff`, each checked against ACP's list (D27). Payloads still mirror ACP where they carry ACP data. Task 0.1 only confirms that custom names route to our handlers.
- ~~N9 Who sets a project's repository URL (finding 15).~~ Rejected: any member who may edit the project, as today (D26). The Security note states the trust boundary; AC-35 checks only that the URL is saved and validated.
- ~~N10 Who creates agents, and how many (finding 16).~~ Accepted: people only (`403` for an agent's token), at most 50 per workspace (`422` past it).
- ~~N11 The browser fan-out moves to the session UI plan (finding 18).~~ Accepted.

## Self-consistency check (rerun 2026-12-08, after the review findings)

- Every method of the confirmed set appears once in "Protocol types" with the confirmed fields and no others, under the N8 names: `Hello` (`runner/hello`, no `agent`), `RunnerStateChanged` (`runner/state`), `SessionStateChanged`/`SessionUsage` (`session/state`, `model: String` until 0.2), `SessionProgress {session_id, update}` (`session/progress`, N4), `PermissionQuestion {session_id, title, choices: Vec<acp::PermissionOption>}`/`PermissionAnswer {choice}` (`session/ask`), `OpenSession` (`session/open`), `SendPrompt`/`PromptDone {stop_reason: acp::StopReason}` (`session/send`), `StopSession` (`session/stop`), `EndSession` (`session/end`), `Subscribe`/`Subscribed {updates}`, `Unsubscribe`, `DiffRequest`/`Diff`/`DiffFile`. No method name is in ACP's list (D27). The old names survive only where they quote a user decision (the decisions table, conflicts 11-12) or name an ACP call between the runner and the agent (ACP `session/new`, `session/load`, `session/prompt`, `session/cancel`, `session/update`, `session/request_permission`). Error codes in flows and ACs: `-32601`, `-32602`, `-32603`. Close codes: 1003, 1009, 1011, 4401, 4403, 4409, 4422, 4429, runner 1000; `4422` means "no hello in time" only; `4429` "too many messages" only and the runner backs off with jitter (N7); `STOP_CLOSE_CODES` in `link.rs` and the paragraph under "Protocol types" list the same six.
- New `-32602` messages are each in one Decided item, one flow or AC, and one task: "hello already received" (Decided, AC-6, 3.2), "too many runners in this workspace" (Decided, AC-6, 3.2, N7), "too many questions" (Decided, flow 9, AC-16, 3.4), "unknown session" (Decided, AC-20, 3.3). New `409`/`403`/`422`: answer after a failed send (Decided, AC-16, 3.4), a bad `repo_url` (`422`, API, AC-35, 3.1), an agent creating an agent and the 51st agent (API, AC-1, 3.1).
- Session reasons in flows and ACs are all in the reasons paragraph; `turn failed` carries no agent text anywhere (Decided, flow 15, AC-31, Logging). Runner-state reasons ("agent did not start", "agent crashed 5 times in 10 minutes") are in Decided and flow 15.
- Every constant in prose is in a code block: protocol `MAX_MESSAGE_BYTES`, `MAX_RUNNER_FRAME_BYTES`, `MAX_SUBSCRIBE_UPDATES` (now in Decided and the limits table), every limits row; server `PING_EVERY`, `HEARTBEAT_TIMEOUT`, `HELLO_TIMEOUT`, `MAX_SOCKETS_PER_CONNECTION`, `MAX_INBOUND_BYTES_PER_SECOND`, `REQUEST_TIMEOUT`, `DIFF_TIMEOUT`, `MAX_LISTED_SESSIONS`, `MAX_QUESTION_COMMENTS_PER_HOUR`, `MAX_MENTIONED_AGENTS`, `MAX_AGENTS_PER_WORKSPACE`; runner `RECONNECT_*`, `BACKOFF_RESET`, `PING_TIMEOUT`, `CLOSE_WAIT`, `OUTBOX`, `OUTBOUND_PER_SECOND`, `TOKEN_REFRESH_EVERY`, `STOP_STATUSES`, `BACKOFF_JITTER` (client `random`, used by the Link and the supervisor), `STOP_CLOSE_CODES`, `AGENT_START_TIMEOUT`, `AGENT_IDLE_STOP`, `RESTART_*`, `MAX_CRASHES`, `CRASH_WINDOW`, `MAX_QUEUED_PROMPTS`, `MAX_RUNNING_TURNS`, `CLOSE_CANCEL_WAIT`, `ACP_INBOX`, `FEED_BUFFER` (runner only, 1000; the server's 256 left with the fan-out), `COALESCE_WINDOW`, `GIT_CLONE_TIMEOUT`, `GIT_TIMEOUT`, `MAX_TRANSCRIPT_BYTES`, `TRANSCRIPT_KEEP_BYTES`, `RETENTION`, `INACTIVE_LIMIT`, `CLEANUP_EVERY`; login `LOGIN_WAIT`, `REFRESH_MARGIN_SECONDS`. Existing and unchanged: `MAX_MESSAGES_PER_SECOND` (50), `MAX_RUNNERS_PER_WORKSPACE` (200). `PROMPT_MEMORIES` (50) is the memories plan's (D21). Removed with the fan-out: `FEED_BACKLOG_BYTES`, the server `FEED_BUFFER`, `MAX_WATCHES_PER_SOCKET` (kept as words in "Later").
- Every type named in flows exists in code: `RunnerRegistry` (`register`, `unregister`, `state`, `reason`, `set_state`, `accepts_work`, `options`, `link`, `close`), `StateChange`, `RunnerKey`, `RunnerHandle`, `RunnerLink` (named by 0.1), `AgentState`, `AgentSession`, `AgentSessionState`, `SessionView`, `QuestionView`, `UsageView`, `OpenQuestions`/`OpenQuestion`, `StateBoard`/`OpenAsk`, `AgentStatus`, `AgentProfile`, `ConfigIds`, `SessionCommand`, `Turn`, `ProjectDir`, `SessionMeta` (with `branch`, `turn_running`, `usage`, `last_active_at`), `Command`, `Credential`, `Credentials`, login functions with `keys`, `generate_name`, `forwarded`, `remove_worktree`, `dispatch_waiting`, `require_mentioned_agents_online` (returns the agents to act on), `mentioned_user_ids`, `create_agent`. `SessionFeeds`, `Feed`, `FeedEvent` and the `/ws` frames appear only in "Later" and the Struck list. `AcpHandle`, `AcpEvent`, `RpcError`, `acp::*` are crate types named by 0.1.
- Every schema column is used: `waiting` and its index (flows 5, 6, 8, AC-10), `asking_comment_id` (flows 9, 14, AC-16), usage columns (AC-22), `runner_id` (display, set by dispatch and by each `session/state`, `set null` on delete, AC-27), `state_reason` (AC-9, AC-20, AC-21); `avatar_hue` (flow 1, AC-1); `granted_by` (flows 2, 4, 20, AC-4, AC-28); `repo_url` (flow 6, AC-11, AC-35). No column or index was added by the review; N6 was answered: none.
- Each AC maps to tasks: AC-1 3.1, 5.2, 7.1; AC-2 2.2, 3.1, 4.1, 5.3, 7.1; AC-3 3.1, 4.1, 5.3, 7.1; AC-4 3.1, 3.2, 5.3, 7.1; AC-5 3.1, 3.2; AC-6 3.2, 4.1; AC-7 2.1, 3.2, 4.1; AC-8 4.1, 7.1; AC-9 3.3; AC-10 3.3, 7.1; AC-11 4.3, 7.1; AC-12 2.1, 4.3, 4.4; AC-13 3.3; AC-14 3.3, 5.3, 7.1; AC-15 3.4, 7.1; AC-16 3.4; AC-17 4.5; AC-18 3.2, 4.5; AC-19 3.5, 4.3, 7.1; AC-20 3.3, 4.4, 7.1; AC-21 3.3, 4.4, 7.1; AC-22 2.1, 3.3, 4.4; AC-23 4.2, 7.1; AC-24 4.2; AC-25 4.4, 7.1; AC-26 4.3, 4.5; AC-27 3.2, 3.3; AC-28 3.2, 4.1, 7.1; AC-29 4.1, 4.6, 7.1; AC-30 5.1, 5.2, 5.4; AC-31 4.4; AC-32 5.1, 5.2, 5.3; AC-33 2.1, 4.1; AC-34 3.2, 4.1; AC-35 3.1, 5.3. Computed from the task lines; none unmapped.
- One task owns each file the review touched twice: `connect` and `tests/runner_socket.rs` are 3.2's only (3.1 no longer touches `connect`); the `FEATURES.md` line is 1.1's (✅ in 7.1); 4.6 no longer waits for 0.2 (D17 is read in source).
- Dependency rows referenced by number exist: D2 and D4 (task 0.1, N8), D8-D11 (task 0.2), D10 and D12 (protocol types), D13 (P-1), D14 (dispatch), D17 (MCP bridge), D18 (loopback), D19 (login), D20 (offline comment), D21 (memories, task 3.3), D22 (rotation), D23 (lock, task 2.2), D24 (device, task 3.1), D25 (N7), D26 (N9), D27 (N8, task 0.1).
- AC-11's clone path is checked live only (7.1); the unit test covers the worktree path and AC-12 the URL allowlist.

## Review record

- 2026-12-08: draft by an opus worker from the user's decisions and the approved method set; extended the same day with `runner-auth-decision`; rewritten the same day after the user's answers (`runner-enrollment-postponed`, `runner-one-per-agent`, `runner-catch-up`, `runner-round-2026-12-08b` to `e`): one runner per agent, waiting sessions, offline mentions refused, interrupted sessions catch up through MCP, ACP-shaped updates and choices, `runner/quota` and the session UI moved out, worktrees removed with their session. Architecture review: **not yet run** at that point.
- 2026-12-08: the user accepted N1-N5.
- 2026-12-08: independent architecture review, 30 findings (3 blockers, 15 major, 12 minor). Applied the same day by the planner (opus): 1 moot (facts table approved and built in dn-1ib.7; `memories_prompt` kept, task 3.3 depends on dn-1ib.7); 2 `delete_runner` works on a live runner and closes it `4401`; 3 `create_issue` with a delegate opens a session (AC-9); 4 locked re-check in `issue_connection` (index: N6); 5 refusal names the granter, granters see the connections they granted; 6 a failed send reverts to waiting; 7 Link refresh timer (AC-28); 8 N7; 9 usage kept in `SessionMeta`; 10 bad usage drops only the usage; 11 escaping, agent comments never parsed, 30 questions per agent per hour; 12 one FIFO on the runner, server buffering handed to the session UI plan (AC-17); 13 task 0.1 checks the names, fallback N8; 14 inbound ids by agent, `session/end` for unknown ids (AC-27); 15 N9; 16 N10; 17 mention parser (AC-13); 18 fan-out moved to the session UI plan (N11); 19 citations fixed (`src/http/mcp/`, JSON only, b3359f6); 20 N1-N5 closed; 21 AC-9 order, `FEED_BUFFER`, `MAX_SUBSCRIBE_UPDATES`, second hello fixed, `model` optional rejected (struck); 22 runner row dedupe; 23 `git init` rejected, exception stated (struck); 24 `401` retries and `spawn_blocking`; 25 temporary index, byte budget, 512 KiB frames; 26 close order, transcript trimmed; 27 fixed reasons; 28 `MAX_RUNNING_TURNS`, mention on a waiting session; 29 send before commit; 30 task ownership and the missing ACs (AC-6, AC-10, AC-20, AC-28, AC-29, AC-34). Open after it: N6-N11.
- 2026-12-08: the user answered N6-N11: N6, N10, N11 accepted; N7 approved with jitter on every back-off delay (`BACKOFF_JITTER`, AC-34); N8 changed to method names ACP never uses (`runner/hello`, `session/open`, `session/send`, `session/stop`, `session/end`, `session/progress`, `session/ask`; D27), with task 0.1 only confirming the routing; N9 rejected (any project editor sets `repo_url`; the Security note keeps the trust boundary; AC-35 rewritten). Applied by the planner; self-consistency check rerun.
