# Steering a running ACP turn

Question: can a client deliver a new user message into a turn that is still running, for the two agents Denrei runs? Denrei's runner speaks ACP v1 (`ProtocolVersion::V1`, `runner/src/acp.rs:236`) through `agent-client-protocol` 5.7.0.

Pinned sources (shallow clones, read only, deleted afterward):

- ACP spec: [agent-client-protocol@7374b8d](https://github.com/agentclientprotocol/agent-client-protocol/tree/7374b8d6e362e3eefb06e36f46adb4c4d4b0afec), plus the local crate `agent-client-protocol-schema-1.23.1`.
- Claude adapter: [claude-agent-acp v0.117.1](https://github.com/agentclientprotocol/claude-agent-acp/tree/v0.117.1) (`b8e6226`).
- Codex adapter: [codex-acp v2.15.0](https://github.com/agentclientprotocol/codex-acp/tree/v2.15.0) (`08d5773`).

## Answer

Both adapters can steer, but only through a pre-standard extension request, `_session/steering`. Neither steers on an ordinary v1 `session/prompt`. A second v1 `session/prompt` queues behind the running turn in both.

## What the ACP spec says

- The v1 spec has no steer, queue or interrupt method. A search of `docs/protocol/v1` and `schema` finds no `steer` and no `_session/steering`. The only way to stop a turn is `session/cancel`, which ends the turn with stop reason `cancelled` ([prompt-turn.mdx:632-665](https://github.com/agentclientprotocol/agent-client-protocol/blob/7374b8d6e362e3eefb06e36f46adb4c4d4b0afec/docs/protocol/v1/prompt-turn.mdx#L632-L665)).
- The v1 spec does not say what an agent does with a second `session/prompt` while one runs. The text is silent (`prompt-turn.mdx`, no match for "concurrent" or "already").
- The v2 draft does define it: a client may send `session/prompt` in any state, the agent must not reject it for being busy, and it either inserts the prompt now or holds it and inserts held prompts in order. Whether insertion steers or starts new work is "up to the Agent" ([prompt-lifecycle.mdx:415](https://github.com/agentclientprotocol/agent-client-protocol/blob/7374b8d6e362e3eefb06e36f46adb4c4d4b0afec/docs/protocol/v2/prompt-lifecycle.mdx#L415)). Explicit steering and queueing capabilities are deferred to a later RFD ([acp-v2-preview.mdx:27,91](https://github.com/agentclientprotocol/agent-client-protocol/blob/7374b8d6e362e3eefb06e36f46adb4c4d4b0afec/docs/announcements/acp-v2-preview.mdx#L27)).
- `_session/steering` is a proposal, [PR #1261](https://github.com/agentclientprotocol/agent-client-protocol/pull/1261), cited by the Codex adapter ([docs/steering.md:5-7](https://github.com/agentclientprotocol/codex-acp/blob/v2.15.0/docs/steering.md#L5-L7)). It is not in the spec or the schema crate.
- Crate 5.7.0 has no typed steer message, but it has `UntypedMessage` (`src/jsonrpc.rs:5859`) and the `JsonRpcRequest` trait (`src/jsonrpc.rs:5462`), so a custom request can be sent. The runner would define the request and response types itself.

## claude-agent-acp 0.117.1

Steering: yes, with `_session/steering`.

- Registration: `.onRequest(STEER_METHOD, ...)` calls `agent.steer` ([src/v1/acp-agent.ts:12363](https://github.com/agentclientprotocol/claude-agent-acp/blob/v0.117.1/src/v1/acp-agent.ts#L12363)). The method name is `_session/steering` ([src/v1/steering.ts:8](https://github.com/agentclientprotocol/claude-agent-acp/blob/v0.117.1/src/v1/steering.ts#L8)).
- Capability: `initialize` returns top-level `_meta.steering = {supported: true}` ([acp-agent.ts:2047-2049](https://github.com/agentclientprotocol/claude-agent-acp/blob/v0.117.1/src/v1/acp-agent.ts#L2047-L2049)).
- Request: `{sessionId, prompt: ContentBlock[], _meta?: {steering?: {idleBehavior: "promptRequired"}}}`. Response: `{outcome: "injected" | "startedNewTurn" | "promptRequired"}` ([steering.ts:23-35](https://github.com/agentclientprotocol/claude-agent-acp/blob/v0.117.1/src/v1/steering.ts#L23-L35)).
- Mechanism: with an unsettled turn in the queue, `steer()` does not create a Turn. It pushes a user message onto the same streaming input of the running Claude SDK query ([acp-agent.ts:3604-3624](https://github.com/agentclientprotocol/claude-agent-acp/blob/v0.117.1/src/v1/acp-agent.ts#L3604-L3624)).
- Timing: priority is `next`, so Claude Code takes the message in at the next tool boundary without aborting generation. It uses `later` while a permission or elicitation is open ([src/steering-priority.ts](https://github.com/agentclientprotocol/claude-agent-acp/blob/v0.117.1/src/steering-priority.ts), [acp-agent.ts:3475-3492](https://github.com/agentclientprotocol/claude-agent-acp/blob/v0.117.1/src/v1/acp-agent.ts#L3475-L3492)). The steered message's output arrives as `session/update`. The original `session/prompt` settles only once a result answers the steer.
- Idle: with no turn running, the default starts a detached new turn (`startedNewTurn`). With `idleBehavior: "promptRequired"` it consumes nothing and returns `promptRequired`, so the client sends a normal prompt ([acp-agent.ts:3560-3590](https://github.com/agentclientprotocol/claude-agent-acp/blob/v0.117.1/src/v1/acp-agent.ts#L3560-L3590)).
- Plain second `session/prompt` on v1: it queues behind the current turn. `startTurn` pushes a new Turn and its message onto the same input ([acp-agent.ts:2961-2965](https://github.com/agentclientprotocol/claude-agent-acp/blob/v0.117.1/src/v1/acp-agent.ts#L2961-L2965)). `initialize` advertises `claudeCode.promptQueueing: true` ([acp-agent.ts:1964-1967](https://github.com/agentclientprotocol/claude-agent-acp/blob/v0.117.1/src/v1/acp-agent.ts#L1964-L1967)). The adapter's own doc confirms it: on v1 an ordinary prompt queues, the separate request steers ([docs/air-extensions.md:158-163](https://github.com/agentclientprotocol/claude-agent-acp/blob/v0.117.1/docs/air-extensions.md#L158-L163)).
- ACP v2: a busy `session/prompt` steers (same doc, line 158). The adapter serves v2 only if the client's `initialize` asks for version 2 or later; v1 clients get v1 ([src/serve.ts:52-62](https://github.com/agentclientprotocol/claude-agent-acp/blob/v0.117.1/src/serve.ts#L52-L62)).

## codex-acp 2.15.0

Steering: yes, with `_session/steering`, and it maps to Codex app-server `turn/steer`.

- Method and capability: `SESSION_STEERING_METHOD = "_session/steering"` ([src/AcpExtensions.ts:64](https://github.com/agentclientprotocol/codex-acp/blob/v2.15.0/src/AcpExtensions.ts#L64)); `initialize` returns `_meta.steering = {supported: true}` ([src/CodexAcpServer.ts:1114](https://github.com/agentclientprotocol/codex-acp/blob/v2.15.0/src/CodexAcpServer.ts#L1114)). The request and response types match Claude's, plus a `failed` outcome ([AcpExtensions.ts:153-168](https://github.com/agentclientprotocol/codex-acp/blob/v2.15.0/src/AcpExtensions.ts#L153-L168)).
- Dispatch: `case SESSION_STEERING_METHOD` calls `executeOrQueueSteeringRequest` ([CodexAcpServer.ts:1174-1175](https://github.com/agentclientprotocol/codex-acp/blob/v2.15.0/src/CodexAcpServer.ts#L1174-L1175)). Steers for one session run one at a time in arrival order ([docs/steering.md:43](https://github.com/agentclientprotocol/codex-acp/blob/v2.15.0/docs/steering.md#L43)).
- Mechanism: `steerTurn` sends `turn/steer` with `expectedTurnId` and the converted prompt items ([src/CodexAcpClient.ts:1875-1882](https://github.com/agentclientprotocol/codex-acp/blob/v2.15.0/src/CodexAcpClient.ts#L1875-L1882), [src/CodexAppServerClient.ts:693-694](https://github.com/agentclientprotocol/codex-acp/blob/v2.15.0/src/CodexAppServerClient.ts#L693-L694)). The turn id comes from the latest `turn/started` ([CodexAcpServer.ts:357](https://github.com/agentclientprotocol/codex-acp/blob/v2.15.0/src/CodexAcpServer.ts#L357)).
- Limits: it cannot steer a review or compact turn, or a turn already being cancelled ([CodexAcpServer.ts:3977-3981](https://github.com/agentclientprotocol/codex-acp/blob/v2.15.0/src/CodexAcpServer.ts#L3977-L3981), [src/CodexThreadErrors.ts:84](https://github.com/agentclientprotocol/codex-acp/blob/v2.15.0/src/CodexThreadErrors.ts#L84)). In those cases, or with no turn running, it returns `promptRequired` (opt-in) or starts a new turn.
- Plain second `session/prompt` on v1: it waits for the previous turn. `prompt()` takes a slot in a per-session turn-start FIFO and awaits the previous slot before running ([CodexAcpServer.ts:5532-5546](https://github.com/agentclientprotocol/codex-acp/blob/v2.15.0/src/CodexAcpServer.ts#L5532-L5546), [6024-6026](https://github.com/agentclientprotocol/codex-acp/blob/v2.15.0/src/CodexAcpServer.ts#L6024-L6026)).
- ACP v2: an ordinary busy `session/prompt` steers, and the response carries `messageId` once Codex records the message ([docs/steering.md:11-15](https://github.com/agentclientprotocol/codex-acp/blob/v2.15.0/docs/steering.md#L11-L15), [CodexAcpServer.ts:5749-5764](https://github.com/agentclientprotocol/codex-acp/blob/v2.15.0/src/CodexAcpServer.ts#L5749-L5764)).

## Fallback: cancel, then send the next prompt

Spec contract: after `session/cancel`, the agent aborts work, flushes updates, then answers the original `session/prompt` with `cancelled` ([prompt-turn.mdx:652-663](https://github.com/agentclientprotocol/agent-client-protocol/blob/7374b8d6e362e3eefb06e36f46adb4c4d4b0afec/docs/protocol/v1/prompt-turn.mdx#L652-L663)). The client sends the next `session/prompt` after that response.

Claude:

- `cancel` calls `query.interrupt()` on the live query and awaits it; it does not close the session ([acp-agent.ts:7875-7880](https://github.com/agentclientprotocol/claude-agent-acp/blob/v0.117.1/src/v1/acp-agent.ts#L7875-L7880), [8231](https://github.com/agentclientprotocol/claude-agent-acp/blob/v0.117.1/src/v1/acp-agent.ts#L8231)). The same query and conversation continue, so the next prompt runs in the same context. The adapter's own comment says `interrupt()` normally makes the SDK yield "within milliseconds".
- Worst case: a 30 s backstop forces the turn to `cancelled` if the SDK never yields, and warns that "a new session may be required" ([acp-agent.ts:558](https://github.com/agentclientprotocol/claude-agent-acp/blob/v0.117.1/src/v1/acp-agent.ts#L558), [8218-8227](https://github.com/agentclientprotocol/claude-agent-acp/blob/v0.117.1/src/v1/acp-agent.ts#L8218-L8227)).
- Prompts queued behind the cancelled one that were received before the cancel are cancelled too. A prompt received after the cancel runs after it ([acp-agent.ts:7950-7956](https://github.com/agentclientprotocol/claude-agent-acp/blob/v0.117.1/src/v1/acp-agent.ts#L7950-L7956)).

Codex:

- `cancel` marks the prompt cancelled and sends `turn/interrupt` ([CodexAcpServer.ts:6883-6905](https://github.com/agentclientprotocol/codex-acp/blob/v2.15.0/src/CodexAcpServer.ts#L6883-L6905)). Codex answers with `turn/completed`; status `interrupted` maps to stop reason `cancelled` ([CodexAcpServer.ts:497-498](https://github.com/agentclientprotocol/codex-acp/blob/v2.15.0/src/CodexAcpServer.ts#L497-L498)).
- A cancel right after a turn starts can race Codex's registration and get "no active turn". The adapter retries at 25, 50, 100, 200 and 400 ms, at most 775 ms of backoff ([CodexAcpServer.ts:454](https://github.com/agentclientprotocol/codex-acp/blob/v2.15.0/src/CodexAcpServer.ts#L454), [5598-5660](https://github.com/agentclientprotocol/codex-acp/blob/v2.15.0/src/CodexAcpServer.ts#L5598-L5660)). No other timeout is in the adapter; the settle time after that is Codex's.
- The adapter keeps the same thread id, so the next prompt goes to the same Codex thread. Whether Codex keeps the interrupted turn's items in the model context is app-server behavior that this adapter source does not show. Not verified.

Neither adapter documents the cancelled turn's partial output as dropped from context. For Claude the same query continues. For Codex, check with a live test before relying on it.

## What this means for Denrei

- Native steering needs one new request type in the runner: `_session/steering` sent with `UntypedMessage`, gated on the `_meta.steering.supported` flag from `initialize`. Use `idleBehavior: "promptRequired"` so a race with turn end leaves the message in Denrei's queue and Denrei sends a normal prompt. This changes the runner protocol only if the server and runner exchange a new message, so it needs the user's approval first.
- Claude steers at the next tool boundary, not at once. Codex inserts into the running turn.
- Without it, a queued Denrei prompt already works as v1 queueing in both adapters, but it runs only after the current turn ends.
- Cancel then prompt works in both and is the only path that stops work now.
- The `_session/steering` shape is a proposal (PR #1261); both adapters could change it, so pin the adapter versions.
