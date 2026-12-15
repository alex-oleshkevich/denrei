# How mature self-hosted runners talk to their server: GitHub Actions, GitLab, Buildkite, Coder

Researched 2026-12-14 for `denrei-runner`: one outbound WebSocket, a local ACP agent, sessions dispatched by the server, prompts queued while the runner is offline. Sources are official docs and the runner code on GitHub (shallow clones of `main`, read 2026-12-14). Anything not confirmed in a primary source is marked **unverified**. Opinions are marked **Opinion**.

Repo shorthand: `GH` = https://github.com/actions/runner (paths under `src/`), `GL` = https://gitlab.com/gitlab-org/gitlab-runner, `BK` = https://github.com/buildkite/agent, `CD` = https://github.com/coder/coder.

## 1. Patterns that recur

- **The runner always dials out; the server never connects in.** GitHub (HTTPS 443 outbound only), GitLab (`POST /api/v4/jobs/request`), Buildkite (ping, or a streaming gRPC channel), Coder (agent connects to coderd, `agent/agent.go` `runLoop`). No system needs an inbound port on the developer machine.
- **Delivery is "hold a request open", not fast polling.** GitHub long-polls a message session (`GH Runner.Listener/MessageListener.cs`). GitLab's Workhorse parks the `jobs/request` for about 50 s and releases it when a Redis key changes (https://docs.gitlab.com/ci/runners/long_polling/). Buildkite polls on a server-supplied `ping_interval` and now also offers a streaming ping (`BK api/pings_streaming.go`). GitHub is also probing a runner WebSocket long poll (`GH Runner.Common/BrokerServer.cs`, `RunLongPollWebSocketProbeAsync`).
- **Handoff is a two-step claim, not "send and hope".** GitHub: message, then ack, then lock renewal. GitLab: 201 with a job, then job-token-scoped updates. Buildkite: ping names a job id, then `accept`/`acquire`, `start`, `finish`. The server keeps ownership until the runner proves it holds the job.
- **A held job has a lease that the runner must keep renewing.** GitHub renews the job request lock every 60 s and reads `LockedUntil` from the server. Buildkite agents send heartbeats and are marked lost after 3 minutes of silence. GitLab calls `touchJob` at a force-send interval when no trace was sent.
- **Credentials come in two tiers: a long-lived runner credential and a short-lived per-job credential.** Buildkite (agent token, session token, job token), GitLab (runner token `glrt-...`, `CI_JOB_TOKEN`), GitHub (runner RSA key and OAuth, then a job access token that becomes `ACTIONS_RUNTIME_TOKEN`). Only the per-job token is handed to user code.
- **Enrollment is a one-time exchange that yields a credential; the enrollment secret is not kept.** GitHub registration token to RSA key plus `.credentials`. GitLab authentication token created in UI or `POST /user/runners` (registration tokens are deprecated). Buildkite agent token shown once.
- **Logs are append-only with a server-confirmed offset.** GitLab `PATCH .../trace` with `Content-Range` and resync on 416. Buildkite chunks carry `sequence`, `offset` and `size`. Coder batches with a byte cap and a server-side limit flag. GitHub is the odd one out: it re-queues timeline records but drops failed console lines.
- **Cancel is cooperative first, then forced, and the runner learns about it by asking or being told.** GitHub sends `JobCancelMessage` (min 60 s grace, then kill). Buildkite agents poll job state for `canceling`, then SIGTERM then SIGKILL after `cancel-signal-timeout` (10 s default). GitLab reads cancel from the response of the next trace or job update.
- **Concurrency is a runner-side cap plus a server-side "one job per runner" rule.** GitLab `concurrent`, `limit`, `request_concurrency`. GitHub gives one job per runner process. Buildkite has one job per agent worker (`jobRunner.CompareAndSwap(nil, jr)`).
- **Docs tell you the runner is as trusted as the code that can reach it.** All three say: do not point a persistent runner at untrusted contributors, use ephemeral/one-job runners, containers or VMs, keep secrets off the host.
- **Reconnect uses jittered backoff and distinguishes retryable from fatal errors.** GitHub: 15-30 s then 30-60 s, fatal on "not found", "access denied", "unauthorized". Buildkite: `IsRetryableStatus`, and an unrecoverable ping error stops the agent. Coder: `retry.New(100ms, 10s)`.

## 2. GitHub Actions self-hosted runner

