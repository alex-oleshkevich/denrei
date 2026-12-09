# Plan: View runner dialog

Status: draft, revised 2026-12-08 to the user's decisions. Extends `docs/plans/agent-runner.md` (approved; read it first). No schema change. No code yet.

## Goal

A member chooses **View** in a runner's ⋯ menu on Settings → Runners. A dialog shows the runner's agent: the agent, its title and version, the state, the labels, and the **agent options**: the models, the efforts and the modes the agent offers.

## User decisions (2026-12-08, bd memory `runner-view-decisions`)

- The agent options live **in memory only**, in `RunnerRegistry`, beside the agent state. No table, no column, no migration.
- The runner sends no machine name, and Denrei stores and shows none.
- Agents have labels only, no roles.
- UI: library first (`packages/kit`), menu items text only, no counters or badges, light and dark, 375 and 1280, a story for each state.
- The row is `[avatar][runner name][agent title+version] … [state][⋯]`, labels on line 2, ⋯ = View, Delete. This is built (`runner-rows.tsx`).

## Dependencies

**measured**: checked today in this repo or on this machine. **assumed (source)**: read at the named tag of the adapter's source, not run. No adapter was run (no network in the drafting session). Task 4.1 turns each assumed fact into a measured one.

| # | Fact | Tag | Where |
|---|---|---|---|
| F1 | The runner is a pipe: it never parses a line. The server sends `initialize` as the first frame and reads `agentInfo` from the reply. | measured | `runner/src/runner.rs:217-265`; `src/http/handlers/runner.rs:146`, `:219-232`, `:307-318` |
| F2 | The crate `agent-client-protocol` is not in `Cargo.lock`. This plan needs none: it sends one JSON frame and reads one reply, as `initialize` does. | measured | `grep -c agent-client-protocol Cargo.lock` = 0 |
| F3 | `initialize` returns `agentCapabilities.sessionCapabilities` with optional sub-objects; a present one means supported. | assumed (docs) | agentclientprotocol.com /protocol/initialization |
| F4 | `configOptions` is a list of `{ id, name, category?, type, currentValue, options }`. `options` is a flat list of `{ value, name }` or a list of groups `{ group, name, options }`. Reserved categories include `model`, `thought_level` and `mode`. The order is the agent's preferred order. | assumed (docs) | /protocol/session-config-options |
| F5 | claude-agent-acp v0.115.0 advertises `sessionCapabilities.options`. Its `agentInfo` is `{ name: "@agentclientprotocol/claude-agent-acp", title: "Claude Agent", version }`. | assumed (source) | `src/v1/acp-agent.ts:1978-2033` |
| F6 | claude-agent-acp answers the unstable `session/options { cwd }` with `{ modes, configOptions }`. It persists nothing and registers no session, but it runs the user's `SessionStart` hooks. It rejects a `cwd` that does not exist. | assumed (source) | `src/v1/acp-agent.ts:1728-1732`, `:2098-2128`, `:10661-10670` |
| F7 | claude-agent-acp's config options: `model` (category `model`), `effort` (category `thought_level`, the current model's efforts only), `mode` (category `mode`), and others (fast mode, agent) in other categories. | assumed (source) | `src/session-config-options.ts:130-230`, `src/session-effort.ts:144-175` |
| F8 | codex-acp v2.13.0 advertises `options`. Its config options are `model`, reasoning effort (`thought_level`, the current model's) and mode. | assumed (source) | `src/CodexAcpServer.ts:940-975`, `src/ModelConfigOption.ts:93`, `src/AgentMode.ts:154` |
| F9 | The ACP registry's current codex-acp is 2.13.0. | measured | `~/.local/share/zed/external_agents/registry/registry.json` |

## Current state (checked 2026-12-08)

- `RunnerRegistry` (`src/runner.rs:84-90`) holds `active: HashMap<RunnerKey, RunnerHandle>`. `RunnerHandle { generation, close, state }` (`:78-82`). `register` (`:123-138`) inserts a fresh handle with `state: Idle` and closes the replaced one with 4409. `unregister` (`:140-148`) removes the handle when the generation matches. `state` (`:156-166`) reads Idle/Working/Asking from the handle, Starting from `starting`, else Disconnected. `set_state` (`:168-176`) writes only when the generation matches.
- The registry is a process singleton (`src/runner.rs:92-95`). A server restart starts it empty; `sweep_runners` (`src/actions/runners.rs:118-152`, called at `src/console/serve.rs:55`) marks online rows disconnected. One server process is an approved ceiling (`agent-runner.md:146`).
- The socket task (`src/http/handlers/runner.rs`): `Registered { generation, runner_id, traffic, published }` (`:45-50`); `drive` (`:138-186`) with `initialize_deadline` (`:150`, `:180-182`); `handle_text` (`:188-239`) registers on the `initialize` reply (`:219-232`) and passes every other response to `AcpTraffic` (`:218`); `publish_change` (`:258-273`) calls `publish_state` only when the state changed.
- `src/actions/runners.rs`: `RunnerView` (`:27-38`) is built by `RunnerView::new` (`:52-72`), which reads `state` from the registry (`:67`). `runner_view` (`:74-89`) serves the hub; `runner_views` (`:91-116`) serves `GET /api/workspaces/{slug}/runners` (`src/http/handlers/runners.rs:20-30`). `agent_info` and `info_text` (`:203-222`) cap ACP text at `MAX_INFO_CHARS` 100 (`:18`) and reject control characters. `publish_state` (`:416-428`) records a `runners` `Update` change.
- The hub turns a `runners` change into a fresh `RunnerView` (`src/hub.rs:236-239`, inside `load` `:193-248`), so anything the registry holds reaches open browsers on the next change.
- `agent_info` (title, version) is stored in the `runners.agent_info` column, written by `register` (`src/actions/runners.rs:350-357`). It is unchanged by this plan.
- Runner hello: `{ agent, name, labels }` (`runner/src/runner.rs:201-215`; parsed at `src/runner.rs:233-271`). No machine name is sent or stored today.
- UI: `RunnerData` (`ui/src/features/settings/runners/runners-data.ts:8-18`) is a TanStack DB collection fed by live sync (`:24-46`). `runner-rows.tsx`: `getActions` (`:24-37`) has View disabled (`:25`) and Delete for managers; the menu always renders (`:75`); labels are `Pill`s in a wrapping span (`:53-61`). `RunnersSection.tsx` holds `deleting` state (`:35`) and renders the rows (`:101-106`).
- Kit: `DialogShell` (`packages/kit/src/components/app/dialog-shell.tsx:39-154`) has no height cap; its body (`:78`) does not scroll. `PropGroup` and `PropRow` (`properties.tsx:6-45`), `Pill` (`pills.tsx:30`), `PresenceLabel` (`presence.tsx:16`), `Person` (`people.tsx:85`), `Skeleton` (`components/ui/skeleton.tsx`).
- Prototype: `../tasktracker/ui/src/features/agents/AgentProfile.tsx:379-416` lays out agent details as a `PropGroup` of static `PropRow`s (`render={<div />}`). It has no runner dialog.
- Socket tests: `tests/runner_socket.rs` builds `RunnerConfig` with millisecond timeouts (`:48`); its fake agent replies to `initialize` without `agentCapabilities` (`:201-212`).

This plan adds: `options` on `RunnerHandle`, one `session/options` request per connection sent by the server, `agent_options` on `RunnerView` and `RunnerData`, the kit `PillList` and a scrolling `DialogShell` body, and a `RunnerDialog` block opened by View.

## Glossary change (to `GLOSSARY.md` before code)

```text
**Agent options**
: The models, efforts and modes an agent offers, as it reported them to the server when its
  runner connected. The server keeps them in memory while the runner is connected; they are gone
  when it disconnects or the server restarts. Efforts are those of the agent's default model.
  _Avoid_: capabilities (ACP's word for protocol features)
```

## Architecture

```
 runner (pipe)            server socket task                              RunnerRegistry (memory)
 hello {agent,name,labels} ─► connect: row, starting
                          ◄── initialize (id 1)
 agent ─ initialize reply ─►  register: row online ─────────────────────► handle {state Idle, options None}
                          ◄── session/options (id 2, cwd "/")             [only if sessionCapabilities.options]
 agent ─ reply (id 2) ────►  agent_options(reply) ─► set_options(gen) ──► handle.options = Some(..)
                              publish_state ─► hub load ─► RunnerView{agent_options} ─► browsers
                              no reply in initialize_timeout ─► set_options(gen, empty)
 socket ends ─────────────►  disconnect ─► unregister ──────────────────► handle removed (options gone)
```

How the pieces connect:

- On the `initialize` reply, `handle_text` registers as today. Then `offers_options(result)` decides: if the agent advertises `sessionCapabilities.options`, the server sends `options_request()` and sets `Registered.probe_until`; if not, it calls `save_options` with empty lists at once.
- A response with id `OPTIONS_ID` while `probe_until` is `Some` is the options reply. `agent_options(&message)` builds `AgentOptions`; `save_options` clears `probe_until`, calls `registry.set_options(key, generation, options)`, and on `true` calls `publish_state`. The reply is not passed to `AcpTraffic`.
- `drive` gets one more `select!` branch: `sleep_until(probe_until)` while `probe_until` is `Some`. It fires `save_options` with empty lists. The socket stays open; the state does not change.
- `RunnerView::new` reads `agent_options: registry.options(&key)`. The hub (`src/hub.rs:236`) and the list endpoint (`runner_views`) need no change.
- `registry.register` already builds a fresh handle per generation, so a reconnect or a replace starts at `options: None`. `unregister` removes the handle, so a disconnect drops the options. A server restart starts with an empty registry.

### Decided

- **Memory, not a column** (user). The options are a fact about the live agent process; a reconnect starts a new process (`agent-runner.md` flow 3), so they are re-read each connection anyway.
- **The server asks, the runner stays a pipe** (F1). No runner change and no hello change.
- **`session/options` only, once per connection, after registration.** It creates no session (F6), and both target adapters advertise it (F5, F8). Registration and Idle never wait for it.
- **`cwd` is `"/"`.** ACP needs an absolute path that exists on the agent's machine (F6); the server does not know the runner's directory, and the runner sends nothing about it. Ceiling: the agent answers with the user's settings, not a project's.
- **Cost of the request** (assumed; measured in 4.1): claude-agent-acp runs the user's `SessionStart` hooks once per connection, with `cwd` `/`. Server cost on the reply: one `record_change` transaction and one `hub::load`. Reconnects are bounded by the runner's backoff (1 s to 30 s).
- **Timeout reuses `RunnerConfig.initialize_timeout`** (60 s, tests use milliseconds). No new config field.
- **What is kept:** from `result.configOptions`, the first entry of category `model`, `thought_level` and `mode` whose `type` is `"select"`. Groups are flattened in order. Each choice keeps `value` as `id` and `name`. Everything else is ignored.
- **Untrusted reply caps:** at most `MAX_CHOICES` (50) per list, in the agent's order. `id` and `name` go through the existing `info_text` (100 chars, a control character drops the choice); an empty or non-string `id` or `name` drops the choice. The stored value is built from typed structs, never copied from the reply. Nothing from the reply is logged. The frame is already capped at 256 KiB (`src/http/handlers/runner.rs:22`).
- **A failed request is "none reported".** An error reply, a reply with no `result`, an agent that does not advertise `options`, or no reply in time all store empty lists. The dialog then says "None reported." in each section.
- **The live row carries the options, no new endpoint.** Cost: each `runners` delta (state changes, 2 per prompt turn in the next epic) grows by about 1 to 2 KB for Claude or Codex (assumed); the list grows the same per runner (at most 200). `registry.options` clones at most 150 short choices per view.
- **The replace race is closed by the generation.** `set_options` writes only when the generation matches, like `set_state`, so a replaced task's late reply is dropped.
- **The ⋯ menu is the same for every member**: View enabled for all, Delete for owner or admin, enabled only when Disconnected. Text only.

## Types

`src/runner.rs`:

```rust
#[derive(Clone, Serialize)]
pub struct AgentChoice {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Default, Serialize)]
pub struct AgentOptions {
    pub models: Vec<AgentChoice>,
    pub efforts: Vec<AgentChoice>,
    pub modes: Vec<AgentChoice>,
}

struct RunnerHandle {
    generation: u64,
    close: mpsc::Sender<Close>,
    state: AgentState,
    options: Option<AgentOptions>,
}

impl RunnerRegistry {
    pub fn options(&self, key: &RunnerKey) -> Option<AgentOptions>;
    pub fn set_options(&self, key: &RunnerKey, generation: u64, options: AgentOptions) -> bool;
}
```

`register` sets `options: None` in the new handle.

`src/actions/runners.rs`:

```rust
const MAX_CHOICES: usize = 50;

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
    status_changed_at: laravel::time::Timestamp,
}

pub fn agent_options(reply: &Value) -> AgentOptions;
```

`src/http/handlers/runner.rs`:

```rust
const OPTIONS_ID: i64 = 2;

struct Registered {
    generation: u64,
    runner_id: Uuid,
    traffic: AcpTraffic,
    published: AgentState,
    probe_until: Option<Instant>,
}

fn offers_options(initialize_result: &Value) -> bool;
fn options_request() -> Value;
async fn save_options(session: &Session, key: &RunnerKey, registered: &mut Registered, options: AgentOptions);
```

`offers_options` is `initialize_result.pointer("/agentCapabilities/sessionCapabilities/options").is_some()`. The frame, exact:

```json
{ "jsonrpc": "2.0", "id": 2, "method": "session/options", "params": { "cwd": "/" } }
```

`ui/src/features/settings/runners/runners-data.ts`:

```ts
export type AgentChoice = { id: string; name: string }
export type AgentOptionsData = { models: AgentChoice[]; efforts: AgentChoice[]; modes: AgentChoice[] }

export type RunnerData = {
    runner_id: string
    name: string
    agent_user_id: string
    agent_name: string
    labels: Record<string, string>
    agent_info: { name: string; title: string | null; version: string | null } | null
    agent_options: AgentOptionsData | null
    state: AgentState
    status_reason: string | null
    status_changed_at: string
}
```

`packages/kit/src/components/app/pills.tsx`:

```ts
export type PillListItem = { key: string; text: string; title: string }
export type PillListProps = { items: readonly PillListItem[]; className?: string }
```

`ui/src/features/settings/runners/RunnerDialog.tsx`:

```ts
export type RunnerDialogProps = { runner: RunnerData | undefined; onOpenChange: (open: boolean) => void }
```

`RunnerRowProps` gains `onView: (runner: RunnerData) => void`. `RunnersSection` holds `const [viewing, setViewing] = useState<string>()` (a `runner_id`) and passes `runners.find((runner) => runner.runner_id === viewing)`, so the dialog shows the live row.

## API shape

No new route. `GET /api/workspaces/{slug}/runners` and every `runners` delta carry one more field per runner:

```json
"agent_options": {
  "models": [{ "id": "default", "name": "Default (recommended)" }, { "id": "opus", "name": "Opus" }],
  "efforts": [{ "id": "low", "name": "Low" }, { "id": "high", "name": "High" }],
  "modes": [{ "id": "default", "name": "Default" }, { "id": "plan", "name": "Plan Mode" }]
}
```

`agent_options` is `null` while the request is pending (Starting, or Idle before the reply) and whenever the runner is Disconnected.

## UI

Library first:

| Piece | Where | Change |
|---|---|---|
| `PillList` | `packages/kit/src/components/app/pills.tsx`, stories in `pills.stories.tsx` (`Components/Pill`) | New. A wrapping `flex flex-wrap gap-1.5` of `Pill`s, each truncating with `title`. Moved from `runner-rows.tsx:53-61`, which then uses it. Stories: default, long content (100-char texts at 375). |
| `DialogShell` | `packages/kit/src/components/app/dialog-shell.tsx`, story in `dialog-shell.stories.tsx` | The dialog caps at `max-h-[76dvh]`: `DialogContent` gets `flex max-h-[76dvh] flex-col`, the wrapper `div`/`form` gets `flex min-h-0 flex-col`, and the body div (`:78`) gets `overflow-y-auto`. Header and footer stay. New story `TallContent`. |
| `RunnerDialog` block | `ui/src/features/settings/runners/RunnerDialog.tsx`, `RunnerDialog.stories.tsx`, title `Blocks/Runners/Runner dialog`, every story shown open | New. `DialogShell` with `secondary={{ label: "Close" }}` and no `primary`. Details ported from `AgentProfile.tsx:379-416`. |
| Row menu | `runner-rows.tsx:24-37` | View enabled, calls `onView`. |

Dialog content, top to bottom:

- Title: the runner name. No description.
- **Details** (`PropGroup`, static `PropRow`s with `render={<div />}`): the agent (`Person` size 16 and `agent_name`); `agent_info.title ?? agent_info.name` and the version (left out when `agent_info` is null); the state (`PresenceLabel`, `since` when Disconnected), with `status_reason` under it when Disconnected.
- **Labels**: `PillList` of `key=value`, sorted. Left out when there are none.
- **Models**, **Effort** (with the line "For the agent's default model."), **Modes**: `PillList`, the agent's order, text `name`, title `name (id)`. An empty list shows "None reported."
- When `agent_options` is null:
  - state Starting, Idle, Working or Asking: the three sections show `Skeleton` pills, with `aria-busy` on each section.
  - state Disconnected: the three sections are replaced by one line: "Denrei knows the models, efforts and modes only while the runner is connected."

No counters and no totals anywhere.

Mockup, 1280 (Idle, options reported); at 375 the same column, pills wrap:

```
┌ laptop ─────────────────────────────────────────────────────────── ✕ ┐
│ Details                                                              │
│   (B)  Builder                                                       │
│   ▣    Claude Agent 0.115.1                                          │
│   ●    Idle                                                          │
│ Labels                                                               │
│   [arch=arm64] [os=macos] [team=infra]                               │
│ Models                                                               │
│   [Default (recommended)] [Opus] [Sonnet] [Haiku]                    │
│ Effort                                                               │
│   For the agent's default model.                                     │
│   [Default] [Low] [Medium] [High] [Max]                              │
│ Modes                                                                │
│   [Default] [Accept Edits] [Plan Mode] [Auto] [Bypass Permissions]   │
│ ──────────────────────────────────────────────────────────────────── │
│                                                             [Close]  │
└──────────────────────────────────────────────────────────────────────┘

Disconnected                                   Loading (Starting, or Idle before the reply)
│   ⊗  Disconnected 12 min ago             │   │ Models  [░░░░░] [░░░░] [░░░░░░] │
│      agent exited (code 1)               │   │ Effort  [░░░░] [░░░░░]          │
│ Denrei knows the models, efforts and     │   │ Modes   [░░░░░░] [░░░░░░░]      │
│ modes only while the runner is connected.│
```

Stories (`Blocks/Runners/Runner dialog`, each at 375 and 1280, light and dark): Connected (options reported), Starting, Loading (Idle, options null), Disconnected (options unknown), None reported (empty lists), No agent info, Long lists (50 models with 100-char names, 16 labels, 64-char runner name), and `PerfOpen`.

## Flows

1. **Connect (Claude Code or Codex).** The runner connects; the row reads Starting; the dialog, if open, shows skeletons. The server sends `initialize`; the reply advertises `options`; registration sets the row online and the handle to Idle with no options (one delta: Idle, skeletons). The server sends `session/options` id 2. The reply arrives; `agent_options` builds the lists; `set_options` stores them; `publish_state` sends a delta; the open dialog fills without reopening.
2. **Agent without `session/options`.** Registration as in flow 1; the server sends nothing and stores empty lists at once; the dialog shows "None reported." in each section.
3. **The request fails or hangs.** An error reply or no `result`: empty lists at once. No reply within `initialize_timeout`: empty lists when the deadline fires. The state stays Idle and the socket stays open. Other agent messages follow the existing rules meanwhile.
4. **Disconnect.** `unregister` removes the handle; the disconnect transaction sends a delta; the dialog shows Disconnected, the time, the reason and the line "Denrei knows the models, efforts and modes only while the runner is connected."
5. **Reconnect.** A new generation starts with no options; flow 1 from registration.
6. **Replace (4409).** The newcomer registers a new generation; the old task's late options reply fails `set_options` (wrong generation) and is dropped.
7. **Server restart.** The registry starts empty; `sweep_runners` marks rows Disconnected; open dialogs show flow 4's line until each runner reconnects and flow 1 runs.
8. **A member views a runner.** Settings → Runners, ⋯, View. The dialog opens on the live row. Escape or Close closes it, and focus returns to ⋯. If the row is deleted while open, `runners.find` returns `undefined` and the dialog closes.

## Security

- **Untrusted text:** choices are capped per list, cut to 100 chars, and dropped on a control character or a non-string; the stored value is built from typed structs (Decided). React renders text only.
- **Scoping:** the options sit under the `RunnerKey` (workspace, agent, name) of the authenticated socket. The list and hub paths are unchanged, so `agent-runner.md` AC-16 still covers isolation.
- **An action on the developer's machine:** the request runs the agent's `session/options` once per connection, which in claude-agent-acp runs `SessionStart` hooks (F6). It sends no prompt (assumed; checked in 4.1).
- **Nothing new about the machine** is sent: no name, no directory, no environment.

## Acceptance criteria

```
AC-1  As a member, I want to see what a runner's agent offers, so that I know which models,
      efforts and modes I can ask it for.
      GIVEN runner "laptop" of agent Builder, Idle, whose agent reported options
      WHEN I choose ⋯ → View THEN a dialog titled "laptop" shows Builder, "Claude Agent 0.115.1",
      Idle, the labels, and the Models, Effort and Modes pills in the agent's order, each pill's
      title "name (id)".
      Verify by: story "Connected"; live check 4.1.
AC-2  As a developer, I want Denrei to ask my agent once and keep the answer in memory.
      GIVEN an agent whose initialize reply advertises sessionCapabilities.options WHEN it
      initializes THEN the server sends exactly one frame {"id":2,"method":"session/options",
      "params":{"cwd":"/"}}; after the reply, GET runners and the next runners delta carry
      agent_options with the reported lists; no runners column changes.
      Verify by: live-socket test in tests/runner_socket.rs.
AC-3  GIVEN an agent that does not advertise options WHEN it initializes THEN no session/options
      is sent and agent_options is {models:[],efforts:[],modes:[]}; the dialog shows
      "None reported." in each section.
      Verify by: live-socket test (the existing fake agent); story "None reported".
AC-4  GIVEN configOptions with categories model, thought_level and mode THEN each list comes from
      the first select entry of its category; grouped options are flattened in order; a boolean
      entry or an unknown category is ignored.
      Verify by: test of agent_options in tests/runner_options.rs.
AC-5  Error: untrusted reply. GIVEN 80 models THEN the first 50 are kept. GIVEN a 300-char name
      THEN it is cut to 100 chars. GIVEN a choice whose value or name is missing, empty, not a
      string, or holds a control character THEN that choice alone is dropped.
      Verify by: test of agent_options in tests/runner_options.rs.
AC-6  Error: GIVEN the options reply is an error, or has no result, or no reply comes within
      initialize_timeout THEN agent_options is three empty lists, the state stays Idle and the
      socket stays open.
      Verify by: live-socket test with a millisecond initialize_timeout.
AC-7  As a member, I want the dialog to fill in by itself.
      GIVEN the dialog is open on a runner that reads Starting, or Idle with null options, THEN
      the option sections show skeletons with aria-busy. WHEN the reply is stored THEN the
      sections fill without reopening.
      Verify by: stories "Starting" and "Loading"; live check 4.1.
AC-8  As a member, I want to be told plainly why a dead runner shows no options.
      GIVEN a runner that disconnects, or a server that restarts, THEN agent_options is null and the
      dialog shows "Denrei knows the models, efforts and modes only while the runner is
      connected." beside Disconnected, the time and the reason.
      Verify by: live-socket test (agent_options null after close); story "Disconnected";
      server restart in live check 4.1.
AC-9  GIVEN stored options WHEN the runner reconnects THEN agent_options is null until the new
      reply. GIVEN a replaced connection (4409) whose late reply arrives THEN it is dropped.
      Verify by: live-socket tests.
AC-10 As a member, I want long content to stay readable.
      GIVEN 50 models with 100-char names, 16 labels and a 64-char runner name THEN pills wrap,
      long names truncate with the full text in the title, the body scrolls while the header and
      footer stay, at 375 and 1280, light and dark, axe clean, no counters.
      Verify by: story "Long lists"; kit stories PillList long content and DialogShell TallContent;
      screenshots.
AC-11 As any member, I want to open View; only admins delete.
      GIVEN a member who is not owner or admin THEN ⋯ shows "View" enabled and no "Delete".
      GIVEN an admin THEN "View" and "Delete", Delete enabled only when Disconnected. Menu items
      are text only. WHEN the dialog closes (Escape or Close) THEN focus returns to ⋯.
      Verify by: play functions in runner-rows.stories.tsx and RunnersSection.stories.tsx.
AC-12 GIVEN the dialog is open WHEN that runner is deleted THEN the dialog closes.
      Verify by: RunnersSection story play function with the row removed.
AC-13 Opening the dialog reaches the next frame within 16.7 ms (p95); a runner delta re-renders
      only the changed row and the open dialog.
      Verify by: story PerfOpen.
AC-14 `just verify` passes with zero warnings; the existing socket tests pass unchanged.
      Verify by: `just verify`.
```

## Tasks

Builder: sonnet unless marked. Each names its files and its source section.

1. **Server**
   - **1.1** Add "Agent options" to `GLOSSARY.md`. `AgentChoice`, `AgentOptions`, `RunnerHandle.options`, `RunnerRegistry::options` and `set_options` in `src/runner.rs`. `MAX_CHOICES`, `agent_options()` (reusing `info_text`) and `RunnerView.agent_options` in `src/actions/runners.rs`. New `tests/runner_options.rs` for AC-4 and AC-5. Source: "Glossary change", "Types", "Decided" (what is kept, caps).
   - **1.2** The request in `src/http/handlers/runner.rs`: `OPTIONS_ID`, `Registered.probe_until`, `offers_options`, `options_request`, `save_options`, the reply branch in `handle_text`, the deadline branch in `drive`. Tests in `tests/runner_socket.rs` for AC-2, AC-3, AC-6, AC-8 (socket half), AC-9, AC-14. Depends on 1.1. Source: "Architecture", "Types", "Flows" 1 to 6.
2. **UI**
   - **2.1** Kit: `PillList` in `packages/kit/src/components/app/pills.tsx` with stories in `pills.stories.tsx`; `runner-rows.tsx:53-61` uses it. `DialogShell` scroll in `dialog-shell.tsx`, story `TallContent` in `dialog-shell.stories.tsx`. Screenshots at 375 and 1280, light and dark. Source: "UI" (library table), AC-10.
   - **2.2** `RunnerData.agent_options` and the `AgentChoice` and `AgentOptionsData` types in `runners-data.ts` (and the sample rows in `runners-data.test.ts`, `runner-rows.stories.tsx`, `RunnersSection.stories.tsx`). The `RunnerDialog` block in `RunnerDialog.tsx` with every story in "UI" in `RunnerDialog.stories.tsx`. Read `docs/ui/components/porting.md` and the `port-component` skill first. Screenshots at 375 and 1280, light and dark. Depends on 2.1; builds on mocks, no need to wait for 1.x. Source: "UI", "Types" (UI), AC-1, AC-3, AC-7, AC-8, AC-10, AC-13.
   - **2.3** Wire it: `runner-rows.tsx` View enabled with `onView`; `RunnersSection.tsx` holds `viewing` and renders `RunnerDialog` with the live row. Play functions for AC-11 and AC-12. Depends on 2.2. Source: "UI" (row menu), "Flows" 8.
3. **Docs** (haiku)
   - **3.1** Apply "Changes to agent-runner.md". Add to `FEATURES.md`: "Runner view: the agent's models, efforts and modes", Building at start, Built when 4.1 passes. Depends on 1.2, 2.3.
4. **Live check**
   - **4.1** `just deploy-dev`. Run `denrei-runner` with `npx -y @agentclientprotocol/claude-agent-acp` and with `npx -y @agentclientprotocol/codex-acp`, signed in. For each, record in Dependencies (turning F3 to F8 into measured): the advertised `sessionCapabilities`, the reply's categories and size, the time from Idle to filled options, that no session file appeared (`~/.claude/projects`, `~/.codex/sessions`) and no prompt was billed. Then kill a runner (AC-8), restart the server (AC-8), and open the dialog at 375 and 1280, light and dark. Depends on 1.2, 2.3.

## Changes to agent-runner.md (task 3.1)

- After the `initialize` paragraph: "After registration the server sends one `session/options` request and keeps the answer in the registry; see `runner-view.md`."
- `RunnerView` and `RunnerData`: add `agent_options`.

## Not building now (struck)

- ~~A column or table for the options.~~ User decision: memory only.
- ~~A machine name in the hello, the row or the dialog.~~ User decision: never sent, stored or shown.
- ~~Roles on agents.~~ User decision: labels only.
- ~~The runner sends the options in a new message.~~ The runner stays a pipe; the server is the ACP client.
- ~~`session/new` plus `session/close` as a fallback for agents without `session/options`.~~ It leaves a throwaway session and needs `sessionId` checks; both target adapters advertise `options` (F5, F8). Add it when a member runs an agent without `options`.
- ~~The legacy `modes.availableModes` and unstable `models.availableModels` fields.~~ Both target adapters send `configOptions` (F7, F8). Add them if 4.1 shows an agent that answers only with those.
- ~~Distinct "sign in needed" and "failed" states.~~ A failed request shows "None reported."; add a status if members get stuck on it.
- ~~A new `GET /runners/{id}` endpoint.~~ The live row carries the options (Decided).
- ~~Keeping the options across a disconnect or a server restart.~~ Memory only; the dialog says so.
- ~~Efforts per model, marking the current choice, choosing a model, effort or mode in the dialog.~~ Not asked for; choosing belongs to the sessions epic.
- ~~Asking again after a sign-in or on demand.~~ Restarting the runner asks again.
- ~~Fast mode, prompt capabilities, MCP transports, `loadSession`.~~ Not models, efforts or modes.

## Open questions

- ~~Where are the options stored?~~ `RunnerHandle.options`, in memory (user).
- ~~Who asks the agent?~~ The server (F1).
- ~~Which ACP method?~~ `session/options` only, when advertised.
- ~~Which `cwd`?~~ `"/"`.
- ~~What does a disconnected runner show?~~ The plain line of AC-8.
- ~~What does a failed request show?~~ "None reported." per section.
- ~~New endpoint or live row?~~ The live row.
- ~~Is running `SessionStart` hooks once per connection acceptable?~~ Yes: it is the cost of asking the agent at all; 4.1 measures it, and if a hook misbehaves, the fix is to ask on first View instead (a later change).

## Self-consistency check (2026-12-08)

- Constants: `OPTIONS_ID` 2 (Types, frame, AC-2); `MAX_CHOICES` 50 (Types, Decided, AC-5); `MAX_INFO_CHARS` 100 and `info_text` reused (`src/actions/runners.rs:18`, `:213`); the deadline is `RunnerConfig.initialize_timeout` (Decided, flow 3, AC-6).
- Types: `AgentChoice`, `AgentOptions`, `RunnerHandle.options`, `RunnerRegistry::options` / `set_options`, `RunnerView.agent_options`, `Registered.probe_until`, `offers_options`, `options_request`, `save_options`, `agent_options()`, `PillList` / `PillListItem`, `RunnerDialogProps`, `RunnerRowProps.onView`. Each is in a code block and used in Architecture, Flows or UI. TS `AgentOptionsData` mirrors `AgentOptions`; `RunnerData` mirrors `RunnerView` field by field.
- No word in this plan names a machine; no task touches `runner/`, the hello, or a migration.
- Each dialog state has a story and an AC: Connected (AC-1), Starting and Loading (AC-7), Disconnected (AC-8), None reported (AC-3), Long lists (AC-10), PerfOpen (AC-13). "No agent info" has a story; its row is left out per "UI".
- Each AC maps to a task: AC-2, AC-3, AC-6, AC-8, AC-9, AC-14 to 1.2; AC-4, AC-5 to 1.1; AC-1, AC-3, AC-7, AC-8, AC-10, AC-13 to 2.1/2.2; AC-11, AC-12 to 2.3; AC-1, AC-7, AC-8 live to 4.1.

## Review record

- 2026-12-08: first draft by an opus worker (stored columns, a machine name, sign-in states).
- 2026-12-08: revised by an opus worker to the user's decisions: memory only, no machine name, labels only. Dropped the migration, the hello field, the `session/new` fallback, legacy fields and the extra statuses; added the kit `PillList` and the scrolling `DialogShell`. Review: not yet run.
