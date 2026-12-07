# Plan: agent runner (presence)

Status: approved by the user 2026-12-07: idea (runner pipes ACP, host speaks ACP, presence only, builds after dn-vn7), the `runners` schema, the runner crate dependencies and the binary name `denrei-runner`. No code yet.

## Goal

A developer runs one command on their machine. It starts a coding agent (Claude Code, Codex, Gemini and others that speak ACP) and connects it to a Denrei workspace. Members see that agent live in Denrei. When the runner or the agent stops, the agent shows red, with the reason and the time.

This epic proves the pipe and shows presence. It sends no work to the agent.

## User answers (2026-12-07)

- The runner is a dumb pipe. It spawns the agent over ACP (stdio) and forwards newline-delimited JSON-RPC lines both ways over one outbound WebSocket. The host is the ACP client. All ACP logic lives on the host.
- Scope is presence only. Acceptance: (1) the agent is spawned, (2) the agent is seen live in Denrei, (3) a disconnected runner or agent shows red. Sending work is the next epic.
- Builds after epic dn-vn7 (`docs/plans/agent-access.md`: agents as members of kind `agent`, tokens, keys). Tokens are general auth: they work on `/api`, `/mcp` and the runner connection.
- Runners carry labels so members can filter them, for example `os=macos`.

## Dependencies measured (2026-12-07)

ACP, from https://agentclientprotocol.com (measured: read today):