### Enrollment and auth
- A short-lived registration token (or a PAT that mints one) is exchanged at `actions/runner-registration`; the runner generates an RSA key pair, sends only the public key, and the server creates the agent. `GH Runner.Listener/Configuration/ConfigurationManager.cs`.
- Files written: `.credentials` (OAuth scheme record: client id, authorization URL) and `.runner` (settings: URLs, pool and agent ids, work folder); `GH Runner.Common/HostContext.cs`. The RSA parameters live in `.credentials_rsaparams` (`GH Test/L0/TestHostContext.cs`); on Linux the key file is `chmod`ed by `GH Runner.Listener/Configuration/RSAFileKeyManager.cs`. The runner signs its token request with the private key, so a copied `.credentials` alone is not enough. Treat the exact permission bits as **unverified**.
- Name rules: registering a name that exists fails ("A runner exists with the same name") unless `--replace`, which swaps in a new public key; unattended mode throws `TaskAgentExistsException` (`ConfigurationManager.cs`).
- Unconfigure asks for a removal token, deletes the server record, then deletes the local credentials and key.
- **Ephemeral** (`--ephemeral`): the service de-registers the runner after one job and assigns it only one job, so no job lands on a runner that is shutting down. **JIT** runners are created through the REST API, "perform at most one job before being automatically removed". https://docs.github.com/en/actions/reference/runners/self-hosted-runners and https://docs.github.com/en/actions/reference/security/secure-use
- The job process gets a per-job token, not the runner credential: `ACTIONS_RUNTIME_TOKEN` is set from the job message's system connection access token (`GH Runner.Worker/Handlers/NodeScriptActionHandler.cs`). Secret values from the job are masked via `HostContext.SecretMasker` (`GH Runner.Worker/JobExtension.cs`).

