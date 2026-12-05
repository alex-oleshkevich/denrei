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
- **One counter per workspace.** Every transaction that changes workspace data calls `record_change(tx, workspace_id, changes)` as its last statement. It runs `UPDATE workspaces SET last_sync_id = last_sync_id + 1 RETURNING last_sync_id`, then `pg_notify('sync', {workspace_id, sync_id, changes: [{model, id, action}]})`. The row lock holds until commit, so a workspace's transactions commit in `sync_id` order and Postgres delivers the notifications in that order. A rollback returns the number. `action` is `I` insert, `U` update or `D` delete.
- **Deltas go to every client, the sender included.** A tab confirms its own change when the delta with its `sync_id` arrives, not when the HTTP response arrives. This removes the race between an in-flight request and another person's change.
- **Full rows, loaded once per node.** The notification holds ids only (the 8 KB limit). Each node loads each changed row once and sends the same serialized delta to its sockets. A row loaded after a later change is the newer row; applying a row twice is harmless. A transaction with more changes than fit in one notification sends several with the same `sync_id`.
- **Who receives what.** A socket belongs to one workspace and one user. It receives every change in its workspace that the user may see, plus changes to the user's own private models (inbox, notifications). The check runs in memory from the membership loaded at connect. A membership change for that user reloads it, or closes the socket with `revoked` when the member is disabled. There are no topic subscriptions.
- **Reads carry `sync_id`.** A list or detail response returns the workspace `last_sync_id` read in the same snapshot. While a read is in flight, the client holds incoming deltas for that collection and applies only those newer than the response's `sync_id`.
- **Reconnect refetches.** `hello` returns the current `last_sync_id`. If the client is behind, it refetches its active queries; mutations waiting for their `sync_id` resolve when the refetch ends. A node whose listener connection drops sends `resync` to its sockets, which refetch the same way.
- **Client.** WebSocket deltas write straight into the TanStack DB collections (upsert by id, delete on `D`); rows not loaded are ignored. A mutation handler keeps its optimistic state until its `sync_id` arrives.
- **Protocol** (JSON frames, `v:1`):
  - client → server: `auth{token}` (first frame, and again on every token refresh), `ping`.
  - server → client: `hello{sync_id}`, `delta{sync_id, changes: [{model, id, action, data}]}`, `resync{reason}`, `pong{sync_id}`.
- **Auth.** A cookie session or the token in `auth`, never in the URL. `Origin` must match `APP_URL`. The socket closes with 4401 when its token expired more than 60 s ago without a fresh `auth` (a Clerk session token lives about 60 s); cookie sessions are rechecked once a minute in one query per node.
- **Limits.** 20 sockets per user, 4 KB per client frame, client frames rate-limited. A socket whose broadcast receiver lags is closed and resumes by refetch.
- **Heartbeat.** `ping` every 25 s (Cloudflare closes idle sockets at 100 s); reconnect with jittered exponential backoff; a quiet "offline" pill after 5 s disconnected; mutations while disconnected fail with a toast.
- **Deploys.** On shutdown the server closes sockets with 1012; clients reconnect to another node and refetch.
- **Ephemeral messages** (presence, typing, agent `thought`/`action` with `ephemeral`): `pg_notify('ephemeral', …)` up to 8 KB, no `sync_id`, lost if the socket is down. P1.
