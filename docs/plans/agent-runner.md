Superseded: the runner protocol and sandbox are on the Runner Connection page (Denrei, project DEN).

# Plan: agent runner (presence)

Status: approved by the user 2026-12-07: idea (runner pipes ACP, host speaks ACP, presence only, builds after dn-vn7), the `runners` schema, the runner crate dependencies and the binary name `denrei-runner`. Reworked 2026-12-07: a runner signs in with a person's credential and creates its agent by name at connect. Extended 2026-12-08 with agent state (bd memory `agent-state-approved`); the extension needs the user's review. No code yet.

## Goal

A developer runs one command on their machine. It starts a coding agent (Claude Code, Codex, Gemini and others that speak ACP) and connects it to a Denrei workspace. Members see that agent live in Denrei. When the runner or the agent stops, the agent shows red, with the reason and the time.

Settings → Agents also shows what each agent does now: Starting, Idle, Working, Asking or Disconnected. The host reads this state from the ACP messages it relays.

This epic proves the pipe and shows presence and state. It sends no work to the agent, so Working and Asking appear only in tests until the next epic sends prompts.

## User answers (2026-12-08)

- Requirement, verbatim: "Agents page should render agent state (idle, working, asking, etc) read it from acp". It belongs to this epic.
- The states:
  - **Starting**: the runner connected and spawned the agent, and the ACP `initialize` exchange has not finished.
  - **Idle**: initialized; no prompt in flight, no permission request open.
  - **Working**: a `session/prompt` that the host sent waits for its result.
  - **Asking**: the agent sent `session/request_permission`, and no one has answered it yet.
  - **Disconnected**: the existing red state.
- The host works out the state from the JSON-RPC traffic it already relays. The runner stays a pipe.
- The state lives in memory beside the runner registry. No table and no schema change.
- It reaches the browser over the existing hub sync, the same path as presence.
- Settings → Agents shows each agent's state beside its labels, as an icon and a word, never color alone.
- The host finds or creates the agent, and the runner row, when the runner connects, before `initialize`. So Starting shows on a first connect too. A failed handshake leaves the agent and the row in place, shown as Disconnected. The user accepts that.

## User answers (2026-12-07)

- The runner is a dumb pipe. It spawns the agent over ACP (stdio) and forwards newline-delimited JSON-RPC lines both ways over one outbound WebSocket. The host is the ACP client. All ACP logic lives on the host.
- Scope is presence only. Acceptance: (1) the agent is spawned, (2) the agent is seen live in Denrei, (3) a disconnected runner or agent shows red. Sending work is the next epic.
- Builds after epic dn-vn7 (`docs/plans/agent-access.md`: agents as members of kind `agent`, tokens, personal keys). Tokens are general auth: they work on `/api`, `/mcp` and the runner connection.
- Credentials authenticate a person. There are no agent keys and no hand-made agents. The runner sends the agent name at connect; the host finds or creates that agent by name per workspace. One credential can run many agents; two runners that send the same agent name are the same agent. (user, 2026-12-07)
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
- A personal API key is made in Settings → API keys, with a scope (flow 5). There are no agent keys.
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

Checked 2026-12-08 for agent state:

- Settings → Agents exists (dn-vn7 task 1.2): `ui/src/features/settings/agents/AgentsSection.tsx` lists agents in `SettingsBox` / `SettingsRow` with a Remove menu. `AgentData` is `{ user_id, name }` (line 11): no labels and no presence yet. `useAgents` (`agents-data.ts`) filters workspace members of kind `agent`.
- `SettingsRow` (`packages/kit/src/components/app/settings/layout.tsx:73`) has `title`, `description` and `control` slots. `Pill` (`pills.tsx:30`) is the neutral pill.
- The prototype has `SessionStateIcon` (`../tasktracker/ui/src/features/agents/parts.tsx:369-393`): `CircleDashed` for Starting, `CircleDot` for Working, `MessageCircleQuestion` for input needed, `CircleX` for error, each with an `aria-label`.
- `docs/ui/design/color-and-theming.md:84` (§3.3): agent session state is accent pulse for active, orange for awaiting input, red for error, green for complete, tertiary for stale. Kit tokens: `--brand`, `--hue-orange-solid`, `--hue-green-solid`, `--error`, `--fg-tertiary` (`packages/kit/src/index.css:23-41`). `lucide-react` is in the kit.
- `record_change` (`src/sync.rs:27`) needs a transaction; `Hub::publish` (`src/hub.rs:132`) calls `load` for each change when the notification arrives, so `load` returns the state at that moment.

This plan adds: the `runners` table, a runner WebSocket endpoint, an in-memory registry of live runners and their agent state, a `runners` arm in `hub::load`, a small `runner/` crate with its own binary, a presence label in the kit, a Runners page in Settings, and labels and state on the Agents page.

## Glossary changes (to `GLOSSARY.md` before code)

- **Runner** (new): a program on a person's machine that starts one coding agent and relays its ACP messages to Denrei over one outbound connection. A runner is named, labeled, and belongs to one agent member of one workspace, which it finds or creates by name when it connects.
- **Runner label** (new): a `key=value` pair on a runner. The runner sends its machine's `os` and `arch` and any `--label key=value` flags. Members filter runners by label. An agent has no role. Settings → Agents shows each agent's labels, taken from its runners.

- **Agent state** (new, proposed text):

  ```text
  **Agent state**
  : What an agent does now: `starting`, `idle`, `working`, `asking` or `disconnected`. The host
    works it out from the ACP messages it relays and keeps it in memory only. An agent with several
    runners shows the most active state of its runners.
    _Avoid_: status (a runner row's `status` is only online or disconnected)
  ```

The **Agent** entry (dn-vn7) gains: "is created by a Runner, by name, and may run through several Runners".

## Architecture

```
 developer machine                                   Denrei host (one binary)
┌───────────────────────────────┐                   ┌─────────────────────────────────┐
│ coding agent  ◄─stdio─►  runner│ ══ wss, 1 socket ═►│ /runner/ws ─► RunnerRegistry    │
│ (npx … / gemini --acp)  (pipe) │  1 JSON-RPC / frame│   │ ACP initialize (host=client)│
└───────────────────────────────┘                   │   ├─► AcpTraffic ─► AgentState  │
                                                    │   ├─► runners table (last state)│
                                                    │   └─► record_change ─► Hub ─► SPA│
                                                    └─────────────────────────────────┘
```

How the pieces connect:

- The runner opens the WebSocket first. Only after the upgrade succeeds does it start the agent.
- The runner reads one line from the agent's stdout and sends it as one text frame. It reads one text frame and writes it plus `\n` to the agent's stdin. It never parses a line.
- `/runner/ws` authenticates the key and counts the socket against the key's Connection socket cap. The socket task starts its ping loop and sends `initialize` as the first frame. Until `initialize` succeeds the connection is pending: it is not in `active` and evicts nobody.
- Right after the upgrade, before `initialize`, the connect transaction runs: take `lock_workspace`, find the agent by name in the workspace (a `users` row of kind `agent` with an active membership) or create it with its membership, check the runner caps, insert the row as `disconnected` with no reason if it does not exist (an existing row is not changed), add the `RunnerKey` to `RunnerRegistry.starting`, and `record_change` with model `runners`. Open pages show Starting. The failure path of a pending connection stores its reason on this row.
- A valid `initialize` reply starts the registration transaction: take `lock_workspace`, update the row to `online` (a missing row means the agent was removed while Starting: close `4403`; an admin cannot delete a Starting row, flow 10), register the connection in the registry with state Idle and remove its key from `starting` (evicting an older connection for the same key), `record_change` with model `runners`. After commit the existing hub loads the row through the new `hub::load` arm and delivers the delta to open browsers.
- A socket close or a missed heartbeat runs the disconnect transaction, which takes the same `lock_workspace` first. Both transitions of one workspace are serialized, so an old connection's disconnect can never overwrite a newer connection's online state.
- After registration the socket task gives every JSON-RPC object it sends (`host_sent`) and every object it receives (`agent_sent`) to its own `AcpTraffic`. When it has handled one inbound frame, and sent any reply that frame causes, it compares `AcpTraffic::state` with the state it last published. If they differ, it calls `RunnerRegistry::set_state` and, if that wrote, runs `record_change` with model `runners` in a short transaction of its own.
- `hub::load("runners")` reads the state from `RunnerRegistry::state` when the notification arrives, so a late notification still delivers the current state.
- The registry is the truth for "online now" and for the agent state. The row is the last known state, so red and filters survive a host restart. The agent state does not survive it.

### Decided

