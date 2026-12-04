# Activity log, audit and live sync (WebSocket protocol)

Original spec sections: §4.14. Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`.

### 4.14 Activity, audit, live sync — P0
- Append-only event log for every entity change (actor, on-behalf-of, before/after) — powers activity feeds, inbox, webhooks, undo. Event id = monotonic per-workspace **sequence** (`seq`).
- **Reads/writes over HTTP, push over WebSocket.** Mutations stay `POST/PATCH/DELETE /api/...` (OpenAPI-typed, idempotent, same auth as everything else). One WebSocket per tab at `/ws` carries only server→client changes plus subscription control.

```mermaid
sequenceDiagram
  participant C as Client (tab)
  participant A as HTTP /api
  participant L as Event log (Postgres)
  participant W as WS hub
  C->>W: hello {token, workspace, lastSeq}
  W-->>C: replay events > lastSeq (or "resync")
  C->>W: subscribe ["project:MOB", "issue:MOB-12"]
  C->>A: PATCH /issues/MOB-12 {status} + Idempotency-Key, X-Client-Mutation-Id
  Note over C: optimistic apply
  A->>L: write row + event (seq 4812) in one tx
  A-->>C: 200 {issue, seq: 4812}
  L-->>W: NOTIFY ws:<workspace> 4812
  W->>L: load event 4812, check per-subscriber access
  W-->>C: event {seq 4812, clientMutationId} → dedupe own echo
  W-->>C2: event {seq 4812} → patch cache
```

- **Protocol** (JSON frames, versioned `v:1`):
  - client → server: `hello{token, workspaceId, lastSeq}`, `subscribe{topics[]}`, `unsubscribe{topics[]}`, `presence{topic, state}` (P1), `ping`.
  - server → client: `event{seq, topic, type, action, data, updatedFrom, actor, clientMutationId?}`, `resync{reason}`, `presence{…}` (P1), `pong`.
- **Topics**: `workspace` (always; sidebar counts, project list), `project:<key>` (lists/boards), `issue:<key>` / `epic:<id>` / `release:<id>` / `page:<id>` (detail views, comments), `inbox:<user>`, `session:<id>` (agent activity stream, incl. ephemeral), `agent:<id>` (runner work queue). Permission checked at subscribe and per event.
- **Ordering & resume**: the client stores `lastSeq` per workspace. On reconnect, the server replays events after it from the event log (window: 24 h / 10k events). Beyond that window it sends `resync` and the client refetches its active queries. Gaps in `seq` seen by the client also trigger a refetch.
- **Own writes**: every mutation carries `X-Client-Mutation-Id`; the HTTP response returns the resulting `seq`. The client confirms its optimistic state from the response and ignores the echoed event with the same id, so there's no flicker and no double-apply.
- **Fan-out across instances**: Postgres `LISTEN/NOTIFY` carries only `(workspace, seq)` (payload limit 8 KB); each node loads the event row once and fans out to its local sockets. No Redis.
- **Backpressure**: bounded send buffer per socket; a slow client is disconnected and resumes via `lastSeq`.
- **Auth**: token in `hello` (not in the URL); cookie session also accepted. Socket closed on token expiry or membership removal (`resync{reason:"revoked"}`).
- **Heartbeat**: ping every 25 s; client reconnects with jittered exponential backoff; UI shows a quiet "offline" pill after 5 s disconnected; mutations queue while offline (P1) or fail with a toast (P0).
- Ephemeral agent activities (`thought`/`action` with `ephemeral`) are pushed to `session:<id>` but not persisted beyond the latest one.