- `protocolVersion` is the integer `1`. The only defined transport is stdio, newline-delimited JSON-RPC. Custom transports are allowed if they keep the message format and lifecycle (https://agentclientprotocol.com/protocol/transports).
- The remote transport RFD (Streamable HTTP and WebSocket, one JSON-RPC message per text frame) is Active, not final (https://agentclientprotocol.com/rfds/streamable-http-websocket-transport). Our framing matches it: one JSON-RPC message per text frame. We do not claim to implement the RFD.
- Launch commands (registry: https://agentclientprotocol.com/overview/agents):
  - Claude Code: `npx -y @agentclientprotocol/claude-agent-acp` (0.115.1; the `@zed-industries` names are deprecated)
  - Codex: `npx -y @agentclientprotocol/codex-acp`
  - Gemini: `gemini --acp`
  - Copilot: `copilot --acp --stdio`
  - opencode: `opencode acp`
- Agent sign-in happens inside ACP: the agent advertises `authMethods`. Agent credentials (Claude login, API keys in the agent's environment) stay on the developer machine. The runner never sends them to Denrei. (measured)
- Rust crate `agent-client-protocol` 5.6.1 (Apache-2.0, features `stdio`, `process`) exists. We do not use it in this epic: one hand-written `initialize` call needs no crate. It comes with sessions in the next epic. (measured: crate docs)
- Whether every launch command above answers `initialize` with `protocolVersion: 1` and `agentInfo` is **assumed**, checked live in task 6.1 with Claude Code and Codex.

dn-vn7 facts this plan relies on (from `docs/plans/agent-access.md`, checked 2026-12-07):

- Token format `dr_<kind>_<connection_id>_<secret>`, kinds `at` (access, 1 h, invalid once any client refreshes), `rt` (refresh), `key` (API key; expiry 30, 90, 365 days or none) (lines ~113-125).
- An agent API key is made on the agent's page, with a scope (flow 5).
- A `read` token gets 403 on any `/api` request other than GET or HEAD. The browser socket stays session-only. A token's `resource` may be `<APP_URL>` or `<APP_URL>/mcp`.
- Not yet built: `users.kind`, `connections`, `Principal`, `McpAuth`, the stateless route group.

## Current state (checked 2026-12-07)

- The browser WebSocket is `/api/workspaces/{slug}/ws` (route `src/routes/web.rs:104` inside the `/api` group, prefix at `web.rs:73`; handler `src/http/handlers/live.rs`, axum `WebSocketUpgrade`). It requires an `Origin` equal to `APP_URL` (`live.rs:47`), caps client frames at 4096 bytes (`MAX_CLIENT_FRAME_BYTES`, `live.rs:21`; applied at `live.rs:55-56`), pings every 25 s and uses close codes 1000, 1011, 4401, 4403, 4429 (`live.rs:27-31`). Membership comes from `active_membership` (defined `src/http/handlers/workspaces.rs:116`).
- Fan-out is `src/hub.rs`: one tokio broadcast channel per workspace (`WORKSPACE_BUFFER` 256, `SOCKETS_PER_USER` 20). It is fed by Postgres `NOTIFY` from `record_change` (`src/sync.rs:27`), which bumps `workspaces.last_sync_id` and sends `Change { model, id, action }`. For an insert or update, the hub looks up the row in `load` (`src/hub.rs:191`), a closed `match` on the model name that returns `None` for an unknown model; a delta with no data is dropped by the browser. So a new model needs a `load` arm. Existing model names are plural table names (`"labels"`, `"issues"`, `"workspace_members"`).
- The browser side is `ui/src/lib/live/socket.ts` (backoff 500 ms to 30 s; it stops on 4403, and on 4401 it calls `onSessionEnded` and still reconnects) and `ui/src/lib/live/sync.ts` (applies deltas to TanStack queries by model name).
- Table primary keys are `id`; `<entity>_id` appears on foreign keys and in JSON views (`database/migrations/0001_01_01_000013_create_labels_tables.rs:6`). `workspace_members` has primary key `(workspace_id, user_id)` (`0001_01_01_000003_create_workspaces_table.rs:26`).
- Authorization for workspace actions: `actions::members::manager` (`src/actions/members.rs:103`) returns 404 for a non-member and applies `MemberPolicy::manage` (owner or admin). `lock_workspace` (`members.rs:111`) serializes writers of one workspace.
- `src/main.rs:8` runs `app::configure().run()`, which boots config, Postgres and migrations (`src/app.rs`). Console commands (`src/app.rs:50-51`, `src/console/serve.rs`) run inside that app. No machine without Postgres can run the server binary.
- `Cargo.toml` has no `[workspace]`; its `[lints.rust]` and `[lints.clippy]` tables apply to the root package only. The `justfile` recipes `check`, `lint` and `test` (lines ~80-91) run without `--workspace`. `tokio-tungstenite 0.29.0` is already in `Cargo.lock` (a dev-dependency for `tests/live.rs`, and axum's `ws` dependency).
- The agent marker is `Person` in `packages/kit/src/components/app/people.tsx:84`. `Pill` and `LabelPill` are in `packages/kit/src/components/app/pills.tsx`. The kit has no success token: only `--error` (`packages/kit/src/index.css:41`) and hue tokens such as `--hue-green-solid`.
- The prototype `../tasktracker/ui` has `PresenceLabel` (a dot and a word, `src/features/agents/parts.tsx:86`, type `AgentPresence = "online" | "idle" | "offline"` in `src/mock/agents.ts:16`) and a `runner` delivery kind (`parts.tsx:39`). It has no runner list.
- Settings nav is `ui/src/layouts/SettingsLayout.tsx:9-19` (group "Administration": Workspace, Members, API tokens). Routes live in `ui/src/routes/$workspace/settings/`.
- `docs/spec/agents-and-delegation.md:28` describes a different runner (see "Contradictions").

This plan adds: the `runners` table, a runner WebSocket endpoint, an in-memory registry of live runners, a `runners` arm in `hub::load`, a small `runner/` crate with its own binary, a presence label in the kit, and a Runners page in Settings.

## Glossary changes (to `GLOSSARY.md` before code)

- **Runner** (new): a program on a person's machine that starts one coding agent and relays its ACP messages to Denrei over one outbound connection. A runner is named, labeled, and belongs to one agent member of one workspace.
- **Runner label** (new): a `key=value` pair on a runner. The runner sends its machine's `os` and `arch` and any `--label key=value` flags. Members filter runners by label.

The **Agent** entry (dn-vn7) gains: "may run through a Runner".

## Architecture

```
 developer machine                                   Denrei host (one binary)
┌───────────────────────────────┐                   ┌─────────────────────────────────┐
│ coding agent  ◄─stdio─►  runner│ ══ wss, 1 socket ═►│ /runner/ws ─► RunnerRegistry    │
│ (npx … / gemini --acp)  (pipe) │  1 JSON-RPC / frame│   │ ACP initialize (host=client)│
└───────────────────────────────┘                   │   ├─► runners table (last state)│
                                                    │   └─► record_change ─► Hub ─► SPA│
                                                    └─────────────────────────────────┘
```

How the pieces connect:

- The runner opens the WebSocket first. Only after the upgrade succeeds does it start the agent.
- The runner reads one line from the agent's stdout and sends it as one text frame. It reads one text frame and writes it plus `\n` to the agent's stdin. It never parses a line.
- `/runner/ws` authenticates the key and counts the socket against the agent's socket cap. The socket task starts its ping loop and sends `initialize` as the first frame. Until `initialize` succeeds the connection is pending: it is in no map, evicts nobody, and has no row.
- A valid `initialize` reply starts one transaction: take `lock_workspace`, check the runner caps, upsert the row as `online`, register the connection in the registry (evicting an older connection for the same key), `record_change` with model `runners`. After commit the existing hub loads the row through the new `hub::load` arm and delivers the delta to open browsers.
- A socket close or a missed heartbeat runs the disconnect transaction, which takes the same `lock_workspace` first. Both transitions of one workspace are serialized, so an old connection's disconnect can never overwrite a newer connection's online state.
- The registry is the truth for "online now". The row is the last known state, so red and filters survive a host restart.

### Decided

- **A separate small crate, `runner/`, in a Cargo workspace.** Reason: the server binary boots Laravel Rust, config and Postgres before any command runs (`src/main.rs:8`); a developer machine has none of that. The binary is `denrei-runner`. Task 3.1 moves the root lints to `[workspace.lints]` (both crates use `lints.workspace = true`) and adds `--workspace` to the `check`, `lint` and `test` recipes so `just verify` covers the runner.
- **The runner signs in with an agent API key (`dr_key_…`), nothing else.** Reason: an access token (`dr_at_…`) lasts 1 h and dies the moment any client refreshes the Connection, so a runner holding one would die within an hour. A key is long-lived, has a chosen expiry (or none), and needs no refresh code in the runner. The host accepts only `dr_key_` on `/runner/ws`; `dr_at_` and `dr_rt_` get `403` "use an agent API key". The key must be an agent key with `write` scope. Reading and refreshing dn-vn7's `credentials.json` (so a device-flow login could run a runner) is deferred (see "Not building now").
- **One runner is one agent process.** The runner starts the agent, forwards, and exits when the agent exits. To run two agents, start two runners with different `--name`.
- **A new connection for the same runner replaces the old one, after it proves itself.** The old socket gets close `4409` only when the newcomer's `initialize` succeeds, so a broken newcomer cannot kill a healthy runner. The old runner stops and does not retry.
- **A lost socket kills the agent; a reconnect starts a fresh one.** ACP allows `initialize` once per process. In this epic an agent holds no state worth keeping. The next epic revisits this when sessions exist.
- **The agent's stderr goes to the developer's terminal.** It is never sent to Denrei.
- **The host never forwards agent JSON-RPC to a browser.** See "The runner connection" for what it does with each message.
- **Heartbeat:** the host's ping loop starts at upgrade and runs while `initialize` is pending. It pings every `ping_every` (15 s). Any inbound message or pong resets a `timeout` (30 s) watchdog; on expiry the host closes with reason "heartbeat timed out". The runner closes and reconnects if it sees no ping for 30 s. The timings live in `RunnerConfig` so tests can shrink them.
- **Reconnect backoff in the runner:** 1 s, doubling to 30 s; the delay resets after the socket stayed up 60 s. No jitter: one runner per machine makes a herd unlikely.
- **Revocation is found by polling, not by hooks.** On every ping tick the socket task re-checks its Connection with dn-vn7's token check (not revoked, not expired, acting member and approver still members). If invalid, it closes `4401`. Cost: one indexed query per runner every 15 s; the check also keeps `last_used_at` current as dn-vn7 specifies. A push from the revoke paths would couple this plan to three dn-vn7 code paths for a 15 s gain.
- **The label filter is client-side in this epic.** The list is bounded (`MAX_RUNNERS_PER_WORKSPACE` 200) and live sync already sends whole rows to the browser. A server filter and a GIN index on `labels` come when lists outgrow that.
- **Presence of an agent is derived:** an agent is online if any of its runners is online; it shows nothing if it has no runner.
- **Runner names are set by `--name` only** (required; no default, since std has no hostname call). No rename in the UI: the name is the runner's identity.
- **Deleting a runner stays in this epic.** Without it, rows of dead laptops pile up and use the per-agent cap.
- **Single host process.** The registry lives in one process's memory (dev and prod run one instance on Uncloud). Ceiling: a second instance needs the registry in Postgres. A startup sweep (flow 5) keeps one instance correct.

## Schema (PROPOSAL: needs the user's approval before any migration)

```text
runners
  id uuid pk                                                 -- v7
  workspace_id uuid not null
  user_id uuid not null                                      -- the agent member it runs as
  name text not null check (char_length(name) between 1 and 64)
  labels jsonb not null default '{}' check (jsonb_typeof(labels) = 'object')
  agent_info jsonb null check (agent_info is null or jsonb_typeof(agent_info) = 'object')
  status text not null check (status in ('online','disconnected'))
  status_reason text null check (char_length(status_reason) <= 123)
  status_changed_at timestamptz not null
  check (status = 'disconnected' or status_reason is null)
  unique (workspace_id, user_id, name)
  foreign key (workspace_id, user_id) references workspace_members (workspace_id, user_id) on delete cascade
```

Why each column exists:

- `status` answers "online now?". `status_changed_at` answers "since when red?". `status_reason` answers "why?" (at most 123, the size of a WebSocket close reason).
- `labels` answers "filter by label" (stored as a `{key: value}` object). `agent_info` shows which agent runs ("Claude Code 0.115.1") and proves it was spawned.
- The composite foreign key keeps a runner tied to a real membership of its workspace and removes it if the membership row is deleted (a removed member only gets `removed_at`, so flow 6 deletes the row itself).
- `unique (workspace_id, user_id, name)` is the runner's identity and makes a reconnect an upsert. Its index also serves the workspace list.
- No `connection_id`: the live socket holds its Connection in memory and re-checks it each ping; nothing reads it from the table.
- No `last_seen_at`: the heartbeat lives in memory. Writing it would put a database write on every ping for no question the UI asks.
- No `created_at`: no screen or rule reads it.
- No GIN index and no partial index on `status`: the table holds at most 200 rows per workspace, so the filter and the startup sweep scan it. Add `CREATE INDEX ... USING gin (labels jsonb_path_ops)` when the filter moves to the server.

Rust model and view:

```rust
#[model]
pub struct Runner {
    #[key]
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub user_id: Uuid,
    pub name: String,
    pub labels: Value,
    pub agent_info: Option<Value>,
    pub status: String,
    pub status_reason: Option<String>,
    pub status_changed_at: Timestamp,
}

#[derive(Serialize)]
pub struct RunnerView {
    runner_id: Uuid,
    name: String,
    agent_user_id: Uuid,
    agent_name: String,
    labels: BTreeMap<String, String>,
    agent_info: Option<AgentInfo>,
    status: &'static str,
    status_reason: Option<String>,
    status_changed_at: Timestamp,
}

#[derive(Serialize, Deserialize)]
pub struct AgentInfo {
    name: String,
    title: Option<String>,
    version: Option<String>,
}
```

`runner_id` in the view is `Runner.id`. `status` is `"online"` or `"disconnected"`; the table check allows exactly those. There is no policy type: delete uses `actions::members::manager` (owner or admin).

Host-side types (no table):

```rust
const PING_EVERY: Duration = Duration::from_secs(15);
const HEARTBEAT_TIMEOUT: Duration = Duration::from_secs(30);
const INITIALIZE_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_RUNNER_FRAME_BYTES: usize = 256 * 1024;
const MAX_MESSAGES_PER_SECOND: u32 = 50;
const MAX_SOCKETS_PER_AGENT: usize = 20;
const MAX_RUNNERS_PER_AGENT: i64 = 20;
const MAX_RUNNERS_PER_WORKSPACE: i64 = 200;
const MAX_LABELS: usize = 16;
const MAX_HELLO_BYTES: usize = 2048;
const MAX_CLOSE_REASON_BYTES: usize = 123;
const MAX_INFO_CHARS: usize = 100;
const MAX_RESPONSE_ID_BYTES: usize = 128;

struct RunnerConfig {
    ping_every: Duration,
    heartbeat_timeout: Duration,
    initialize_timeout: Duration,
}

struct RunnerKey { workspace_id: Uuid, user_id: Uuid, name: String }

struct RunnerHandle {
    generation: u64,
    close: mpsc::Sender<Close>,
}

struct RunnerRegistry {
    active: Mutex<HashMap<RunnerKey, RunnerHandle>>,
    sockets: Mutex<HashMap<Uuid, usize>>,
}

#[derive(Deserialize)]
struct RunnerHello {
    name: String,
    labels: Vec<String>,
}
```

`RunnerConfig` has the production values above as its default; tests build it with milliseconds. `INITIALIZE_TIMEOUT` is 60 s because `npx -y` may download the agent on the first run. The registry is a singleton like `Hub` (`src/hub.rs`). `sockets` counts pending and active sockets per agent, like `SOCKETS_PER_USER`. `generation` comes from a counter and is assigned when a connection registers.

## The runner connection

`GET /runner/ws`, mounted by dn-vn7's stateless route setup but with no CORS layer: a browser must not be able to use it. `runner` joins `RESERVED_SLUGS` (`src/http/handlers/workspaces.rs:31-48`).

Upgrade request:

```
GET /runner/ws HTTP/1.1
Authorization: Bearer dr_key_…                 (never in the URL)
Denrei-Runner: <base64url of {"name":"laptop","labels":["os=macos","arch=arm64","team=infra"]}>
```

Checks, in order, all before the upgrade (a failure is an HTTP status):

1. An `Origin` header: `403`. Runners are not browsers.
2. No token or a bad one: `401` with `WWW-Authenticate: Bearer resource_metadata=…` (dn-vn7's `McpAuth` rule).
3. A token that is not `dr_key_`, does not act as an agent, or has `read` scope: `403`.
4. The hello: more than one `Denrei-Runner` header, more than `MAX_HELLO_BYTES` raw bytes, not base64url JSON, a bad name or label, a repeated label key, more than `MAX_LABELS` labels: `400`.
5. The agent already holds `MAX_SOCKETS_PER_AGENT` sockets, pending and active: `429`. The row caps are checked again, under the workspace lock, when the connection registers (a violation closes `4429`).

Validation of the hello:

- `name`: 1 to 64 chars, `^[A-Za-z0-9][A-Za-z0-9_.-]*$`.
- A label is the string `key=value`. Key: `^[a-z][a-z0-9_.-]{0,31}$`. Value: 1 to 64 chars, `^[A-Za-z0-9_.@/:+-]+$`. Keys are unique; the host rejects a repeat. They become the `labels` object.
- The runner sets `os` and `arch` itself and refuses a user label with those keys at startup. The host does not enforce it: the sender is already an authenticated member. The regexes are the security boundary, and labels are rendered as text only.

Messages (every inbound message counts, control frames included, against a one-second sliding window of `MAX_MESSAGES_PER_SECOND`; over it closes `4429`):

- Text frames only; a binary frame closes `1003`. One JSON-RPC message per frame. A frame over `MAX_RUNNER_FRAME_BYTES` closes `1009` (axum `max_message_size` and `max_frame_size`, as `live.rs:55-56` does for the browser socket).
- Before and after the `initialize` reply, the host parses each text frame as JSON. A frame that is not a JSON object with `"jsonrpc": "2.0"` (non-JSON noise from `npx`, a batch array) is dropped. An object with a `method` and an `id` (a request from the agent) gets the error `-32601` back, but only if `id` is a number or a string of at most `MAX_RESPONSE_ID_BYTES`; otherwise it is dropped. An object with a `method` and no `id` (a notification) is dropped. Nothing else reaches a log, a query or a browser.

The first frame the host sends is `initialize`:

```json
{ "jsonrpc": "2.0", "id": 1, "method": "initialize",
  "params": { "protocolVersion": 1,
              "clientCapabilities": { "fs": { "readTextFile": false, "writeTextFile": false }, "terminal": false },
              "clientInfo": { "name": "denrei", "title": "Denrei", "version": "<crate version>" } } }
```

The host waits up to `initialize_timeout` for the object with `id` 1. It must be a result with `protocolVersion == 1`. `result.agentInfo` is optional: if present, `name` is required and `title` and `version` are optional; each is read as a string, capped at `MAX_INFO_CHARS` chars, and discarded (the whole `agentInfo` becomes `null`) if any field has a control character, NUL included. A missing or invalid `agentInfo` still counts as spawned. An error reply, a different `protocolVersion`, or no reply closes `4422` with the reason "agent did not initialize" or "unsupported protocol version N".

Stored reasons: a reason is at most `MAX_CLOSE_REASON_BYTES`. Host-made reasons are "heartbeat timed out", "connection lost", "token revoked or expired", "replaced by a new connection", "host restarted", "too many runners". A reason that comes from the runner's close frame is matched against three fixed forms, `runner stopped`, `agent exited (code N)` and `agent killed by signal`; anything else is stored as "runner closed". A runner cannot make the host show a host-made reason.

Close codes and what the runner does:

| Where | Code or status | Meaning | Runner does |
|---|---|---|---|
| Upgrade | `400`, `401`, `403`, `429` | bad hello, bad or missing key, wrong kind or scope, too many sockets | stop, print the status and the response text |
| Upgrade | other status, or no connection | host down or error | reconnect with backoff |
| Host close | `1011` | server error | reconnect with backoff |
| Host close | `4401` | key revoked or expired | stop, print "create a new agent key" |
| Host close | `4409` | replaced by a newer connection | stop |
| Host close | `4422` | agent failed `initialize` | stop, print the reason |
| Host close | `4429` | too many messages, or runner cap reached | stop |
| Host close | `1003`, `1009` | binary frame, oversized frame | stop |
| None | TCP drop, ping timeout | network, laptop sleep, host restart | reconnect with backoff |

The host sends no close on shutdown: a stopped process drops the TCP connection, which the runner treats as a network drop.

## The runner binary

```
denrei-runner --url <APP_URL> --name <name> [--label key=value]... -- <agent command> [args]...
```

```rust
struct Options {
    url: Url,
    name: String,
    labels: BTreeMap<String, String>,
    agent_command: Vec<String>,
}

const RECONNECT_FIRST_DELAY: Duration = Duration::from_secs(1);
const RECONNECT_MAX_DELAY: Duration = Duration::from_secs(30);
const BACKOFF_RESET: Duration = Duration::from_secs(60);
const PING_TIMEOUT: Duration = Duration::from_secs(30);
const CLOSE_WAIT: Duration = Duration::from_secs(1);
const MAX_LINE_BYTES: usize = 256 * 1024;
```

- The key is read from the environment variable `DENREI_TOKEN`, never from a flag (flags show in `ps`). Example: `DENREI_TOKEN=dr_key_… denrei-runner --url https://denrei.dev --name my-laptop -- npx -y @agentclientprotocol/claude-agent-acp`.
- `--url https://host` connects to `wss://host/runner/ws`. Plain `http://` is accepted only for a loopback host (local dev); otherwise the runner refuses to start, so the key never crosses a clear connection.
- `--name` is required. `os` and `arch` come from `std::env::consts`.
- On each attempt it opens the WebSocket first. Only after the `101` upgrade does it start the agent with `tokio::process::Command`, piped stdin and stdout, inherited stderr, `kill_on_drop(true)`. A rejected attempt (bad key, host down) starts no agent. If the command cannot be spawned, the runner closes the socket and exits with an error.
- It prints "connected to <host>" after the upgrade. Whether the agent initialized is shown in Denrei, not in the runner, because the runner never parses messages.
- One task copies agent stdout lines to text frames. It reads with a bounded reader (`take(MAX_LINE_BYTES + 1)` then `read_until(b'\n')`); a line with no newline within `MAX_LINE_BYTES` stops the agent. One task copies text frames to agent stdin. One task answers pings and watches `PING_TIMEOUT`.
- The agent runs with the runner's own environment and working directory. The runner sends nothing about them.
- Ctrl-C: kill the agent, send close `1000` "runner stopped", wait up to `CLOSE_WAIT` for the host's close, exit 0.
- Agent exit: send close `1000` with "agent exited (code N)" (or "agent killed by signal"), wait up to `CLOSE_WAIT`, then exit with the agent's code, or `128 + signal` when a signal ended it.

### New dependencies (each needs the user's approval; hard stop)

All are for the `runner/` crate only. Versions are the ones already in `Cargo.lock`; task 3.1 confirms the current release before approval is used.

| Crate | Version | Why | Alternative |
|---|---|---|---|
| `tokio-tungstenite` | 0.29.0 (in the lock: axum's `ws` dependency and a dev-dependency) | WebSocket client over TLS (needs one rustls feature; the exact name is checked at task 3.1) | `async-tungstenite`: a second WebSocket stack |
| `futures-util` | in the lock | `StreamExt` and `SinkExt` on the WebSocket stream | none |
| `url` | in the lock | parse `--url`, loopback check | split the string by hand |
| `clap` | in the lock via laravel-rust (version checked at 3.1) | `--url`, repeated `--label`, `--` agent command | hand parse `std::env::args`: about 40 lines, worse errors and `--help` |
| `tokio`, `serde`, `serde_json`, `base64` | in the lock (`base64`: checked at 3.1; if absent, the header is percent-encoded JSON) | process, timers, signals; JSON; the header | none |

No hostname crate (the name is required) and no random crate (no jitter). The root package gets no new dependency. `agent-client-protocol` stays out until sessions.

## Flows

1. **First connect.**
   1. An admin has made an agent "Builder" and an agent API key with write scope (dn-vn7).
   2. The person runs `DENREI_TOKEN=dr_key_… denrei-runner --url … --name laptop --label team=infra -- <agent command>`.
   3. The runner opens the WebSocket with the key and the hello header. The host checks 1 to 5, upgrades, starts its ping loop and sends `initialize`. The runner prints "connected to <host>" and starts the agent.
   4. The runner relays `initialize` to the agent, and the agent's reply back.
   5. The host validates the reply. In one transaction (workspace lock, row caps, upsert with `status online`, `agent_info`, `status_reason null`, `status_changed_at now()`, register in the registry, `record_change`) the runner becomes online.
   6. Open Runners pages update with no reload.
2. **Heartbeat.** Every `ping_every` the host pings and re-checks the Connection. Any inbound message or pong resets the watchdog. The message-rate window is separate and rolls every second.
3. **Reconnect.** The socket drops (network, laptop sleep, proxy restart). Host side: the close or the watchdog ends the task; the disconnect transaction takes the workspace lock, finds its own `generation` still registered, removes it, and sets the row `disconnected` with "connection lost" or "heartbeat timed out". Runner side: it kills the agent, waits with backoff, reconnects (flow 1 from step 3, which starts a fresh agent). The row becomes online again, same `id`.
4. **Agent exits.** The agent process ends (crash, `/quit`, bad launch command). The runner closes `1000` with "agent exited (code N)", waits up to `CLOSE_WAIT`, and exits with that code (`128 + signal` if a signal ended it). The host stores the reason and the row is red. A runner whose agent fails before `initialize` completes never creates a row on first connect; its reason is printed in the developer's terminal. On an existing row, the reason is stored, if no newer connection is registered.
5. **Host restart.** Sockets drop. At start, before accepting connections, the host runs one transaction: `UPDATE runners SET status = 'disconnected', status_reason = 'host restarted', status_changed_at = now() WHERE status = 'online' RETURNING id, workspace_id`, then one `record_change` per workspace with all its runner ids (in `serve.rs`, beside `hub.start()`). Runners reconnect with backoff (flow 3) and turn their rows green.
6. **Key revoked or expired, or the agent removed.** Within 15 s the ping tick finds the Connection invalid and closes `4401`. The disconnect transaction then checks the agent's membership. If the agent is still a member, the row becomes `disconnected` with "token revoked or expired". If the agent was removed, the host deletes the row and records a `Delete` change, so open tabs drop it. The runner stops and prints "create a new agent key". It does not retry.
7. **Duplicate runner.** A second runner starts with the same name and agent. It stays pending until its `initialize` succeeds. Then, inside the registration transaction, the host registers the new connection with a higher `generation` and sends the old task close `4409`. The old task's disconnect takes the workspace lock, sees a different `generation` in the registry, and writes nothing, so the row never flickers. The old runner stops. If the newcomer fails `initialize`, the old runner is untouched.
8. **Runner stopped by hand.** Ctrl-C: close `1000` "runner stopped"; the row is red with that reason.
9. **A member views runners.** Settings, Runners. `GET /api/workspaces/{slug}/runners` returns every runner of active agent members. Live sync keeps it fresh. The filter runs in the browser.
10. **An admin deletes a runner.** Delete on a disconnected row calls `DELETE /api/workspaces/{slug}/runners/{runner_id}`. The handler runs `actions::members::manager`, then in one transaction takes `lock_workspace`, runs `DELETE … WHERE id AND workspace_id AND status = 'disconnected'` and `record_change` (`Delete`). Zero rows deleted for an online runner returns `409`. A runner that reconnects later creates a new row.

## API

| Method and path | Who | Result |
|---|---|---|
| `GET /runner/ws` | agent API key (`dr_key_`), write scope | WebSocket |
| `GET /api/workspaces/{slug}/runners` | any active member (session, or a token of any scope, per dn-vn7's `/api` rule) | `RunnerView[]`, ordered by `name` then `id`; no limit needed because a workspace holds at most `MAX_RUNNERS_PER_WORKSPACE` rows |
| `DELETE /api/workspaces/{slug}/runners/{runner_id}` | owner or admin (`manager`); a read token is refused by dn-vn7's `/api` rule | `200 { sync_id }` (as the invitations handlers return it); `409` if online; `404` for a non-member or a runner of another workspace |

Every query filters by `workspace_id` taken from the membership check, never from the request body. The list joins `users` and `workspace_members` in one query: no N+1, and runners of removed agents are left out.

The live model is `runners`. `hub::load("runners", id, workspace_id)` returns the `RunnerView` for that row, or `None` if the row is gone or its agent is no longer a member.

## UI

Placement: **Settings, group "Administration", item "Runners"**, after Members and next to dn-vn7's Agents and API key pages (`SettingsLayout.tsx:9-19`). Route `ui/src/routes/$workspace/settings/runners.tsx`, feature `ui/src/features/settings/runners/`. It follows the existing settings pages (Members). The nav item copies the shape of its neighbors in `settingsGroups`.

Library first, then the page (AGENTS.md "Excellent UI"):

| Piece | Where | Port from |
|---|---|---|
| `PresenceLabel`: dot, shape and word ("Online", "Disconnected"), optional "since" text | `packages/kit/src/components/app/presence.tsx` + a story per state | prototype `PresenceLabel`, `src/features/agents/parts.tsx:86` (drop `idle` and `paused`: two states) |
| `RunnerRow`, `RunnersList`, `LabelFilter`, empty and error states | `ui/src/features/settings/runners/` | `member-rows.tsx` layout of the Members page; label pills from `pills.tsx` |
| Page | `Runners.page.stories.tsx`, MSW mocked | `Members.page.stories.tsx` |

`Person` is not changed: no dot is added to the avatar (it already has the brand dot and the badge slot, and two 8 px dots would differ by color alone). Presence appears as a `PresenceLabel` beside the agent's name in the places that list agents by name: the delegate picker and the agents list from dn-vn7. Assignee pickers list people only, so they do not change. The label comes from one hook `useAgentPresence(workspace)` over the runners query: online if any runner of that agent is online, disconnected if it has runners and none is online, nothing if it has none. The hook is only mounted by those surfaces, so other pages do not subscribe.

Before building the kit piece, the builder reads `docs/ui/components/porting.md` and the `port-component` skill, ports `PresenceLabel` from the prototype, and screenshots at 375 and 1280, light and dark. The prototype has no runner list: the list is composed from library parts.

Color (`docs/ui/design/color-and-theming.md` §3.3: red and green only for errors and success): the kit has no success token, so Online uses the existing `--hue-green-solid` and Disconnected uses `--error`. Online is a filled circle plus the word "Online". Disconnected is a hollow circle plus the word "Disconnected" and the time. Shape and word carry the meaning; color only adds speed.

Row content: the agent line is `<agent name> · <agent_info.title ?? agent_info.name> <version>`; it is just the agent name when `agent_info` is null and omits the version when it has none.

### Mockup, 1280 px

```
┌ Settings ─────────┬────────────────────────────────────────────────────────────────────┐
│ Personal          │  Runners                                                            │
│  Profile          │  Coding agents running on your machines.                            │
│ Issues            │                                                                     │
│  Labels           │  Filter by label  [ os=macos ▾ ] [ team=infra ▾ ]   Clear           │
│ Administration    │ ─────────────────────────────────────────────────────────────────── │
│  Workspace        │  laptop            (A) Builder · Claude Code 0.115.1                │
│  Members          │  [os=macos] [arch=arm64] [team=infra]            ● Online           │
│  Agents           │ ─────────────────────────────────────────────────────────────────── │
│ ▌Runners          │  ci-box-3          (A) Reviewer · Codex 1.4.0                       │
│  API keys         │  [os=linux] [arch=x86_64]   ○ Disconnected 12 min ago               │
│  Connections      │                              agent exited (code 1)         [Delete] │
└───────────────────┴────────────────────────────────────────────────────────────────────┘
```

The nav order of Agents, API keys and Connections follows dn-vn7's pages; the exact list is whatever dn-vn7 ships.

### Mockup, 375 px

```
┌──────────────────────────┐
│ ☰  Runners               │
│ Filter [ os=macos ▾ ]    │
│ ──────────────────────── │
│ laptop                   │
│ (A) Builder              │
│ Claude Code 0.115.1      │
│ [os=macos] [arch=arm64]  │
│ [team=infra]             │
│ ● Online                 │
│ ──────────────────────── │
│ ci-box-3                 │
│ (A) Reviewer · Codex     │
│ [os=linux] [arch=x86_64] │
│ ○ Disconnected 12 min ago│
│ agent exited (code 1)    │
│ [Delete]                 │
└──────────────────────────┘
```

States (each has a story): loading (skeleton rows), empty, empty after filter ("No runners match" and Clear), list, one online, one disconnected with reason, null `agent_info`, long name and long label values (truncate with ellipsis, full text in the tooltip; labels wrap to more lines), error with Retry, delete confirm dialog beside the row story, and a non-admin (no Delete).

Empty state, exact text:

```
No runners yet
Create an agent key in Settings, then start a runner on your machine.

  DENREI_TOKEN=dr_key_… denrei-runner --url https://denrei.dev --name my-laptop \
    -- npx -y @agentclientprotocol/claude-agent-acp

[Copy command]
```

`--url` is filled with the host's `APP_URL`. No counters anywhere: headings, filters and the list show no totals.

## Security

- **Key on the wire:** `Authorization: Bearer` only, never in the URL or query. The runner refuses a non-`wss` URL unless the host is loopback. Hello metadata is not secret and is sent in a header.
- **Only agent keys connect:** `dr_at_` and `dr_rt_` are refused, so a refresh token or a short-lived token is never accepted by this endpoint.
- **No browsers:** any `Origin` header on `/runner/ws` is `403` (the opposite of `live.rs:47`, which requires one), and the endpoint has no CORS layer.
- **Caps:** frame 256 KiB, 50 messages per second (control frames included), hello 2 KB, 16 labels, 20 sockets and 20 runners per agent, 200 runners per workspace, `initialize_timeout`. The socket cap counts pending connections, so a flood of nameless connections cannot grow without bound.
- **Hostile text:** labels, name, `agentInfo` and the exit reason come from the runner. They are validated or capped, stored as data, and rendered as text by React. `agentInfo` is read field by field (`name`, `title`, `version`, each at most `MAX_INFO_CHARS`, no control characters, so no NUL reaches the database). Agent JSON-RPC is parsed only to find the `initialize` reply and to answer or drop requests; nothing from it reaches a log line unescaped or a query.
- **Nothing forwarded to browsers:** the live delta carries `RunnerView` fields only. No agent JSON-RPC reaches the SPA in this epic.
- **Workspace scoping:** the workspace comes from the key's Connection, never from the request. Every runner query has `workspace_id`. A key for workspace A cannot create or see runners of B; a member of B asking for A's runner gets `404`.
- **Policy:** viewing needs an active membership. Delete needs owner or admin (`MemberPolicy::manage`) and a disconnected runner. Connecting needs a write `dr_key_` that acts as an agent member.
- **The agent can do anything the developer account can.** That is by design (their agent on their machine). Presence exposes names and labels, never the working directory or the environment.
- **Agent credentials** stay on the developer machine; the runner sends none.

## Acceptance criteria

```
AC-1  As a developer, I want to start an agent from one command, so that Denrei can reach it.
      GIVEN a write agent key for Builder WHEN I run `denrei-runner … -- <agent command>` THEN the
      runner prints "connected to <host>", the host sends `initialize` (protocolVersion 1) through the
      pipe, the agent replies, and the Runners page shows the runner "Online" with the agent name.
      Verify by: Rust test with a fake agent process (a script that answers initialize); live check.
AC-2  As a member, I want to see the agent live, so that I know it is reachable.
      GIVEN a Runners page is open WHEN a runner finishes initialize THEN a row shows "Online", the
      agent name and "<title or name> <version>" without reload, and the delegate picker shows
      "Online" beside the agent. The browser socket receives a `delta` frame for model `runners`
      carrying the `RunnerView` on connect and on disconnect.
      Verify by: Rust live-socket test (mirrors tests/live.rs), story, live check.
AC-3  As a member, I want a lost runner to show red, so that I do not delegate to a dead agent.
      GIVEN an online runner WHEN its socket closes, or the heartbeat timeout passes with no message,
      THEN the row is "Disconnected" with the time and a reason ("connection lost" or "heartbeat
      timed out"), and the agent's label reads "Disconnected".
      Verify by: Rust test with `RunnerConfig` set to milliseconds; live check (kill the runner).
AC-4  As a member, I want to know why the agent stopped.
      GIVEN a running runner WHEN the agent exits with code 3 THEN the runner exits with 3 (or
      128 + signal), and the row is red with "agent exited (code 3)". A reason not in the three
      allowed forms is stored as "runner closed".
      Verify by: Rust test with a fake agent; runner unit test of the exit code.
AC-5  As a developer, I want my runner to survive a network blip.
      GIVEN a connected runner WHEN the socket drops THEN the runner starts a fresh agent after
      reconnecting with backoff (1 s, 2 s … 30 s), and the same row turns green; the backoff resets
      after 60 s of uptime. A rejected attempt (bad key, host down) starts no agent.
      Verify by: runner unit test of the backoff and attempt order; Rust test of the upsert; live check.
AC-6  As an operator, I want a host restart to show the truth.
      GIVEN online runners in two workspaces WHEN the host restarts THEN every row first reads
      "Disconnected: host restarted" (one `record_change` per workspace), then each turns green as its
      runner reconnects.
      Verify by: Rust test of the startup sweep; live check on dev with `just deploy-dev`.
AC-7  Error: GIVEN a revoked or expired key, or a removed approving member, WHEN the ping tick runs
      THEN the socket closes 4401, the row reads "token revoked or expired", and the runner stops and
      does not retry. GIVEN the agent was removed THEN the row is deleted instead and open pages drop
      it. An upgrade with a bad key is 401.
      Verify by: Rust test.
AC-8  Error: GIVEN an access token, a refresh token, a key that acts as a person, or a read-only key
      WHEN it connects THEN 403 and no row is created; the runner stops.
      Verify by: Rust test.
AC-9  Error: duplicate runner. GIVEN runner "laptop" online WHEN a second "laptop" of the same agent
      connects and initializes THEN the first gets 4409 and stops, the row stays online with no red
      flicker, and there is one row. GIVEN the second fails initialize THEN the first stays online.
      GIVEN the old connection's disconnect commits after the new one's online THEN the row stays online.
      Verify by: Rust test (ordering forced with the workspace lock).
AC-10 Error: bad input before the upgrade. A browser `Origin` (403), a hello over 2 KB, two hello
      headers, a bad name, a bad or repeated label key, a bad value, more than 16 labels (400), the
      21st socket of one agent (429) → refused, nothing stored, the runner stops.
      Verify by: Rust test per case.
AC-11 Error: bad frames. A binary frame (1003), a frame over 256 KiB (1009), more than 50 messages in
      a second including pings (4429) → the socket closes with that code and the runner stops. Before
      `initialize` nothing is stored; after it the row becomes disconnected.
      Verify by: Rust test per case.
AC-12 Error: the agent never answers `initialize` (60 s), answers an error, or answers
      protocolVersion 2 THEN the socket closes 4422 with the matching reason and the runner stops. No
      row is created for a new runner; an existing row gets that reason and stays red. A missing or
      invalid `agentInfo` (a field with a control character) still counts as spawned, with
      `agent_info` null.
      Verify by: Rust test with a fake agent.
AC-13 Error: pre-reply and agent messages. Non-JSON lines, batch arrays and notifications are
      dropped; a request with a numeric or short string `id` gets `-32601`; one with an `id` over
      128 bytes is dropped; nothing is forwarded and no change other than `runners` is published.
      Verify by: Rust test.
AC-14 As a member, I want to filter runners by label.
      GIVEN runners with `os=macos` and `os=linux` WHEN I pick `os=macos` THEN only macOS runners
      show; two picked labels both must match; Clear shows all; no match shows "No runners match".
      Verify by: story with play function.
AC-15 As an admin, I want to delete a dead runner.
      GIVEN a disconnected runner WHEN an admin deletes it THEN it disappears for everyone live and
      the call returns `{ sync_id }`. An online runner → 409, also when it reconnects while the
      delete is in flight. A non-admin → 403 and no Delete button. A removed agent's runners are not
      listed.
      Verify by: Rust test, story.
AC-16 Isolation: a runner of workspace A never appears in workspace B's list or deltas, and a member
      of B who asks to delete A's runner gets 404.
      Verify by: Rust test.
AC-17 The Runners page and presence label show every state at 375 and 1280, light and dark, with no
      axe violations; presence is never color alone; no counters.
      Verify by: stories, `just verify`, screenshots.
AC-18 The runner refuses `--url http://example.com` (non-loopback) and does not start the agent; it
      accepts `http://localhost:8040`. A line with no newline over 256 KiB from the agent stops the
      agent.
      Verify by: runner unit tests.
AC-19 `just verify` compiles, lints and tests both crates, and the runner crate obeys the root lints.
      Verify by: `just verify`.
```

## Phases and tasks

1. **Schema** (blocks everything)
   - 1.1 The user approves the `runners` table above; add Runner and Runner label to `GLOSSARY.md`; migration and `Runner` model. Add `runner` to `RESERVED_SLUGS`.
2. **Endpoint and presence** (after dn-vn7 tasks 1.1, 2.1 and 2.3)
   - 2.1 `RunnerRegistry` singleton, `RunnerConfig`, hello parsing and validation (AC-10).
   - 2.2 `/runner/ws`: auth checks, ping loop, `initialize`, registration transaction, the `runners` arm in `hub::load`, disconnect transaction, replace, close codes, reason forms (AC-1, AC-2, AC-3, AC-7, AC-8, AC-9, AC-11, AC-12, AC-13).
   - 2.3 Startup sweep in `serve.rs` (AC-6). List and delete API (AC-15, AC-16).
3. **Runner binary** (can run in parallel with 2 against a fake host)
   - 3.1 The user approves the dependencies; confirm versions and the TLS feature; add `[workspace]`, `[workspace.lints]`, `--workspace` in the `justfile`, and the `runner/` crate with options and the URL rule (AC-18, AC-19).
   - 3.2 Connect first, spawn after upgrade, the pipe, ping watch, backoff, exit codes (AC-4, AC-5, AC-18).
4. **UI kit**
   - 4.1 `PresenceLabel` in `packages/kit` with a story for each state.
5. **UI page**
   - 5.1 `useAgentPresence`, runners query and live-sync registration for model `runners`.
   - 5.2 Runners page: list, label filter, delete dialog, empty/loading/error stories; Settings nav item; the label in the delegate picker and the agents list (AC-2, AC-14, AC-15, AC-17). The page story is the mockup the user approves before wiring.
6. **Live test**
   - 6.1 On dev (`just deploy-dev`): real Claude Code and Codex through `denrei-runner` with an agent key; confirm `initialize` replies (the assumed ACP fact); kill the runner, kill the agent, restart the host, revoke the key (AC-1 to AC-9).
   - 6.2 `FEATURES.md` gets one line: agent runner, presence.

## Not building now

- Sending work: `session/new`, `session/prompt`, the live transcript, permission requests, and `fs/*` and `terminal/*` client methods. The next epic. It adds the `agent-client-protocol` crate and decides what happens to a running agent session when the socket drops.
- Running a runner from a device-flow login: the runner would read and refresh dn-vn7's `credentials.json` and tell an expired token from a revoked one with a second close code. Add it if people ask to avoid creating keys.
- A shared client crate for `denrei login`, `denrei token` and the runner: dn-vn7 has not placed those commands yet. The runner crate has no server code, so merging it into a shared client crate later is cheap.
- A browser view of agent JSON-RPC.
- Server-side label filter and a GIN index on `labels`: when lists exceed the workspace cap.
- Editing labels or the name in the UI: set by flags at each connect.
- A presence dot on the avatar and presence in assignee pickers.
- A runner that restarts its agent, runs several agents, or runs as a service: a supervisor (systemd, launchd) does that.
- Several host instances (registry in Postgres), a push close when a key is revoked, a graceful close on host shutdown.
- Stored last-seen time, history of connects, metrics, jitter on backoff.
- The `denrei agent run` daemon of `docs/spec/agents-and-delegation.md:28`.

## Contradictions found while planning

- `docs/spec/agents-and-delegation.md:28` describes a different runner (`denrei agent run`, spawns `claude -p` per session, reports through MCP). This plan supersedes it. The spec line needs an update when this epic is approved; this plan does not edit it.
- `agent-access.md` says the `denrei login` and `denrei token` commands "run before the app boots". `src/main.rs:8` boots the whole app first, so those commands need a split like the runner's. This plan needs neither: it takes an agent key from the environment.
- The first brief named the binary `denrei runner`. A subcommand of the server binary would boot Postgres, so the binary is `denrei-runner`.

## Open questions

- ~~Separate crate or subcommand of the server binary?~~ Separate crate `runner/` (the server binary needs Postgres, `src/main.rs:8`).
- ~~Which token does the runner use?~~ An agent API key only; access tokens expire in 1 h and die on refresh.
- ~~Where does the key go?~~ `Authorization` header over wss; the runner reads `DENREI_TOKEN`.
- ~~Where do labels travel, given the pipe carries only JSON-RPC?~~ A `Denrei-Runner` upgrade header.
- ~~Server or client label filter?~~ Client, bounded list; GIN later.
- ~~Store `connection_id`, `last_seen_at`, `created_at`?~~ No (see schema).
- ~~Does the agent survive a reconnect?~~ No, a fresh agent per connection.
- ~~Who may delete a runner?~~ Owner and admin, only when disconnected.
- ~~Rename a runner?~~ No.
- ~~Which nav home?~~ Settings, Administration.
- ~~Does a read-only key count?~~ No: write scope required.
- ~~How is a revoked key noticed?~~ Polling on the ping tick.
- ~~What does the runner print on success?~~ "connected to <host>"; the agent's `initialize` result shows in Denrei.
- Open for the user: the `runners` schema, the dependency table, and the binary name `denrei-runner` (versus a `denrei runner` subcommand, which needs the pre-boot split described above).

## Self-consistency check (2026-12-07, after review fixes)

- Constants named in prose and flows all appear in a code block: `PING_EVERY`, `HEARTBEAT_TIMEOUT`, `INITIALIZE_TIMEOUT`, `MAX_RUNNER_FRAME_BYTES`, `MAX_MESSAGES_PER_SECOND`, `MAX_SOCKETS_PER_AGENT`, `MAX_RUNNERS_PER_AGENT`, `MAX_RUNNERS_PER_WORKSPACE`, `MAX_LABELS`, `MAX_HELLO_BYTES`, `MAX_CLOSE_REASON_BYTES`, `MAX_INFO_CHARS`, `MAX_RESPONSE_ID_BYTES` (host block); `RECONNECT_FIRST_DELAY`, `RECONNECT_MAX_DELAY`, `BACKOFF_RESET`, `PING_TIMEOUT`, `CLOSE_WAIT`, `MAX_LINE_BYTES` (runner block). Prose "ping_every", "heartbeat timeout" and "initialize_timeout" are the `RunnerConfig` fields.
- Types: `Runner`, `RunnerView`, `AgentInfo`, `RunnerKey`, `RunnerHandle`, `RunnerRegistry`, `RunnerConfig`, `RunnerHello`, `Options` are each used in the prose and defined in code. `RunnerStatus` and `RunnerPolicy` no longer exist anywhere. `generation` is in `RunnerHandle` and used in flows 3 and 7. `sockets` is used in check 5.
- Table columns match `Runner`: `id`, `workspace_id`, `user_id`, `name`, `labels`, `agent_info`, `status`, `status_reason`, `status_changed_at`; `RunnerView` maps `id` to `runner_id`. `RunnerHello.labels` is a list of `key=value` strings and becomes the `labels` object.
- Close codes and statuses used in flows and ACs (1000, 1003, 1009, 1011, 4401, 4409, 4422, 4429, 400, 401, 403, 429) all appear in the table; `1000` is sent by the runner only. The unused 4400, 4403 and host `1000` are gone.
- Reasons used in flows and ACs ("connection lost", "heartbeat timed out", "token revoked or expired", "host restarted", "replaced by a new connection", "too many runners", "agent did not initialize", "runner stopped", "agent exited (code N)", "agent killed by signal", "runner closed") are all in the stored-reasons paragraph or the `4422` paragraph. "replaced by a new connection" is the close reason sent with `4409` and is not stored on the row.
- Each AC maps to a task: AC-1 to 2.2 and 6.1; AC-2 to 2.2, 5.2; AC-3 to 2.2; AC-4 to 2.2, 3.2; AC-5 to 3.2; AC-6 to 2.3; AC-7 to 2.2; AC-8 to 2.2; AC-9 to 2.2; AC-10 to 2.1; AC-11, 12, 13 to 2.2; AC-14, 15, 17 to 5.2; AC-15, 16 to 2.3; AC-18 to 3.1, 3.2; AC-19 to 3.1.
- dn-vn7 consistency: keys are made on the agent's page with a scope; `read` tokens get 403 on non-GET `/api` (the delete endpoint); `/ws` stays session-only (the runner has its own endpoint); a token's `resource` may be `<APP_URL>` or `<APP_URL>/mcp` (the runner endpoint reads no `resource`).

## Review record

- 2026-12-07: draft by a sonnet worker from the user-approved idea.
- 2026-12-07: agy neon (gemini-4-neon-high) 2026-12-07: 33 findings, 29 fixed, 4 rejected.
  - Fixed: 1 (agent keys only), 2 (`runners` model and `hub::load` arm), 3 (runner prints "connected to <host>"), 4 (pending until initialize; transitions serialized by the workspace lock), 5 (ping loop at upgrade), 6 (socket cap including pending; row caps re-checked under the lock; no per-IP throttle added, the cap bounds the cost), 7 (sliding one-second window), 8 (HTTP statuses and close codes reconciled), 9 (`id` primary key), 10 (no `RunnerPolicy`), 11 (workspace lints and `--workspace`), 12 (delete under the workspace lock; 404), 13 (row deleted when the agent was removed), 14 (key-only, no CORS, hello parsing, control characters), 15 (123-byte reasons, allowlist, close wait), 16 (connect before spawn), 17 (initialize loop, optional `agentInfo`, id bound), 18 (dependency table; hostname and random crates dropped), 19 (existing hue token; assignee removed), 20 (`RunnerConfig`), 21 (checks, composite foreign key, rationale; the partial index was not added because the table is small), 22 (sweep grouped per workspace; host-shutdown close removed), 23 (order by name and id; workspace cap), 24 (bounded line reader), 25 (AC-10 split into AC-10 and AC-11), 26 (paths, behavior and line citations), 31 (live-socket test, `agent_info` fallback), 32 (`128 + signal`), 33 (enum removed, `created_at` dropped, wording, nav, constants list).
  - Rejected: 27 (drop presence in pickers): the user's brief asks for presence where agents appear. Applied the useful part: no dot on the avatar, a `PresenceLabel` only in the delegate picker and the agents list, hook mounted only there. 28 (defer delete): without delete, dead rows fill the per-agent cap; applied the `200 { sync_id }` fix. 29 (push close, no polling): polling is one place and a 15 s window; a push couples three dn-vn7 revoke paths. 30 (one shared client crate): dn-vn7 has not placed its commands; recorded in "Not building now".
  - Adversarial review of the fixes themselves: not run.