### Connection model
- Long-poll over HTTPS: `GetNextMessageAsync` in `GH Runner.Listener/MessageListener.cs` loops on a session, passing the last message id, runner status, version, OS, arch and `DisableUpdate` on every poll. Session create retries every 30 s; a session conflict is retried for 4 minutes (`_sessionConflictRetryLimit`), clock skew for 30 minutes.
- Newer flow: a broker (`BrokerServer.cs`) with `AcknowledgeRunnerRequestAsync` (5 s timeout, "No retries") and a separate `DeleteMessage` (30 s). A WebSocket long-poll probe exists with reconnect backoff 10-300 s. State of rollout is **unverified**.
- Backoff on errors: first five 15-30 s, then 30-60 s, random. Non-retryable: agent or pool not found, access denied, unauthorized. After more than 50 empty polls in 30 minutes the runner sleeps 15-30 s (`MessageListener.cs`).
- Offline detection: the docs do not say how or when GitHub marks a runner offline (https://docs.github.com/en/actions/reference/runners/self-hosted-runners): **unverified**.

### Work delivery
- Routing: a job goes to an online, idle runner with matching labels; "if the runner doesn't pick up the job within 60 seconds, the job is re-queued"; jobs queued over 24 hours fail. https://docs.github.com/en/actions/reference/runners/self-hosted-runners
- Lease: `RenewJobRequestAsync` in `GH Runner.Listener/JobDispatcher.cs`. First renewal must succeed (5 tries, 10 s apart) or the job is `Abandoned` and the worker never starts; then renewal every 60 s; retry until `LockedUntil` plus 5 minutes. A `TaskAgentJobNotFoundException` or `JobTokenExpired` stops renewal; the job becomes `Abandoned` and the worker is cancelled.
- If the runner dies mid-job, the lease lapses and the server reclaims the job (inferred from the lease code; the server side is closed source, so the re-queue behavior is **unverified**).
- Completion: `FinishAgentRequestAsync`, 5 attempts, 5 s apart, and "job not found" ends the attempts silently (`JobDispatcher.cs`). The run-service path does the same through `CompleteJobAsync` (`GH Runner.Worker/JobRunner.cs`).

### Output streaming
- `GH Runner.Common/JobServerQueue.cs`: console lines are truncated to 1024 chars, the queue drops past 1024 entries, a pass sends ~500 lines in batches of 100, every 250 ms for the first minute and 500 ms after. A failed console post is logged and **skipped, not retried**. Log files upload every 1 s, about 11 per pass, and the source file is deleted only after success, but the re-queue code is commented out. Timeline records are merged by id and retried on the next pass; this is the only retry path. On shutdown each queue is drained once.
- Lesson in the negative: no offsets or sequence numbers, so GitHub can lose lines but never duplicates them.

### Control
- Cancel: `JobCancelMessage` cancels the worker token and starts a kill timer; minimum 60 s timeout, timer fires 15 s early; sends a `CancelRequest` over the worker pipe (timeout 30 s, configurable 30-300 s); if the worker is still alive it is killed and logs are uploaded best effort (`JobDispatcher.cs`).
- One job at a time: the dispatcher "assumes the server will not send another job while this one is still running".

### Security model
- Public repos: self-hosted runners "should almost never be used for public repositories"; on private repos anyone who can fork and open a PR may compromise the runner; environments and required reviews do not isolate this. Use runner groups, keep sensitive data off the host, block cloud metadata endpoints, beware secrets in command-line args visible through `ps`. https://docs.github.com/en/actions/reference/security/secure-use
- "Auto-destroying runners may not be fully effective, since GitHub cannot guarantee a runner only runs one job." Same page.

### Versioning
- Auto-update by default: a `RunnerRefreshMessage` triggers `SelfUpdater` (`GH Runner.Listener/Runner.cs`, `SelfUpdaterV2.cs`). The runner reports its version on every poll. With `--disableupdate` you must update within 63 days or the service stops assigning jobs; the REST end-of-life fields are `registration_deprecates_at` and `runtime_deprecates_at`. No fixed minimum number is published. https://docs.github.com/en/actions/reference/runners/self-hosted-runners

## 3. GitLab Runner

### Enrollment and auth
- New flow: create the runner in the UI or `POST /user/runners`; the response holds a `glrt-` authentication token that goes into `config.toml` (`gitlab-runner register --token ...`). The legacy registration token (`POST /runners`) is disabled by default since 17.0 and returns 410. The new flow "preserves ownership records". https://docs.gitlab.com/ci/runners/new_creation_workflow/ and https://docs.gitlab.com/api/runners/
- Each runner manager sends a `system_id` generated at process start; many hosts can share one runner entry. Same page.
- Rotation and revoke: `POST /runners/:id/reset_authentication_token` returns a new token with expiry; `POST /runners/verify` returns 200 or 403; `DELETE /runners` with the token deletes it. https://docs.gitlab.com/api/runners/. Known issue: when one runner is registered on several managers, only the first gets the new token (new_creation_workflow page).
- Storage: the token sits in `config.toml` and supports `${ENV}` expansion; the file reloads every 3 s and on SIGHUP. https://docs.gitlab.com/runner/configuration/advanced-configuration/
- Job token: unique per job (`CI_JOB_TOKEN`), "valid only while the job is running", scoped by an allowlist, masked in logs, cannot call GraphQL. https://docs.gitlab.com/ci/jobs/ci_job_token/ The runner sends it as `JOB-TOKEN` on updates (`GL network/gitlab.go`, `jobUpdateHeaders`). Whether user code can also see the runner token is **unverified**; docs only say to "treat tokens as credentials" (https://docs.gitlab.com/runner/security/).

### Connection model
- `POST /api/v4/jobs/request` with token, runner info (version, executor, features), `system_id` and a `last_update` token. 201 gives a job, 204 means none, 429/503 keep polling, 403 and other 4xx stop (`GL network/gitlab.go`, `RequestJob`).
- Long poll: the 204 carries `X-GitLab-Last-Update`; the runner resends it and Workhorse holds the request up to `apiCiLongPollingDuration` (docs example 50 s) until a Sidekiq task changes the key. Off by default. https://docs.gitlab.com/ci/runners/long_polling/
- `check_interval` default 3 s between polls. Advanced configuration page above.

### Work delivery
- Delivery is "request returns the job", at-most-once by the server's assignment; there is no separate ack. A runner that dies leaves the job running until the server notices no trace or update arrives (timeout values: **unverified**, not found in the pages fetched).

### Output streaming (the best model for idempotent appends)
- `GL network/trace.go` and `network/gitlab.go`: the runner keeps a buffer and `sentTrace`, the offset the server has confirmed. Each tick it sends the bytes after `sentTrace`, capped at `maxTracePatchSize`, as `PATCH jobs/:id/trace` with `Content-Range`. 202 means accepted; 416 means range mismatch and the server's `SentOffset` becomes the new `sentTrace`, then it sleeps one update interval and resends from there. 404 or abort stops sending.
- The server sets the pace: the response's `NewUpdateInterval` is applied, capped at `MaxUpdateInterval`. If nothing was sent within `forceSendInterval`, `touchJob` sends a status-only `UpdateJob` that also learns about cancel.
- Final update carries the byte size and checksum so GitLab can detect an incomplete trace; on 412 validation failure the runner resets to offset 0 and resends everything (`finishWithFinalUpdate`, `retryFinalUpdate`). Log cap `output_limit`, default 4096 KB.

### Control
- Cancel is read from the response of `UpdateJob` or `PatchTrace` (`CancelRequested` from `IsCanceled()`); 403 or 404 on update aborts the job (`GL network/gitlab.go`).
- Limits: `concurrent` (global), `limit` (per runner, 0 = none), `request_concurrency` (default 1). `shutdown_timeout` default 30 s. Advanced configuration page above.

### Security model
- Shell executor: "High-security risks exist to your runner host and network"; Docker privileged "effectively disabling all the container's security mechanisms"; non-ephemeral shared runners let one repo compromise another; use ephemeral VMs, `MaxBuilds = 1`, network segmentation, `FF_ENABLE_JOB_CLEANUP`. https://docs.gitlab.com/runner/security/

### Versioning
- The runner sends version, revision, platform, features on every job request and verify; a code comment notes that without `Info` the server assumes `cancel_gracefully=false` and cancels jobs without `after_script` (`GL network/gitlab.go`, `VerifyRunner`). So server behavior is gated on declared client features. Min-version policy: **unverified**.

## 4. Buildkite agent

### Enrollment and auth
- Three tokens: a long-lived **agent token** (per cluster, shown once, optional expiry, IP allowlist, scopes), a **session token** issued at register and valid until disconnect, and a **job token** created when the agent accepts a job, expiring when the job finishes. https://buildkite.com/docs/agent/v3/tokens
- Revocation has two levels: "Revoke token" only blocks new agents; "Revoke token and agent access" also rejects session and job credentials. Expiry cannot be changed after creation and does not drop already connected agents. Same page.
- The job sees `BUILDKITE_AGENT_ACCESS_TOKEN`: the job token since v3.39.0, the session token before (`BK agent/job_runner.go` sets it from `apiConfig.Token`). For stack-managed ephemeral agents, a short-lived job acquisition token keeps the agent token out of job workloads. Same page.
- Registering returns `ping_interval`, `job_status_interval` and `heartbeat_interval`, so the server tunes the loop (`BK api/agents.go`, `AgentRegisterResponse`).

### Connection model
- Ping loop (`BK agent/agent_worker_ping.go`): ticker at `ping_interval` with random jitter; a ping returns an action (`disconnect`, `pause`) and optionally a job id; a new `endpoint` can move the agent after the agent test-pings it. After a job finishes, the next ping is not delayed once, because another job is likely waiting. Non-retryable HTTP status stops the agent unless the response says `disconnect` first.
- A separate heartbeat loop (`agent_worker_heartbeat.go`) on `heartbeat_interval`; unrecoverable failure stops everything. Streaming ping over ConnectRPC exists for push-style dispatch (`BK api/pings_streaming.go`; docs call it streaming job dispatch).
- Offline: no heartbeat for 3 minutes marks the agent lost within the next minute, and it gets no more jobs. https://buildkite.com/docs/agent/v3/lifecycle

### Work delivery
- Ping gives a job id, then `accept`/`acquire` (`BK api/jobs.go`: `jobs/:id/acquire`, `accept`, `start`, `finish`). `AcquireAndRunJob` retries per the server's `Retry-After` while the job is waiting, else every 3 s for 30 s, total 5 min; 423 and 429 are retried, 422 (already running on another agent, cancelled, or already run) is not (`BK core/client.go`, `agent/agent_worker.go`).
- A lost agent reports exit status -1 (lifecycle page). Whether the server retries automatically is **unverified**; the page ties retries to retry rules.

### Output streaming
- `BK agent/log_streamer.go`: output is cut into chunks with a monotonically increasing `Sequence`, a byte `Offset` and a `Size`; chunks go to a queue (1024 deep) and 3 workers upload them in parallel as `POST jobs/:id/chunks?sequence=&offset=&size=` with gzip body (`BK api/chunks.go`). The server can reassemble by offset, so parallel and retried uploads are safe. Retry with backoff is in `core.Client.UploadChunk`; after that "Giving up on uploading chunk N, this will result in only a partial build log", and the failed count goes in the finish request (`chunks_failed_count`, `api/jobs.go`).
- Max log size default 1 GiB (the code warns, and says Buildkite cancels jobs past the limit); chunk size comes from the job (`ChunksMaxSizeBytes`, `LogMaxSizeBytes`).

### Control
- Cancel: the job runner polls `GET jobs/:id`; `canceling`/`canceled` calls `Cancel` (`BK agent/job_runner.go`). Default SIGTERM, then SIGKILL after `cancel-signal-timeout` 10 s; forced shutdown allows `cancel-cleanup-timeout` 5 s to upload the final log. SIGTERM to the agent finishes the current job then disconnects; SIGQUIT cancels. Lifecycle page above.

### Security model
- Agent plugins and local hooks "run with the same privileges as the agent"; use chroot, container or VM for untrusted commits; `BUILDKITE_CLEAN_CHECKOUT`, IP allowlists, scoped tokens, signed pipelines. The page does not discuss fork PRs. https://buildkite.com/docs/agent/v3/self-hosted/security

### Versioning
- Agent version and the endpoint are declared at register; the server can switch the endpoint through ping. A hard minimum version is **unverified**. The Agent API other than `/metrics` and `/stacks` is documented as internal, "stability and backward compatibility aren't guaranteed". https://buildkite.com/docs/apis/agent-api

## 5. Coder workspace agent (short)

- Auth: one long-lived session token per agent in the `Coder-Session-Token` header, with a refreshable provider (`CD codersdk/agentsdk/agentsdk.go`).
- Connection: one long-lived connection (dRPC over WebSocket, **unverified** for the exact transport) to coderd, with `runLoop` reconnecting with `retry.New(100ms, 10s)`; an `io.EOF` is treated as a normal network drop (`CD agent/agent.go`).
- Logs: `BatchCreateLogs` RPC (`CD agent/proto/agent.proto`), 1 MiB per batch, flush every 1 s, in-memory queue capped at 1 MiB to match a database constraint, and the response carries `log_limit_exceeded` so the agent stops sending (`CD codersdk/agentsdk/logs.go`). No offsets: logs are created, not appended at a position.
- Stats, lifecycle, app health and metadata ride the same connection as separate RPCs (`UpdateStats`, `UpdateLifecycle`, `BatchUpdateMetadata`). The server stamps `CollectedAt` itself "to solve clock skew" (`CD agent/agent.go`, `collectMetadata`).
- Relevant to denrei: Coder is the nearest match for "one persistent bidirectional connection, reconnect on drop, typed RPCs" and it still has no queued-while-offline job semantics.

## 6. Lessons for denrei-runner

Each line names the evidence. **Opinion** marks a judgment.

1. **Use two credentials, as all three CI systems do.** A long-lived runner credential (bound to one agent and one workspace, hash-stored server-side, shown once, revocable) and a per-session token minted on dispatch that expires when the session ends (Buildkite job token, GitLab `CI_JOB_TOKEN`, GitHub `ACTIONS_RUNTIME_TOKEN`). The coding agent process and any MCP back-channel get only the per-session token, never the runner credential. Offer revoke-with-sessions as a separate action from revoke-for-new-connections (Buildkite).
2. **Keep the credential in a 0600 file in the runner's config dir, ideally key-based.** GitHub uses an RSA key pair plus `.credentials`, GitLab a bearer token in `config.toml`. **Opinion:** a bearer token is simpler and enough; add a `system_id`-style per-process id so two processes with one credential are visible (GitLab), and reject the second one by default (GitHub session conflict, 4-minute retry window).
3. **Make delivery a claim with a lease, not a push.** Server sends `dispatch(session_id, prompt_id)`, runner replies `accept`, server then considers it owned until the lease lapses. Renew by heartbeat; the server picks the interval at register time (Buildkite `heartbeat_interval`). Lost = no heartbeat for N intervals (Buildkite: 3 minutes); on lost, mark the session `interrupted`, not failed, and let a human or policy resend. Treat "first renewal must succeed or the job is abandoned" (GitHub) as the model for start-up.
4. **Dedupe dispatches by id on the runner.** A WebSocket can redeliver after reconnect; the server cannot know whether the runner saw a message (GitHub acks with "no retries" and deletes separately). The runner should remember the last N dispatch ids and answer a repeat with the current state rather than starting a second session. Buildkite's 422 "already running elsewhere" is the server-side equivalent.
5. **Stream output with `(session_id, seq, offset)` and a server-confirmed ack offset.** Take the GitLab design: the runner keeps its unacked buffer, the server answers with the highest contiguous offset it has, and a mismatch means "resync from the offset I tell you" (GitLab 416 handling), not an error. Add Buildkite's per-chunk `sequence` and `size` so any retried chunk is a no-op. On reconnect the runner sends `resume(session_id, last_acked_offset)` instead of replaying the session. **Opinion:** for ACP, use the JSON-RPC message index as the sequence; no byte offsets needed.
6. **Bound everything.** Per-chunk max (Buildkite 1 MiB class; Coder 1 MiB batch), in-memory queue cap (Coder 1 MiB, GitHub 1024 lines), per-session log cap with an explicit "limit exceeded" signal in the ack (Coder `log_limit_exceeded`, GitLab `output_limit` 4 MB), and lines truncated (GitHub 1024 chars). Do not drop silently like GitHub console lines; surface a counter in the final status like Buildkite's `chunks_failed_count`.
7. **Let the server set the pace.** Return flush interval and heartbeat interval in the register response and in each ack (Buildkite register, GitLab `NewUpdateInterval`). It gives load control without a runner release.
8. **Avoid long unframed requests; use short frames on the one socket.** GitHub's long poll and GitLab's 50 s hold exist because HTTP has no push. With a WebSocket, send small frames, keep a ping/pong, and reconnect with jittered backoff (GitHub 15-30 s then 30-60 s; Coder 100 ms to 10 s; GitHub WebSocket probe 10-300 s). Distinguish fatal close codes (revoked, unauthorized, runner deleted: stop and tell the user) from retryable ones (GitHub's non-retryable list, Buildkite `IsRetryableStatus`).
9. **Cancellation: two messages and a deadline.** `cancel(session_id)` to the ACP agent first (ACP has a cancel notification; check the protocol), then SIGTERM, then SIGKILL after a timeout; report the final state and flush logs within a short grace window (GitHub 60 s minimum; Buildkite 10 s signal timeout plus 5 s log cleanup). When the socket is down, the runner should still honor a timeout that the server set at dispatch.
10. **Concurrency: default to one session per runner, make N a local setting.** All three default to one job per worker. A `max_sessions` option on the runner mirrors GitLab `limit`; the server must also enforce it from the runner's declared capacity, because the runner's value is a hint (GitLab sends features and version for exactly this).
11. **Declare version and features at connect and gate server behavior on them.** GitHub sends version on every poll and gates on `--disableupdate` age (63 days); GitLab gates cancel behavior on a `features` map. Since the denrei protocol has no version field, adding a `hello` with runner version and feature flags is the lowest-cost way to evolve it. This is a runner protocol change and needs the user's approval first. Self-update is optional; a "runner too old, upgrade" close code with a message is enough (**Opinion**).
12. **Tell users the trust model plainly.** Anyone who can queue a prompt to this agent can run code as the runner's OS user. Every system warns about this for public repos. Recommend a dedicated OS user or container, no secrets in the working directory, and restrict who may dispatch to a runner (GitHub runner groups, GitLab project/group scope, Buildkite queues and scoped tokens). Mask the per-session token in streamed output (GitHub `SecretMasker`, GitLab masks `CI_JOB_TOKEN`).
13. **Do the offline queue on the server, with an expiry.** GitHub re-queues after 60 s without pickup and fails at 24 hours; Buildkite waits for an agent. A prompt queued for an offline runner should keep an age limit and a visible state ("waiting for runner"), and a delivered-but-unaccepted prompt returns to the queue when the lease expires. Duplicate-on-reconnect is handled by lesson 4.

## 7. Not verified

- Server-side behavior for a GitHub job whose runner dies (lease expiry then re-queue): closed source.
- GitLab timeouts for a job whose runner stops sending trace.
- Exact file modes of GitHub `.credentials` and `.credentials_rsaparams`.
- Buildkite automatic retry of jobs from lost agents, and any minimum agent version.
- Coder transport details and token rotation; Teleport and Tailscale were not studied (not directly relevant).
