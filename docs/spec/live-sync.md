# Activity log and live sync (WebSocket protocol)

Original spec sections: §4.14. Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`.

### 4.14 Activity, audit, live sync — P0

#### Activity log
- Append-only log of every entity change (actor, on-behalf-of, before/after). It powers activity feeds, the inbox, webhooks, loop triggers and undo. Its table is designed with issues.
- Live sync does not read it. Live sync needs only the workspace sync counter below.

#### Live sync
Every change one client, agent or job makes shows on every other open client within a frame or two. Online only: no offline mode, no local database, no queued edits. The principle comes from Linear's sync engine (as reverse-engineered in github.com/wzhudev/reverse-linear-sync-engine), without the parts that exist for offline use.

```mermaid
sequenceDiagram
  participant A as Tab A
  participant H as HTTP /api
  participant P as Postgres
  participant N as Hub (every node)
  participant B as Tab B
  A->>A: optimistic apply
  A->>H: PATCH /api/issues/I-7
  H->>P: tx: update row, last_sync_id + 1 (42), pg_notify
  H-->>A: 200 {issue, sync_id: 42}
  P-->>N: NOTIFY {workspace, 42, [Issue I-7 U]}
  N->>P: load I-7 once
  N-->>A: delta {42, [Issue I-7 U row]} → drop optimistic layer
  N-->>B: delta {42, [Issue I-7 U row]} → upsert
```

- **Mutations are HTTP.** `POST/PATCH/DELETE /api/...`: OpenAPI-typed, validated, behind policies, the same endpoints MCP and the CLI use. Every mutation response carries the `sync_id` of its transaction.
- **One counter per workspace.** Every transaction that changes workspace data calls `record_change(tx, workspace_id, changes)` as its last statement. It runs `UPDATE workspaces SET last_sync_id = last_sync_id + 1 RETURNING last_sync_id`, then `pg_notify('sync', {workspace_id, sync_id, changes: [{model, id, action}]})`. The row lock holds until commit, so a workspace's transactions commit in `sync_id` order and Postgres delivers the notifications in that order. `action` is `I` insert, `U` update or `D` delete. A change list that does not fit in 8 KB (bulk edits) is split into several notifications with the same `sync_id`.
- **Who receives what.** A socket belongs to one workspace and one user. It receives every change in its workspace, plus changes to models private to its user (inbox, notifications, an agent's own sessions). The check runs in memory from the membership loaded at connect.
- **Deltas go to every client that may see them, the sender included.** A tab confirms its own change when the delta with its `sync_id` arrives, not when the HTTP response arrives. This removes the race between an in-flight request and another person's change.
- **Full rows, loaded once per node.** One `PgListener` per process; it loads each changed row once and puts the delta on that workspace's `tokio::broadcast` channel, created when its first socket connects and dropped with its last. A row loaded after a later change is the newer row; applying a row twice is harmless.
- **Client.** Deltas upsert or delete rows by id in the TanStack DB collections; rows not loaded are ignored. A mutation handler keeps its optimistic state until its `sync_id` arrives. A delta that arrives while a query for that collection is fetching makes the query fetch once more when it ends.
- **Reconnect refetches.** `hello` returns the current `last_sync_id`; a client that is behind refetches its active queries. `resync` does the same: the server sends it after its listener reconnects and when a socket's broadcast receiver lags.
- **Protocol** (WebSocket at `GET /api/workspaces/{slug}/ws`, JSON frames, `v:1`): client → server `auth{token}` (the first frame; cookie sessions skip it). Server → client `hello{sync_id}`, `delta{sync_id, changes: [{model, id, action, data}]}`, `resync{reason}`. Keep-alive is WebSocket ping frames from the server every 25 s (Cloudflare closes idle sockets at 100 s).
- **Auth.** A cookie session or the `auth` token, never in the URL; `Origin` must match `APP_URL`; the member must be active in the workspace. The server closes every socket after 15 minutes and the client reconnects, which re-checks the session. Disabling a member closes that member's sockets at once.
- **Limits.** 20 sockets per user and 4 KB per client frame; over either, the socket closes.
- **Client UI.** Reconnect with jittered exponential backoff; a quiet "offline" pill after 5 s disconnected; mutations while disconnected fail with a toast.
- **Ephemeral messages** (P1, with the features that use them): presence, typing, and agent `thought`/`action` activity marked `ephemeral`. They go through `pg_notify('ephemeral', …)` up to 8 KB, carry no `sync_id`, are not stored, and are lost while a socket is down. Client → server `presence{state}` joins the protocol then.