- **A separate small crate, `runner/`, in a Cargo workspace.** Reason: the server binary boots Laravel Rust, config and Postgres before any command runs (`src/main.rs:8`); a developer machine has none of that. The binary is `denrei-runner`. Task 3.1 moves the root lints to `[workspace.lints]` (both crates use `lints.workspace = true`) and adds `--workspace` to the `check`, `lint` and `test` recipes so `just verify` covers the runner.
- **The runner signs in with a personal API key (`dr_key_…`), nothing else.** A credential authenticates a person, so the smallest working one is the key. Reason: an access token (`dr_at_…`) lasts 1 h and dies the moment any client refreshes the Connection, so a runner holding one would die within an hour. A key is long-lived, has a chosen expiry (or none), and needs no refresh code in the runner. The host accepts only `dr_key_` on `/runner/ws`; `dr_at_` and `dr_rt_` get `403` "use a personal API key". The key needs `write` scope. The person who owns the key is not stored on the runner row.
- **The agent is found or created by name, per workspace, when the runner connects, before `initialize`** (user, 2026-12-08). Match: `kind = agent`, active membership, `users.name` equal to the hello `agent`. A removed agent of that name is not reused: a new one is created. Everything happens in the connect transaction under `lock_workspace`, so two runners that send the same new name get one agent. A runner whose `initialize` fails leaves its agent and its row, both shown as Disconnected. Reading and refreshing dn-vn7's `credentials.json` (so a device-flow login could run a runner) is deferred (see "Not building now").
- **One runner is one agent process.** The runner starts the agent, forwards, and exits when the agent exits. To run two agents, start two runners with different `--agent` (the same key may be used).
- **A new connection for the same runner replaces the old one, after it proves itself.** The old socket gets close `4409` only when the newcomer's `initialize` succeeds, so a broken newcomer cannot kill a healthy runner. The old runner stops and does not retry.
- **A lost socket kills the agent; a reconnect starts a fresh one.** ACP allows `initialize` once per process. In this epic an agent holds no state worth keeping. The next epic revisits this when sessions exist.
- **The agent's stderr goes to the developer's terminal.** It is never sent to Denrei.
- **The host never forwards agent JSON-RPC to a browser.** See "The runner connection" for what it does with each message.
- **Heartbeat:** the host's ping loop starts at upgrade and runs while `initialize` is pending. It pings every `ping_every` (15 s). Any inbound message or pong resets a `timeout` (30 s) watchdog; on expiry the host closes with reason "heartbeat timed out". The runner closes and reconnects if it sees no ping for 30 s. The timings live in `RunnerConfig` so tests can shrink them.
- **Reconnect backoff in the runner:** 1 s, doubling to 30 s; the delay resets after the socket stayed up 60 s. No jitter: one runner per machine makes a herd unlikely.
- **Revocation is found by polling, not by hooks.** On every ping tick the socket task re-checks its Connection with dn-vn7's token check (not revoked, not expired, the person still a member) and the agent's membership. If the Connection is invalid, it closes `4401`; if the agent was removed, it closes `4403` (the removal already deleted the agent's rows, flow 6). Cost: one indexed query per runner every 15 s; the check also keeps `last_used_at` current as dn-vn7 specifies. A push from the revoke paths would couple this plan to three dn-vn7 code paths for a 15 s gain.
- **The label filter is client-side in this epic.** The list is bounded (`MAX_RUNNERS_PER_WORKSPACE` 200) and live sync already sends whole rows to the browser. A server filter and a GIN index on `labels` come when lists outgrow that.
- **Agent state comes from the ACP traffic the host already relays** (user, 2026-12-08). The host is the ACP client and the runner stays a pipe. Per connection, `AcpTraffic` keeps the ids of the host's open `session/prompt` requests and of the agent's open `session/request_permission` requests. Starting and Disconnected come from the registry: a pending connection is Starting, and a runner in neither `active` nor `starting` is Disconnected.
- **One state type.** The view and the UI replace the `online` / `disconnected` status with `state: AgentState`. The `runners.status` column stays as approved: it still records whether the runner was registered at the last write, for the startup sweep, the delete rule and the red reason. No schema change.
- **Agent state of an agent with several runners:** the most active state of its runners, in the order Asking > Working > Starting > Idle > Disconnected. An agent with no runner shows nothing. Reason: a member must act on, or wait for, the most active runner. The browser applies the rule; the server sends runner states only.
- **A state change is published only when the state differs after one inbound frame is handled.** In this epic the host sends no prompt and answers every agent request at once with `-32601`, so after registration the state never changes and the feature adds no write. When the next epic sends prompts, one turn costs 2 publishes (Working, Idle), or 4 with one permission request. Each publish is one `UPDATE workspaces`, one `pg_notify` and one `hub::load` query, and the message cap bounds them at `MAX_MESSAGES_PER_SECOND` per runner.
- **Working and Asking are reachable only from tests in this epic.** They need prompts, and the next epic sends them. Tests drive `AcpTraffic` with fake JSON-RPC lines, and they set a registered runner's state with `RunnerRegistry::set_state`, the call that the socket task uses.
- **Runner names are set by `--name` only** (required; no default, since std has no hostname call). The agent name is set by `--agent` only (required). No rename in the UI: the runner name is the runner's identity.
- **Deleting a runner stays in this epic.** Without it, rows of dead laptops pile up and use the per-agent cap.
- **Single host process.** The registry lives in one process's memory (dev and prod run one instance on Uncloud). Ceiling: a second instance needs the registry in Postgres. A startup sweep (flow 5) keeps one instance correct.

## Schema (PROPOSAL: needs the user's approval before any migration)

```text
runners
  id uuid pk                                                 -- v7
  workspace_id uuid not null
  user_id uuid not null                                      -- the agent member it runs as, found or created by name at connect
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
- The composite foreign key keeps a runner tied to a real membership of its workspace and removes it if the membership row is deleted (a removed member only gets `removed_at`, so the removal deletes the agent's rows itself, flow 6).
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
    state: AgentState,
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

`runner_id` in the view is `Runner.id`. The view's `state` comes from `RunnerRegistry::state`, never from the `status` column. The column is `"online"` or `"disconnected"`; the table check allows exactly those. There is no policy type: delete uses `actions::members::manager` (owner or admin).

Host-side types (no table):

```rust
const PING_EVERY: Duration = Duration::from_secs(15);
const HEARTBEAT_TIMEOUT: Duration = Duration::from_secs(30);
const INITIALIZE_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_RUNNER_FRAME_BYTES: usize = 256 * 1024;
const MAX_MESSAGES_PER_SECOND: u32 = 50;
const MAX_SOCKETS_PER_CONNECTION: usize = 20;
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

#[derive(Clone, PartialEq, Eq, Hash)]
pub struct RunnerKey { pub workspace_id: Uuid, pub user_id: Uuid, pub name: String }

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AgentState {
    Starting,
    Idle,
    Working,
    Asking,
    Disconnected,
}

struct RunnerHandle {
    generation: u64,
    close: mpsc::Sender<Close>,
    state: AgentState,
}

pub struct RunnerRegistry {
    active: Mutex<HashMap<RunnerKey, RunnerHandle>>,
    starting: Mutex<HashSet<RunnerKey>>,
    sockets: Mutex<HashMap<Uuid, usize>>,
}

impl RunnerRegistry {
    pub fn state(&self, key: &RunnerKey) -> AgentState;
    pub fn set_state(&self, key: &RunnerKey, generation: u64, state: AgentState) -> bool;
}

#[derive(Default)]
pub struct AcpTraffic {
    prompts: HashSet<String>,
    permissions: HashSet<String>,
}

impl AcpTraffic {
    pub fn host_sent(&mut self, message: &Value);
    pub fn agent_sent(&mut self, message: &Value);
    pub fn state(&self) -> AgentState;
}

#[derive(Deserialize)]
struct RunnerHello {
    agent: String,
    name: String,
    labels: Vec<String>,
}
```

`RunnerConfig` has the production values above as its default; tests build it with milliseconds. `INITIALIZE_TIMEOUT` is 60 s because `npx -y` may download the agent on the first run. The registry is a singleton like `Hub` (`src/hub.rs`). `sockets` counts pending and active sockets per Connection, like `SOCKETS_PER_USER`. `generation` comes from a counter and is assigned when a connection registers.

Agent state rules:

- `RunnerRegistry::state` returns the handle's `state` if the key is in `active`, else `Starting` if the key is in `starting`, else `Disconnected`. `set_state` writes only while `generation` is still the registered one and returns whether it wrote. Both are public so `tests/*.rs` can reach them.
- An id is kept as its JSON text, so `7` and `"7"` are different requests. Only an id that passes the `-32601` rule (a number, or a string of at most `MAX_RESPONSE_ID_BYTES`) is kept.
- `host_sent`: a request with method `session/prompt` adds its id to `prompts`. A response (an `id` and no `method`) removes its id from `permissions`.
- `agent_sent`: a request with method `session/request_permission` adds its id to `permissions`. A response removes its id from `prompts`. A response with an unknown id changes nothing.
- `state`: `Asking` if `permissions` is not empty, else `Working` if `prompts` is not empty, else `Idle`.
- A fresh `AcpTraffic` starts at registration and is dropped with the socket task. Only the host adds to `prompts`. The host answers each agent request before it reads the next frame, so in this epic `permissions` holds at most one id.
- Two pending connections of one runner share one `starting` entry; the first to end removes it. Ceiling: the row reads Disconnected until the other registers. One runner per name makes this rare.

## The runner connection

`GET /runner/ws`, mounted by dn-vn7's stateless route setup but with no CORS layer: a browser must not be able to use it. `runner` joins `RESERVED_SLUGS` (`src/http/handlers/workspaces.rs:31-48`).

Upgrade request:

```
GET /runner/ws HTTP/1.1
Authorization: Bearer dr_key_…                 (never in the URL)
Denrei-Runner: <base64url of {"agent":"Builder","name":"laptop","labels":["os=macos","arch=arm64","team=infra"]}>
```

Checks, in order, all before the upgrade (a failure is an HTTP status):

1. An `Origin` header: `403`. Runners are not browsers.
2. No token or a bad one: `401` with `WWW-Authenticate: Bearer resource_metadata=…` (dn-vn7's `McpAuth` rule).
3. A token that is not `dr_key_`, or has `read` scope: `403`.
4. The hello: more than one `Denrei-Runner` header, more than `MAX_HELLO_BYTES` raw bytes, not base64url JSON, a bad agent name, runner name or label, a repeated label key, more than `MAX_LABELS` labels: `400`.
5. The key's Connection already holds `MAX_SOCKETS_PER_CONNECTION` sockets, pending and active: `429`. The row caps are checked again, under the workspace lock, in the connect transaction (a violation closes `4429`).

Validation of the hello:

- `name` (the runner) and `agent` (the agent): each 1 to 64 chars, `^[A-Za-z0-9][A-Za-z0-9_.-]*$`.
- A label is the string `key=value`. Key: `^[a-z][a-z0-9_.-]{0,31}$`. Value: 1 to 64 chars, `^[A-Za-z0-9_.@/:+-]+$`. Keys are unique; the host rejects a repeat. They become the `labels` object.
- The runner sets `os` and `arch` itself and refuses a user label with those keys at startup. The host does not enforce it: the sender is already an authenticated member. The regexes are the security boundary, and labels are rendered as text only.

Messages (every inbound message counts, control frames included, against a one-second sliding window of `MAX_MESSAGES_PER_SECOND`; over it closes `4429`):

- Text frames only; a binary frame closes `1003`. One JSON-RPC message per frame. A frame over `MAX_RUNNER_FRAME_BYTES` closes `1009` (axum `max_message_size` and `max_frame_size`, as `live.rs:55-56` does for the browser socket).
- Before and after the `initialize` reply, the host parses each text frame as JSON. A frame that is not a JSON object with `"jsonrpc": "2.0"` (non-JSON noise from `npx`, a batch array) is dropped. An object with a `method` and an `id` (a request from the agent) gets the error `-32601` back, but only if `id` is a number or a string of at most `MAX_RESPONSE_ID_BYTES`; otherwise it is dropped. An object with a `method` and no `id` (a notification) is dropped. After registration, every object that passes these checks, and every reply the host sends, also goes to the connection's `AcpTraffic`; an object with an `id` and no `method` (a response) only updates it. Nothing else reaches a log, a query or a browser.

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
| Host close | `4401` | key revoked or expired, or the person removed | stop, print "create a new API key" |
| Host close | `4403` | the agent was removed | stop, print "agent removed" |
| Host close | `4409` | replaced by a newer connection | stop |
| Host close | `4422` | agent failed `initialize` | stop, print the reason |
| Host close | `4429` | too many messages, or runner cap reached | stop |
| Host close | `1003`, `1009` | binary frame, oversized frame | stop |
| None | TCP drop, ping timeout | network, laptop sleep, host restart | reconnect with backoff |

The host sends no close on shutdown: a stopped process drops the TCP connection, which the runner treats as a network drop.

## The runner binary

```
denrei-runner --url <APP_URL> --agent <agent name> --name <runner name> [--label key=value]... -- <agent command> [args]...
```

```rust
struct Options {
    url: Url,
    agent: String,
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

- The key is read from the environment variable `DENREI_TOKEN`, never from a flag (flags show in `ps`). Example: `DENREI_TOKEN=dr_key_… denrei-runner --url https://denrei.dev --agent Builder --name my-laptop -- npx -y @agentclientprotocol/claude-agent-acp`.
- `--url https://host` connects to `wss://host/runner/ws`. Plain `http://` is accepted only for a loopback host (local dev); otherwise the runner refuses to start, so the key never crosses a clear connection.
- `--agent` and `--name` are required. `os` and `arch` come from `std::env::consts`.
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
   1. A member has made a personal API key with write scope (dn-vn7). No agent exists yet.
   2. The person runs `DENREI_TOKEN=dr_key_… denrei-runner --url … --agent Builder --name laptop --label team=infra -- <agent command>`.
   3. The runner opens the WebSocket with the key and the hello header. The host checks 1 to 5 and upgrades. The connect transaction creates agent "Builder" with its membership and inserts the row `laptop` as `disconnected`; the agent reads Starting. The host starts its ping loop and sends `initialize`. The runner prints "connected to <host>" and starts the agent.
   4. The runner relays `initialize` to the agent, and the agent's reply back.
   5. The host validates the reply. In the registration transaction (workspace lock, update; a missing row closes `4403`; `status online`, `agent_info`, `status_reason null`, `status_changed_at now()`, register in the registry with state Idle, `record_change`) the runner becomes online.
   6. Open Runners and Agents pages update with no reload. The agent reads Idle.
2. **Heartbeat.** Every `ping_every` the host pings and re-checks the Connection. Any inbound message or pong resets the watchdog. The message-rate window is separate and rolls every second.
3. **Reconnect.** The socket drops (network, laptop sleep, proxy restart). Host side: the close or the watchdog ends the task; the disconnect transaction takes the workspace lock, finds its own `generation` still registered, removes it, and sets the row `disconnected` with "connection lost" or "heartbeat timed out". Runner side: it kills the agent, waits with backoff, reconnects (flow 1 from step 3, which starts a fresh agent). The row exists, so it reads Starting while the fresh agent initializes. Then the row becomes online again, same `id`, and reads Idle.
4. **Agent exits.** The agent process ends (crash, `/quit`, bad launch command). The runner closes `1000` with "agent exited (code N)", waits up to `CLOSE_WAIT`, and exits with that code (`128 + signal` if a signal ended it). The host stores the reason and the row is red. If the agent fails before `initialize` completes, its reason is printed in the developer's terminal and stored on the row made at connect, if no connection is registered for its key (a duplicate's failure leaves the old runner's row alone). The key leaves `starting`, so the row and its agent read Disconnected; both stay.
5. **Host restart.** Sockets drop. At start, before accepting connections, the host runs one transaction: `UPDATE runners SET status = 'disconnected', status_reason = 'host restarted', status_changed_at = now() WHERE status = 'online' RETURNING id, workspace_id`; then `DELETE FROM runners r WHERE NOT EXISTS (an active membership of r.user_id in r.workspace_id) RETURNING id, workspace_id`, which removes rows of removed agents left from before the removal deleted them (flow 6); then one `record_change` per workspace with all its runner ids, `Update` for a swept row and `Delete` for a deleted one (in `serve.rs`, beside `hub.start()`). No agent state survives: the registry starts empty. Runners reconnect with backoff (flow 3); each row reads Starting, then Idle.
6. **Key revoked or expired, the person removed, or the agent removed.** Within 15 s the ping tick finds the Connection invalid and closes `4401`; the row becomes `disconnected` with "token revoked or expired", and the runner stops and prints "create a new API key". If the Connection is valid but the agent was removed, the tick closes `4403` and the runner stops. Neither retries. Every path that sets `workspace_members.removed_at` for an agent (Remove on Settings → Agents, `src/http/handlers/agents.rs:42-50`; a member status set to disabled, `src/http/handlers/members.rs:183-198`) deletes that agent's runner rows in the same transaction and records a `Delete` change for each, so open tabs drop them at once, before the tick, and the rows no longer count toward `MAX_RUNNERS_PER_WORKSPACE`. The later disconnect finds no row and writes nothing.
7. **Duplicate runner.** A second runner starts with the same runner name and the same agent name. It stays pending until its `initialize` succeeds. Then, inside the registration transaction, the host registers the new connection with a higher `generation` and sends the old task close `4409`. The old task's disconnect takes the workspace lock, sees a different `generation` in the registry, and writes nothing, so the row never flickers. The old runner stops. If the newcomer fails `initialize`, the old runner is untouched.
8. **Runner stopped by hand.** Ctrl-C: close `1000` "runner stopped"; the row is red with that reason.
9. **A member views runners.** Settings, Runners. `GET /api/workspaces/{slug}/runners` returns every runner of active agent members. Live sync keeps it fresh. The filter runs in the browser.
10. **An admin deletes a runner.** Delete on a disconnected row calls `DELETE /api/workspaces/{slug}/runners/{runner_id}`. The handler runs `actions::members::manager`, then in one transaction takes `lock_workspace`, runs `DELETE … WHERE id AND workspace_id AND status = 'disconnected'` and `record_change` (`Delete`). A runner whose key is in `RunnerRegistry.starting` returns `409` (checked under the same lock, which the connect and registration transactions also hold), so a Starting row is never deleted. Zero rows deleted for an online runner returns `409`. A runner that reconnects later creates a new row. A removed agent's runners need no Delete: the removal deleted them (flow 6).
11. **Agent state.** The state of one runner moves as below. `AcpTraffic::state` decides Idle, Working and Asking after each inbound frame; the registry decides Starting and Disconnected.

    ```text
      (no state) ── upgrade, connect tx ──► Starting ── initialize ok ──► Idle
                                               │                           │  ▲
                                               │         host sends        │  │ agent answers the
                                               │         session/prompt    ▼  │ last open prompt
                                               │                         Working
                                               │         agent sends       │  ▲
                                               │         session/request_  │  │ host answers the last
                                               │         permission        ▼  │ open permission request
                                               │                         Asking
                                               ▼
                                         Disconnected ◄── from any state: any close code,
                                                          or a heartbeat timeout
    ```

    1. Upgrade: the connect transaction finds or creates the agent and the row, the key enters `starting`, and the row reads Starting. This holds on a first connect too.
    2. `initialize` succeeds: the registration transaction registers the handle with Idle and removes the key from `starting`.
    3. The host sends `session/prompt` (next epic; tests only now): Working. A second prompt in flight keeps Working.
    4. The agent sends `session/request_permission`: Asking, while at least one such request is open. In this epic the host answers it at once with `-32601`, so the state after that frame is unchanged and nothing is published.
    5. The host answers the last open permission request: Working if a prompt is still open, else Idle. The agent answers the last open prompt (a result or an error): Idle.
    6. Any close code or a heartbeat timeout, in any state: the disconnect transaction (or, while pending, the failure path) removes the connection from the registry, and the row reads Disconnected. A `4409` close of the old connection changes nothing: the newcomer is registered with Idle.
    7. A line that is not a JSON-RPC object, a notification, or a response with an unknown id changes no state and publishes nothing.
    8. Settings → Agents shows, per agent, the most active state of its runners (Asking > Working > Starting > Idle > Disconnected).

## API

| Method and path | Who | Result |
|---|---|---|
| `GET /runner/ws` | personal API key (`dr_key_`), write scope | WebSocket |
| `GET /api/workspaces/{slug}/runners` | any active member (session, or a token of any scope, per dn-vn7's `/api` rule) | `RunnerView[]`, ordered by `name` then `id`; no limit needed because a workspace holds at most `MAX_RUNNERS_PER_WORKSPACE` rows |
| `DELETE /api/workspaces/{slug}/runners/{runner_id}` | owner or admin (`manager`); a read token is refused by dn-vn7's `/api` rule | `200 { sync_id }` (as the invitations handlers return it); `409` if online or Starting (its key in `RunnerRegistry.starting`); `404` for a non-member, a runner of another workspace, or a runner already deleted with its removed agent (flow 6) |

Every query filters by `workspace_id` taken from the membership check, never from the request body. The list joins `users` and `workspace_members` in one query: no N+1, and runners of removed agents are left out. Such rows exist only if left from before 2026-12-08: the removal deletes them (flow 6) and the startup sweep deletes the rest (flow 5), so no unreachable row counts toward the cap.

The live model is `runners`. `hub::load("runners", id, workspace_id)` returns the `RunnerView` for that row, with `state` from `RunnerRegistry::state`, or `None` if the row is gone or its agent is no longer a member. The list endpoint fills `state` the same way.

## UI

Placement: **Settings, group "Administration", item "Runners"**, after Members and next to dn-vn7's Agents and API key pages (`SettingsLayout.tsx:9-19`). Route `ui/src/routes/$workspace/settings/runners.tsx`, feature `ui/src/features/settings/runners/`. It follows the existing settings pages (Members). The nav item copies the shape of its neighbors in `settingsGroups`.

Library first, then the page (AGENTS.md "Excellent UI"):

| Piece | Where | Port from |
|---|---|---|
| `PresenceLabel`: an icon and a word for each `AgentState` ("Starting", "Idle", "Working", "Asking", "Disconnected"), optional "since" text; the module also exports the `AgentState` type | `packages/kit/src/components/app/presence.tsx` + a story per state | prototype `PresenceLabel` (`src/features/agents/parts.tsx:86`, layout and word) and `SessionStateIcon` (`parts.tsx:369-393`, icons); drop `paused` |
| `RunnerRow`, `RunnersList`, `LabelFilter`, empty and error states | `ui/src/features/settings/runners/` | `member-rows.tsx` layout of the Members page; label pills from `pills.tsx` |
| Page | `Runners.page.stories.tsx`, MSW mocked | `Members.page.stories.tsx` |
| Agents list: `AgentData` gains `labels` and `state`; labels go in the `SettingsRow` `description` slot as `Pill`s, the `PresenceLabel` in the `control` slot before the row menu | `ui/src/features/settings/agents/AgentsSection.tsx` (extend, no new component) | existing `AgentsSection.tsx`; `Agents.page.stories.tsx` gets runners mocked |

`Person` is not changed: no dot is added to the avatar (it already has the brand dot and the badge slot, and two 8 px dots would differ by color alone). Presence appears as a `PresenceLabel` beside the agent's name in the places that list agents by name: the delegate picker and the agents list from dn-vn7. Assignee pickers list people only, so they do not change. The label comes from one hook `useAgentPresence(workspace)` over the runners query. For each agent it returns the most active state of its runners (Asking > Working > Starting > Idle > Disconnected) and its labels: each distinct `key=value` of its runners, sorted. An agent with no runner is not in the result and shows nothing. The hook is only mounted by those surfaces, so other pages do not subscribe.

Before building the kit piece, the builder reads `docs/ui/components/porting.md` and the `port-component` skill, ports `PresenceLabel` from the prototype, and screenshots at 375 and 1280, light and dark. The prototype has no runner list: the list is composed from library parts.

Color follows `docs/ui/design/color-and-theming.md` §3.3 (agent session state; red and green only for errors and success). The kit has no success or warning token, so the label uses the existing tokens below. Each state has its own icon shape and word, and the icon carries an `aria-label`; color only adds speed:

| State | Icon (lucide) | Token | Word |
|---|---|---|---|
| `starting` | `CircleDashed` | `--fg-tertiary` | Starting |
| `idle` | `Circle`, filled | `--hue-green-solid` | Idle |
| `working` | `CircleDot`, pulsing only under `motion-safe` | `--brand` | Working |
| `asking` | `MessageCircleQuestion` | `--hue-orange-solid` | Asking |
| `disconnected` | `CircleX` | `--error` | Disconnected, plus the time on the Runners page |

The pulse is a CSS animation, so it costs no render. A state change re-renders only the rows whose state changed (`PresenceLabel` is memoized).

Types (no generated API types exist; `ui/src/features/*/…-data.ts` define them by hand):

```ts
// packages/kit/src/components/app/presence.tsx
export type AgentState = "starting" | "idle" | "working" | "asking" | "disconnected"
export type PresenceLabelProps = { state: AgentState; since?: string }

// ui/src/features/settings/runners/runners-data.ts
export type RunnerData = {
    runner_id: string
    name: string
    agent_user_id: string
    agent_name: string
    labels: Record<string, string>
    agent_info: { name: string; title: string | null; version: string | null } | null
    state: AgentState
    status_reason: string | null
    status_changed_at: string
}
export type AgentPresenceData = { state: AgentState; labels: readonly string[] }
const STATE_ORDER: readonly AgentState[] = ["disconnected", "idle", "starting", "working", "asking"]

// ui/src/features/settings/agents/AgentsSection.tsx
export type AgentData = { user_id: string; name: string; labels: readonly string[]; state?: AgentState }
```

`useAgentPresence(slug)` returns `Map<agent_user_id, AgentPresenceData>`; the most active state is the one with the highest index in `STATE_ORDER`.

Row content: the agent line is `<agent name> · <agent_info.title ?? agent_info.name> <version>`; it is just the agent name when `agent_info` is null and omits the version when it has none.

### Mockup, 1280 px

```
┌ Settings ─────────┬────────────────────────────────────────────────────────────────────┐
│ Personal          │  Runners                                                            │
│  Profile          │  Coding agents running on your machines.                            │
│ Issues            │                                                                     │
│  Labels           │  [✓ os=macos] [arch=arm64] [os=linux] [✓ team=infra]   Clear        │
│ Administration    │ ─────────────────────────────────────────────────────────────────── │
│  Workspace        │  laptop            (A) Builder · Claude Code 0.115.1                │
│  Members          │  [os=macos] [arch=arm64] [team=infra]            ● Idle             │
│  Agents           │ ─────────────────────────────────────────────────────────────────── │
│ ▌Runners          │  ci-box-3          (A) Reviewer · Codex 1.4.0                       │
│  API keys         │  [os=linux] [arch=x86_64]   ⊗ Disconnected 12 min ago               │
│  Connections      │                              agent exited (code 1)         [Delete] │
└───────────────────┴────────────────────────────────────────────────────────────────────┘
```

The nav order of Agents, API keys and Connections follows dn-vn7's pages; the exact list is whatever dn-vn7 ships.

### Mockup, 375 px

```
┌──────────────────────────┐
│ ☰  Runners               │
│ [✓ os=macos] [os=linux]  │
│ [arch=arm64] Clear       │
│ ──────────────────────── │
│ laptop                   │
│ (A) Builder              │
│ Claude Code 0.115.1      │
│ [os=macos] [arch=arm64]  │
│ [team=infra]             │
│ ● Idle                   │
│ ──────────────────────── │
│ ci-box-3                 │
│ (A) Reviewer · Codex     │
│ [os=linux] [arch=x86_64] │
│ ⊗ Disconnected 12 min ago│
│ agent exited (code 1)    │
│ [Delete]                 │
└──────────────────────────┘
```

The label filter is one toggle chip per `key=value` of the listed runners, with no visible caption; its group has the accessible name "Filter by label". A chosen chip shows a check mark. Several chosen chips must all match (AND). Clear shows when a chip is chosen.

States (each has a story): loading (skeleton rows), empty, empty after filter ("No runners match" and Clear), list, one row in each `AgentState`, one disconnected with reason, null `agent_info`, long name and long label values (truncate with ellipsis, full text in the tooltip; labels wrap to more lines), error with Retry, delete confirm dialog beside the row story, and a non-admin (no Delete).

Empty state, exact text:

```
No runners yet
Create an API key in Settings, then start a runner on your machine.

  DENREI_TOKEN=dr_key_… denrei-runner --url https://denrei.dev --agent Builder --name my-laptop \
    -- npx -y @agentclientprotocol/claude-agent-acp

[Copy command]
```

`--url` is filled with the host's `APP_URL`. No counters anywhere: headings, filters and the list show no totals.

### Agents page mockups

Glyphs in the mockups: `◌` CircleDashed, `●` filled Circle, `◉` CircleDot, `(?)` MessageCircleQuestion, `⊗` CircleX. `⋯` is the existing row menu (admins only).

1280 px. Builder has one runner that works. Reviewer has none, so it shows no labels and no state. "Fleet" has 6 runners: its labels wrap, and it shows Asking because one runner asks while the others are idle, working or disconnected. The long name truncates with an ellipsis and shows the full name in a tooltip.

```
┌ Settings ─────────┬─────────────────────────────────────────────────────────────────────┐
│ Administration    │  Agents                                                             │
│  Workspace        │ ─────────────────────────────────────────────────────────────────── │
│  Members          │  (A) Builder                                        ◉ Working    ⋯  │
│ ▌Agents           │      [arch=arm64] [os=macos] [team=infra]                           │
│  Runners          │ ─────────────────────────────────────────────────────────────────── │
│  API keys         │  (A) Reviewer                                                    ⋯  │
│  Connections      │ ─────────────────────────────────────────────────────────────────── │
│                   │  (A) Fleet                                          (?) Asking   ⋯  │
│                   │      [arch=arm64] [arch=x86_64] [gpu=a100] [os=linux] [os=macos]    │
│                   │      [team=infra] [team=web]                                        │
│                   │ ─────────────────────────────────────────────────────────────────── │
│                   │  (A) Nightly dependency upgrade runner for the st…  ◌ Starting   ⋯  │
│                   │      [os=linux]                                                     │
│                   │ ─────────────────────────────────────────────────────────────────── │
│                   │  (A) Docs                                          ⊗ Disconnected ⋯ │
│                   │      [os=linux] [team=web]                                          │
└───────────────────┴─────────────────────────────────────────────────────────────────────┘
```

375 px. The state moves under the name; labels wrap.

```
┌──────────────────────────┐
│ ☰  Agents                │
│ ──────────────────────── │
│ (A) Builder            ⋯ │
│ ◉ Working                │
│ [arch=arm64] [os=macos]  │
│ [team=infra]             │
│ ──────────────────────── │
│ (A) Fleet              ⋯ │
│ (?) Asking               │
│ [arch=arm64]             │
│ [arch=x86_64] [gpu=a100] │
│ [os=linux] [os=macos]    │
│ [team=infra] [team=web]  │
│ ──────────────────────── │
│ (A) Nightly dependenc… ⋯ │
│ ◌ Starting               │
│ [os=linux]               │
│ ──────────────────────── │
│ (A) Docs               ⋯ │
│ ● Idle                   │
│ [os=linux] [team=web]    │
└──────────────────────────┘
```

Agents page states (each has a story in `AgentsSection.stories.tsx`): one agent in each `AgentState`, an agent with no runner (no labels, no state), many runners (labels wrap, the most active state wins), long name, and the existing loading, empty, error and non-admin stories. The Agents page story mocks the runners endpoint with MSW.

## Security

- **Key on the wire:** `Authorization: Bearer` only, never in the URL or query. The runner refuses a non-`wss` URL unless the host is loopback. Hello metadata is not secret and is sent in a header.
- **Only personal API keys connect:** `dr_at_` and `dr_rt_` are refused, so a refresh token or a short-lived token is never accepted by this endpoint.
- **No browsers:** any `Origin` header on `/runner/ws` is `403` (the opposite of `live.rs:47`, which requires one), and the endpoint has no CORS layer.
- **Caps:** frame 256 KiB, 50 messages per second (control frames included), hello 2 KB, 16 labels, 20 sockets per Connection, 20 runners per agent, 200 runners per workspace, `initialize_timeout`. The socket cap counts pending connections, so a flood of nameless connections cannot grow without bound.
- **Hostile text:** labels, runner and agent names, `agentInfo` and the exit reason come from the runner. They are validated or capped, stored as data, and rendered as text by React. `agentInfo` is read field by field (`name`, `title`, `version`, each at most `MAX_INFO_CHARS`, no control characters, so no NUL reaches the database). Agent JSON-RPC is parsed only to find the `initialize` reply and to answer or drop requests; nothing from it reaches a log line unescaped or a query.
- **Nothing forwarded to browsers:** the live delta carries `RunnerView` fields only. No agent JSON-RPC reaches the SPA in this epic.
- **Agent state from hostile traffic:** `AcpTraffic` keeps only ids that pass the `-32601` id rule, as JSON text, and never stores a method name, params or a result. Only the host adds to `prompts`; the host answers each agent request before it reads the next frame, so `permissions` holds at most one id in this epic. A runner can change only its own state, and only by the rules above; the browser receives one of five fixed words.
- **Workspace scoping:** the workspace comes from the key's Connection, never from the request. Every runner and agent query has `workspace_id`. A key for workspace A cannot create or see runners or agents of B; a member of B asking for A's runner gets `404`.
- **Policy:** viewing needs an active membership. Delete needs owner or admin (`MemberPolicy::manage`) and a disconnected runner that is not Starting. Connecting needs a write `dr_key_` of a person with an active membership; it creates the agent member when none has that name. Agent names are validated like runner names, and the 200-runner cap bounds how many agents a key can create between deletions. Removing an agent (owner or admin, Settings → Agents or a member status change) deletes its runners, so a removed agent's rows never hold places under the cap.
- **The agent can do anything the developer account can.** That is by design (their agent on their machine). Presence exposes names and labels, never the working directory or the environment.
- **Agent credentials** stay on the developer machine; the runner sends none.

## Acceptance criteria

```
AC-1  As a developer, I want to start an agent from one command, so that Denrei can reach it.
      GIVEN a write personal key and no agent "Builder" WHEN I run `denrei-runner --agent Builder … --
      <agent command>` THEN the runner prints "connected to <host>", the host sends `initialize`
      (protocolVersion 1) through the pipe, the agent replies, agent Builder exists as a member of kind
      agent, and the Runners page shows the runner "Idle" with the agent name.
      Verify by: Rust test with a fake agent process (a script that answers initialize); live check.
AC-2  As a member, I want to see the agent live, so that I know it is reachable.
      GIVEN a Runners page is open WHEN a runner finishes initialize THEN a row shows "Idle", the
      agent name and "<title or name> <version>" without reload, and the delegate picker shows
      "Idle" beside the agent. The browser socket receives a `delta` frame for model `runners`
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
      runner reconnects. GIVEN a row of a removed agent left from before the removal deleted runners
      WHEN the host restarts THEN the row is deleted with a `Delete` change.
      Verify by: Rust test of the startup sweep; live check on dev with `just deploy-dev`.
AC-7  Error: GIVEN a revoked or expired key, or a removed key owner, WHEN the ping tick runs
      THEN the socket closes 4401, the row reads "token revoked or expired", and the runner stops and
      does not retry. GIVEN the agent was removed THEN its rows were deleted by the removal (AC-15),
      open pages drop them, and the socket closes 4403. An upgrade with a bad key is 401.
      Verify by: Rust test.
AC-8  Error: GIVEN an access token, a refresh token, or a read-only key
      WHEN it connects THEN 403 and no row is created; the runner stops.
      Verify by: Rust test.
AC-9  Error: duplicate runner. GIVEN runner "laptop" online WHEN a second "laptop" of the same agent
      connects and initializes THEN the first gets 4409 and stops, the row stays online with no red
      flicker, and there is one row. GIVEN the second fails initialize THEN the first stays online.
      GIVEN the old connection's disconnect commits after the new one's online THEN the row stays online.
      Verify by: Rust test (ordering forced with the workspace lock).
AC-10 Error: bad input before the upgrade. A browser `Origin` (403), a hello over 2 KB, two hello
      headers, a bad name, a bad or repeated label key, a bad value, more than 16 labels (400), the
      21st socket of one key (429) → refused, nothing stored, the runner stops.
      Verify by: Rust test per case.
AC-11 Error: bad frames. A binary frame (1003), a frame over 256 KiB (1009), more than 50 messages in
      a second including pings (4429) → the socket closes with that code and the runner stops. Before and
      after `initialize` the row reads Disconnected with that reason.
      Verify by: Rust test per case.
AC-12 Error: the agent never answers `initialize` (60 s), answers an error, or answers
      protocolVersion 2 THEN the socket closes 4422 with the matching reason and the runner stops. The
      agent and the row made at connect stay; the row gets that reason and reads Disconnected. A missing or
      invalid `agentInfo` (a field with a control character) still counts as spawned, with
      `agent_info` null.
      Verify by: Rust test with a fake agent.
AC-13 Error: pre-reply and agent messages. Non-JSON lines, batch arrays and notifications are
      dropped; a request with a numeric or short string `id` gets `-32601`; one with an `id` over
      128 bytes is dropped; nothing is forwarded and no change other than `runners` is published.
      Verify by: Rust test.
AC-14 As a member, I want to filter runners by label.
      GIVEN runners with `os=macos` and `os=linux` WHEN I toggle the `os=macos` chip on THEN only macOS
      runners show and the chip has a check mark; two chosen chips both must match; Clear shows all; no match shows "No runners match".
      Verify by: story with play function.
AC-15 As an admin, I want to delete a dead runner.
      GIVEN a disconnected runner WHEN an admin deletes it THEN it disappears for everyone live and
      the call returns `{ sync_id }`. An online runner → 409, also when it reconnects while the
      delete is in flight. GIVEN a runner reading Starting (its agent has not answered `initialize`)
      WHEN an admin deletes it THEN 409, the row stays, and `initialize` then makes it Idle. A non-admin
      → 403 and no Delete button. GIVEN agent Builder with two runners
      WHEN an admin removes Builder (Settings → Agents, or its member status set to disabled) THEN
      both rows are deleted in the same transaction, one `Delete` change each, and they no longer
      count toward the 200-runner cap. A removed agent's runners are not listed.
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
AC-20 As a developer, I want my runner to create its agent by name, so that I need no setup in Settings.
      GIVEN one key WHEN runners connect with agents "Builder" and "Reviewer" THEN two agent members
      exist. GIVEN two runners with different names and the same agent "Builder" THEN one agent. GIVEN
      two runners that connect at once with a new agent name THEN one agent. GIVEN a removed agent
      "Builder" WHEN a runner connects with that name THEN a new agent is created. GIVEN a new name
      WHEN the runner connects and the agent has not answered `initialize` THEN the agent exists and
      reads Starting. GIVEN a failed `initialize` THEN the agent and the row stay and read
      Disconnected. A person named "Builder" is never matched.
      Verify by: Rust test (concurrency forced with the workspace lock).
AC-21 As a member, I want to see each agent's state on the Agents page, so that I know whether it is
      starting, free or gone.
      GIVEN runner "laptop" of agent Builder, on its first connect or a reconnect, WHEN its agent has
      not answered `initialize` THEN the browser socket gets a `runners` delta with state "starting" and
      Settings → Agents shows Builder "Starting" beside its labels. WHEN `initialize` succeeds THEN
      "idle" and "Idle". WHEN the socket closes THEN "disconnected" and "Disconnected".
      Verify by: Rust live-socket test with a fake agent (mirrors tests/live.rs); story; live check.
AC-22 As a member, I want the state to follow the ACP traffic, so that it is true without the agent
      reporting it. (Working and Asking are reachable only from tests in this epic.)
      GIVEN a fresh `AcpTraffic` (Idle) WHEN the host sends `session/prompt` id 7 THEN Working; WHEN
      the agent sends `session/request_permission` id "p1" THEN Asking; WHEN the host answers "p1"
      THEN Working; WHEN the agent answers id 7 with a result THEN Idle. GIVEN prompts 7 and 8 in
      flight WHEN 7 gets an error response THEN Working until 8 is answered. GIVEN a permission
      request answered while no prompt is open THEN Idle.
      Verify by: Rust test in tests/ that feeds `AcpTraffic` fake JSON-RPC lines.
AC-23 Error: malformed lines and unknown ids. GIVEN `AcpTraffic` with prompt 7 in flight WHEN it gets
      a response with id 8, a response with id "7", a notification, or a request with an id over
      128 bytes THEN the state stays Working. GIVEN a registered Idle runner WHEN it sends a non-JSON
      line, a batch array, an object without "jsonrpc": "2.0", a response with an unknown id, or a
      `session/request_permission` (answered at once with `-32601`) THEN the state stays Idle and no
      `runners` delta is published.
      Verify by: Rust test (AcpTraffic) and Rust live-socket test (no delta within the test window).
AC-24 Error: a permission request whose runner disconnects. GIVEN agent Builder with runner A set to
      Asking (through `RunnerRegistry::set_state`) and runner B Idle WHEN A's socket closes THEN A's
      row reads Disconnected with "connection lost", Builder reads Idle (from B), and when A
      reconnects it reads Starting, then Idle, never Asking. GIVEN A's old `generation` calls
      `set_state` after the close THEN it writes nothing and returns false.
      Verify by: Rust live-socket test; unit test of the `useAgentPresence` rule.
AC-25 Error: host restart. GIVEN runners set to Working and Asking WHEN the host restarts THEN every
      row reads Disconnected "host restarted", no state survives, and each reconnect reads Starting,
      then Idle. Rows of removed agents are deleted by the same sweep (AC-6).
      Verify by: Rust test of the startup sweep with a fresh registry; live check on dev with
      `just deploy-dev`.
AC-26 As a member, I want one state per agent, so that an agent with many runners reads at a glance.
      GIVEN Builder with runners Idle, Working and Disconnected THEN Builder reads Working. GIVEN
      Starting and Idle THEN Starting. GIVEN Asking and anything THEN Asking. GIVEN only Disconnected
      THEN Disconnected. GIVEN no runner THEN no label and no state. Labels are each distinct
      `key=value` of its runners, sorted.
      Verify by: unit test of `useAgentPresence`; story "many runners".
AC-27 Settings → Agents shows the state beside the labels at 375 and 1280, light and dark: each state
      has its icon and word, Working pulses only under `motion-safe`, a long name truncates with a
      tooltip, many labels wrap, no counters, no axe violations. A state change re-renders only the
      changed row.
      Verify by: stories (one per state, no runner, many runners, long name), a Perf story,
      screenshots, `just verify`.
```

## Phases and tasks

1. **Schema** (blocks everything)
   - 1.1 The user approves the `runners` table above; add Runner, Runner label and the "Agent state" entry proposed above to `GLOSSARY.md`; migration and `Runner` model. Add `runner` to `RESERVED_SLUGS`.
2. **Endpoint and presence** (after dn-vn7 tasks 1.1, 2.1 and 2.3)
   - 2.1 `RunnerRegistry` singleton with `starting`, `state` and `set_state`, `RunnerConfig`, `AgentState`, `AcpTraffic`, hello parsing and validation (AC-10, AC-22, AC-23 `AcpTraffic` half).
   - 2.2 `/runner/ws`: auth checks, ping loop, `initialize`, connect transaction with find-or-create of the agent by name and the row, registration transaction, the `runners` arm in `hub::load`, disconnect transaction, replace, close codes, reason forms; the Starting mark at upgrade, `AcpTraffic` fed from both directions, publish on a state change, `state` in `RunnerView` (AC-1, AC-2, AC-3, AC-7, AC-8, AC-9, AC-11, AC-12, AC-13, AC-20, AC-21, AC-23 socket half, AC-24).
   - 2.3 Startup sweep in `serve.rs`, which also deletes rows of removed agents (AC-6, AC-25). List and delete API with `state`; both agent removal paths delete the agent's runners in their transaction (AC-15, AC-16).
3. **Runner binary** (can run in parallel with 2 against a fake host)
   - 3.1 The user approves the dependencies; confirm versions and the TLS feature; add `[workspace]`, `[workspace.lints]`, `--workspace` in the `justfile`, and the `runner/` crate with options (`--agent`, `--name`) and the URL rule (AC-18, AC-19).
   - 3.2 Connect first, spawn after upgrade, the pipe, ping watch, backoff, exit codes (AC-4, AC-5, AC-18).
4. **UI kit**
   - 4.1 `PresenceLabel` and the `AgentState` type in `packages/kit`, five states, with a story for each state.
5. **UI page**
   - 5.1 `useAgentPresence` (the most-active rule and the agent's labels), runners query and live-sync registration for model `runners` (AC-26).
   - 5.2 Runners page: list, label filter, delete dialog, empty/loading/error stories; Settings nav item; the label in the delegate picker; `AgentsSection` with labels and state (AC-2, AC-14, AC-15, AC-17, AC-27). The page stories are the mockups the user approves before wiring.
6. **Live test**
   - 6.1 On dev (`just deploy-dev`): real Claude Code and Codex through `denrei-runner` with a personal API key; confirm `initialize` replies (the assumed ACP fact); kill the runner, kill the agent, restart the host, revoke the key; watch Settings → Agents read Starting, Idle and Disconnected (AC-1 to AC-9, AC-21, AC-25).
   - 6.2 `FEATURES.md` gets one line: agent runner, presence and agent state.

## Not building now

- Sending work: `session/new`, `session/prompt`, the live transcript, permission requests, and `fs/*` and `terminal/*` client methods. The next epic. It adds the `agent-client-protocol` crate and decides what happens to a running agent session when the socket drops.
- Storing which person connected a runner: no screen or rule reads it.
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
- Sending prompts, holding permission requests open for a member to answer, a cap on open agent requests, and coalescing state publishes: the next epic, which makes Working and Asking reachable outside tests.
- A "since" time per agent on the Agents page: the Runners page shows it per runner.

## Contradictions found while planning

- `docs/spec/agents-and-delegation.md:28` describes a different runner (`denrei agent run`, spawns `claude -p` per session, reports through MCP). This plan supersedes it. The spec line needs an update when this epic is approved; this plan does not edit it.
- `agent-access.md` says the `denrei login` and `denrei token` commands "run before the app boots". `src/main.rs:8` boots the whole app first, so those commands need a split like the runner's. This plan needs neither: it takes a personal API key from the environment.
- The first brief named the binary `denrei runner`. A subcommand of the server binary would boot Postgres, so the binary is `denrei-runner`.

## Open questions

- ~~Separate crate or subcommand of the server binary?~~ Separate crate `runner/` (the server binary needs Postgres, `src/main.rs:8`).
- ~~Which token does the runner use?~~ A personal API key only (credentials authenticate a person); access tokens expire in 1 h and die on refresh.
- ~~How does an agent come to exist?~~ The runner sends its name; the host finds or creates it per workspace in the connect transaction, before `initialize` (user, 2026-12-07; moved before `initialize` 2026-12-08).
- ~~Who connected the runner?~~ Not stored; no AC needs it.
- ~~Where does the key go?~~ `Authorization` header over wss; the runner reads `DENREI_TOKEN`.
- ~~Where do labels travel, given the pipe carries only JSON-RPC?~~ A `Denrei-Runner` upgrade header.
- ~~Server or client label filter?~~ Client, bounded list; GIN later.
- ~~Store `connection_id`, `last_seen_at`, `created_at`?~~ No (see schema).
- ~~Does the agent survive a reconnect?~~ No, a fresh agent per connection.
- ~~Who may delete a runner?~~ Owner and admin, only when disconnected.
- ~~Rename a runner?~~ No.
- ~~Which nav home?~~ Settings, Administration.
- ~~Does a read-only key count?~~ No: write scope required (the connect can create an agent).
- ~~How is a revoked key noticed?~~ Polling on the ping tick.
- ~~What does the runner print on success?~~ "connected to <host>"; the agent's `initialize` result shows in Denrei.
- ~~Fold online and disconnected into `AgentState`?~~ Yes in the view and the UI. The `runners.status` column stays as approved (no schema change); the requirement does not need it to change.
- ~~Which state shows for an agent with several runners?~~ The most active: Asking > Working > Starting > Idle > Disconnected.
- ~~Does Starting show on a first connect?~~ Yes: the agent and the row are created at connect, before `initialize`. A failed handshake leaves both, shown as Disconnected (user, 2026-12-08).
- ~~Can an admin delete a Starting row, given `register()` then finds no row (dn-dmp.12)?~~ No: DELETE returns `409` while the runner's key is in `RunnerRegistry.starting`, checked under `lock_workspace`. `register()` stays an update; a missing row means the agent was removed while Starting and closes `4403`. An upsert would re-insert a row for a removed agent and could pass a cap filled meanwhile (lead, 2026-12-08).
- Open for the user: the `runners` schema, the dependency table, and the binary name `denrei-runner` (versus a `denrei runner` subcommand, which needs the pre-boot split described above).

## Self-consistency check (2026-12-07, after review fixes)

- Constants named in prose and flows all appear in a code block: `PING_EVERY`, `HEARTBEAT_TIMEOUT`, `INITIALIZE_TIMEOUT`, `MAX_RUNNER_FRAME_BYTES`, `MAX_MESSAGES_PER_SECOND`, `MAX_SOCKETS_PER_CONNECTION`, `MAX_RUNNERS_PER_AGENT`, `MAX_RUNNERS_PER_WORKSPACE`, `MAX_LABELS`, `MAX_HELLO_BYTES`, `MAX_CLOSE_REASON_BYTES`, `MAX_INFO_CHARS`, `MAX_RESPONSE_ID_BYTES` (host block); `RECONNECT_FIRST_DELAY`, `RECONNECT_MAX_DELAY`, `BACKOFF_RESET`, `PING_TIMEOUT`, `CLOSE_WAIT`, `MAX_LINE_BYTES` (runner block). Prose "ping_every", "heartbeat timeout" and "initialize_timeout" are the `RunnerConfig` fields.
- Types: `Runner`, `RunnerView`, `AgentInfo`, `RunnerKey`, `RunnerHandle`, `RunnerRegistry`, `RunnerConfig`, `RunnerHello`, `Options` are each used in the prose and defined in code. `RunnerStatus` and `RunnerPolicy` no longer exist anywhere. `generation` is in `RunnerHandle` and used in flows 3 and 7. `sockets` is used in check 5.
- Table columns match `Runner`: `id`, `workspace_id`, `user_id`, `name`, `labels`, `agent_info`, `status`, `status_reason`, `status_changed_at`; `RunnerView` maps `id` to `runner_id`. `RunnerHello.labels` is a list of `key=value` strings and becomes the `labels` object.
- Close codes and statuses used in flows and ACs (1000, 1003, 1009, 1011, 4401, 4409, 4422, 4429, 400, 401, 403, 429) all appear in the table; `1000` is sent by the runner only. The unused 4400 and host `1000` are gone; 4403 returned on 2026-12-07 for a removed agent.
- Reasons used in flows and ACs ("connection lost", "heartbeat timed out", "token revoked or expired", "host restarted", "replaced by a new connection", "too many runners", "agent did not initialize", "runner stopped", "agent exited (code N)", "agent killed by signal", "runner closed") are all in the stored-reasons paragraph or the `4422` paragraph. "replaced by a new connection" is the close reason sent with `4409` and is not stored on the row.
- Each AC maps to a task: AC-1 to 2.2 and 6.1; AC-2 to 2.2, 5.2; AC-3 to 2.2; AC-4 to 2.2, 3.2; AC-5 to 3.2; AC-6 to 2.3; AC-7 to 2.2; AC-8 to 2.2; AC-9 to 2.2; AC-10 to 2.1; AC-11, 12, 13 to 2.2; AC-14, 15, 17 to 5.2; AC-15, 16 to 2.3; AC-18 to 3.1, 3.2; AC-19 to 3.1.
- Rework check 2026-12-07: `RunnerHello.agent` is used by the hello validation, check 3 and 4, flow 1 and AC-20; `MAX_SOCKETS_PER_AGENT` became `MAX_SOCKETS_PER_CONNECTION` everywhere; `4403` is back in the close table (agent removed) and used in flow 6 and AC-7; no text says "agent key" or "acts as an agent". The `runners` schema is unchanged: `user_id` is the agent found or created by name, and the composite foreign key still holds because the membership is created in the same transaction.
- dn-vn7 consistency: keys are personal, made in Settings → API keys with a scope; `read` tokens get 403 on non-GET `/api` (the delete endpoint); `/ws` stays session-only (the runner has its own endpoint); a token's `resource` may be `<APP_URL>` or `<APP_URL>/mcp` (the runner endpoint reads no `resource`).
- Agent state check 2026-12-08: every new name in the prose is defined in a code block, and every new field is used in the prose. Rust: `AgentState` (5 variants, the same 5 words as the TS `AgentState`, the glossary proposal and the color table), `RunnerHandle.state`, `RunnerRegistry.starting`, `RunnerRegistry::state` and `set_state` (connections, flows 3 to 5 and 11, AC-24), `AcpTraffic` with `prompts`, `permissions`, `host_sent`, `agent_sent` and `state` (agent state rules, flow 11, AC-22, AC-23), `RunnerKey` now `pub` and `Hash` because `set_state` takes it in tests. `RunnerView.status` became `state`; no text reads a `status` field from the view, and every remaining `online` names the `runners.status` column, which is unchanged. TS: `AgentState` and `PresenceLabelProps` (kit), `RunnerData` (mirrors `RunnerView` field by field), `AgentPresenceData` and `STATE_ORDER` (`useAgentPresence`, AC-26), `AgentData.labels` and `.state` (Agents mockups, AC-27). The words "Online" and "○" are gone from the mockups and ACs. The multi-runner order is the same in Decided, flow 11, the UI types and AC-26. New ACs map to tasks: AC-21 to 2.2, 6.1; AC-22 to 2.1; AC-23 to 2.1, 2.2; AC-24 to 2.2, 5.1; AC-25 to 2.3, 6.1; AC-26 to 5.1; AC-27 to 5.2. No constant was added: the id rule reuses `MAX_RESPONSE_ID_BYTES`, and publishes are bounded by `MAX_MESSAGES_PER_SECOND`.
- Rework check 2026-12-08 (agent created at connect): the connect transaction (find or create the agent, row caps, insert the row as `disconnected` if absent, `starting`, `record_change`) is named the same in connections, Decided, check 5, flows 1, 4 and 11, AC-20, AC-21 and task 2.2; the registration transaction no longer finds or creates the agent and upserts the row as `online`. No text says a failed `initialize` creates no agent or no row; AC-11, AC-12 and AC-20 say the agent and the row stay, Disconnected. The `runners` schema is unchanged: a row inserted as `disconnected` with no reason passes the status check. No type changed. The first task adds the "Agent state" glossary entry (task 1.1).
- Removed-agent check 2026-12-08: "the removal deletes the agent's rows" is named the same in Decided (polling), the schema rationale, flows 5, 6 and 10, the API table and note, Security (Policy), AC-7, AC-15 and task 2.3; no text still says the ping tick or flow 6's `4403` close deletes the row. The sweep's `Delete` arm is in flow 5, AC-6, AC-25 and task 2.3. Names used exist: `lock_workspace`, `record_change`, `MAX_RUNNERS_PER_WORKSPACE`, `RunnerRegistry.starting` (host block), `workspace_members.removed_at` (current table). No type, constant or close code changed; AC-6, AC-7, AC-15 and AC-25 keep their tasks (2.3, 2.2, 2.3 and 5.2, 2.3).
- dn-dmp.12 check 2026-12-08: "409 while Starting" (key in `RunnerRegistry.starting`, under `lock_workspace`) is named the same in flow 10, the API table, Security (Policy), AC-15 and Open questions; "a missing row closes `4403`" is the same in Architecture (registration transaction) and flow 1 step 5, and `4403` keeps its close-table meaning (the agent was removed). Only the earlier dated rework check still says the registration transaction upserts, as a record of that day; the remaining "upsert" words (schema rationale, AC-5) name the reconnect insert of the connect transaction. No type, constant or close code changed; AC-15 keeps tasks 2.3 and 5.2.

## Review record

- 2026-12-07: draft by a sonnet worker from the user-approved idea.
- 2026-12-07: agy neon (gemini-4-neon-high) 2026-12-07: 33 findings, 29 fixed, 4 rejected.
  - Fixed: 1 (agent keys only), 2 (`runners` model and `hub::load` arm), 3 (runner prints "connected to <host>"), 4 (pending until initialize; transitions serialized by the workspace lock), 5 (ping loop at upgrade), 6 (socket cap including pending; row caps re-checked under the lock; no per-IP throttle added, the cap bounds the cost), 7 (sliding one-second window), 8 (HTTP statuses and close codes reconciled), 9 (`id` primary key), 10 (no `RunnerPolicy`), 11 (workspace lints and `--workspace`), 12 (delete under the workspace lock; 404), 13 (row deleted when the agent was removed), 14 (key-only, no CORS, hello parsing, control characters), 15 (123-byte reasons, allowlist, close wait), 16 (connect before spawn), 17 (initialize loop, optional `agentInfo`, id bound), 18 (dependency table; hostname and random crates dropped), 19 (existing hue token; assignee removed), 20 (`RunnerConfig`), 21 (checks, composite foreign key, rationale; the partial index was not added because the table is small), 22 (sweep grouped per workspace; host-shutdown close removed), 23 (order by name and id; workspace cap), 24 (bounded line reader), 25 (AC-10 split into AC-10 and AC-11), 26 (paths, behavior and line citations), 31 (live-socket test, `agent_info` fallback), 32 (`128 + signal`), 33 (enum removed, `created_at` dropped, wording, nav, constants list).
  - Rejected: 27 (drop presence in pickers): the user's brief asks for presence where agents appear. Applied the useful part: no dot on the avatar, a `PresenceLabel` only in the delegate picker and the agents list, hook mounted only there. 28 (defer delete): without delete, dead rows fill the per-agent cap; applied the `200 { sync_id }` fix. 29 (push close, no polling): polling is one place and a 15 s window; a push couples three dn-vn7 revoke paths. 30 (one shared client crate): dn-vn7 has not placed its commands; recorded in "Not building now".
  - Adversarial review of the fixes themselves: not run.
- 2026-12-07: user reworked agent identity (bd memory `agent-identity-model`): personal key, agent found or created by name at connect, no agent keys. Plan edited by the lead.
- 2026-12-08: user added agent state (bd memory `agent-state-approved`): Starting, Idle, Working, Asking, Disconnected, worked out by the host from relayed ACP traffic, in memory, over hub sync, shown on Settings → Agents. Plan edited by an opus worker: Goal, User answers, Current state, Glossary proposal, Architecture, Decided, host-side types, the runner connection, flows 1, 3, 4, 5 and new flow 11, API, UI (label, colors, types, Agents mockups), Security, AC-1, AC-2 and new AC-21 to AC-27, phases, Not building now, Open questions, Self-consistency. Adversarial review of the change: not run.
- 2026-12-08: user decided to create the agent and the runner row at connect, before `initialize`, so Starting shows on a first connect; a failed handshake leaves both, Disconnected. Task 1.1 adds the "Agent state" glossary entry. Plan edited by an opus worker; the open question on Starting is closed.
- 2026-12-08: lead decided, during task 2.3 (dn-dmp.4), that every path that removes an agent's membership deletes its runner rows in the same transaction with a `Delete` change each, and that the startup sweep also deletes rows of removed agents. Reason: the list hides those rows (API, AC-15), so no client could reach or delete them, yet they still counted toward the 200-runner cap. Changed: Decided (polling), schema rationale, flows 5, 6 and 10, API, Security (Policy), AC-6, AC-7, AC-15, AC-25, task 2.3, Open questions (dn-dmp.12), Self-consistency. Plan edited by an opus worker; adversarial review of the change: not run.
- 2026-12-08: lead decided dn-dmp.12: DELETE returns `409` while the runner's key is in `RunnerRegistry.starting`, and `register()` stays an update that closes `4403` on a missing row. Reason: an upsert would re-insert a row for an agent removed while Starting and could pass a filled cap. Changed: Architecture (registration transaction), flows 1 and 10, API table, Security (Policy), AC-15, Open questions, Self-consistency. Plan edited by an opus worker; adversarial review of the change: not run.
- 2026-12-08: the user approved the Runners page as built: the label filter is one toggle chip per `key=value` (several chosen = AND, a check mark on chosen chips, group accessible name "Filter by label", no visible caption), not a dropdown. Changed: UI (both mockups, filter text), AC-14.
