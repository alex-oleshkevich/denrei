# MCP server

Original spec sections: §4.10. Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`.
Protocol facts checked 2026-11-12 against MCP spec `2026-07-28` (latest), the Tasks extension and the Claude Code docs. The SDK is a spike: `docs/stack/backend.md`.

### 4.10 MCP server — P0
- Speaks `2026-07-28`, negotiates down to `2025-11-25`. Stateless Streamable HTTP at `/mcp` (required for `2026-07-28` over HTTP), read-only at `/mcp/readonly`; stdio via `denrei mcp`.
- **Stateless core**: no `initialize`, no `Mcp-Session-Id`. Every request carries protocol version, client info and capabilities in `_meta`; we implement `server/discover`. Any request may hit any instance. Cross-call state is an explicit handle passed as a tool argument (`session_id`, `cursor`, `task_id`), never transport state.
- **Header routing**: requests carry `Mcp-Method` / `Mcp-Name`; our middleware authorizes scopes and rate-limits on those headers before parsing the body.
- **Cacheable lists**: `tools/list`, `resources/list`, `resources/templates/list`, `resources/read` return `ttlMs` + `cacheScope: "private"` (tool sets vary by token scopes). Tools are listed in a fixed order so client prompt caches stay warm.
- Auth: bearer **API token** (personal or agent). Remote clients: OAuth 2.1 with **Client ID Metadata Documents** (CIMD) as the registration path; DCR only as a deprecated fallback; authorization responses carry `iss` (RFC 9207); protected-resource metadata for discovery. P1.
- Project features (domain-model.md, Project features): tools of a feature that is switched off for the project are left out of `tools/list` for tokens scoped to that project and answer `feature_disabled` otherwise; issue context blocks leave out `Environments:` and `Mockups:` likewise.
- Tools (all project-permission checked; actor recorded):
  - read: `search`, `issue_get`, `issue_list`, `epic_get` (issues and pages), `release_get`, `release_list`, `app_list`, `app_versions`, `build_list`, `environment_list {lifetime?, status?}` (permanent and temporary, with status and URL), `deployment_list {issue?|env?}`, `page_get`, `page_search {home?}`, `project_get` (incl. statuses, labels, apps and version scheme), `my_inbox`, `memory_list`
  - write: `issue_create/update`, `comment_create`, `epic_create/update`, `epic_page_add`, `epic_page_remove`, `release_create`, `release_update`, `release_ship`, `release_delete`, `release_restore`, `app_create`, `app_update`, `app_set_version`, `page_create/update` (markdown), `page_move`, `label_create`, `git_link_add`, `relation_add`, `relation_remove`, `criteria_update`, `memory_record`, `memory_forget`; write tools resolve `[[page:Title]]` to `[[page:<id>]]`
  - workflows (feature Workflows, §4.22): `workflow_list {project?}` (name, trigger, enabled, status, last run), `workflow_run {workflow, event?|issue?|release?, apply?}` (**dry-run by default**: returns the step log with `would-do` steps and changes nothing; `apply: true` runs for real and needs the rights the workflow's steps need), `workflow_run_get {run}` (status, event, step log with input, output, branch and reason)
  - agent: `agent_inbox`, `agent_wait_for_work`, `session_get` (promptContext + activities), `activity_emit`, `plan_update`, `session_update` (external URLs), `request_input`
  - session usage (agent): `session_usage` (below); `session_update` stays for external URLs only
  - evidence (agent): see table below; `todo_update` takes evidence ids
  - Sentry (read-only, while Sentry is connected; integrations.md §4.13.7): `sentry_issue_get`, `sentry_event_get`, `sentry_events_since` (table below)
- Releases and apps use project scope. `release_list` finds a live, non-canceled release by case-insensitive version. `release_get` returns notes, issues, epics and readiness. `release_ship` records the release date and each app version. Use `release_update` to change the release's apps (ids and optional versions). Use `issue_create` or `issue_update` to set an issue's `release` by id and `apps` by name. Issue summaries return `release: { release_id, version, name }` or null, and `apps` as names.
- Evidence and claim tools:

| Tool | Arguments | Result |
|---|---|---|
| `evidence_upload_url` | `issue`, `filename`, `mime`, `size` | `{uploadUrl (presigned PUT), fileRef}`; big files bypass MCP; size limits enforced |
| `evidence_publish` | `issue`, `session?`, `kind`, `title`, `payload` or `fileRef`, `links: {todos, criteria}`, `captured: {commitSha?, env?, url?, viewport?}` | evidence id |
| `evidence_list` | `issue` | evidence items with links and provenance |
| `todo_update` | `id`, `state: 'done'`, `evidence?: id[]` | evidence required only if the todos setting is on |

  `session_get` includes the evidence.
- **`session_usage`** — how an external agent reports what a session spent. Arguments: `session_id`, `inputTokens`, `outputTokens`, `cacheReadTokens?`, `activeMs?`, `costUsd?`, `model?`. Values are cumulative for the session, so the last call wins and a retry is harmless. The server derives `activeMs` from activity timestamps when the agent omits it. With `costUsd` the usage is stored as `reported`; without it, as `estimated`, priced from `model` when the AI settings' price table knows it, otherwise the cost stays unknown ("–" in the UI, never zero). The runner reports usage itself from the wrapped CLI's output where it can. `session_get` returns the current `usage`; `denrei://session/<id>` includes it.
- Reference and mockup tools (read-only, §4.20):

| Tool | Arguments | Result |
|---|---|---|
| `reference_list` | `target: {kind, id}` (project, plan or issue), `inherited?: boolean` (default true) | references with id, name, kind, summary, source target (or `brand kit` for the project's kit), `denrei://ref/<id>`; inherited ones when asked, nearest first, ending with the target's project's brand kit |
| `reference_get` | `id` | the reference's summary and metadata, plus for files a **short-lived presigned GET URL**; for `link` the URL; for `html` files the text |
| `mockup_get` | `key` (`MCK-n`), `version?` | the mockup's name, device, approved version and the **HTML of the approved version** (the shown version when none is approved), or the requested version |

  Tokens need read access to the target's project. Presigned URLs expire in minutes; call `reference_get` again instead of storing one.
- Sentry tools (read-only). Denrei proxies each call to the Sentry API with the workspace's Sentry installation token; the token never reaches the agent, and no tool writes to Sentry. `issue` is a Sentry issue id or short id (`IOS-APP-41`) linked to an issue the token can read; anything else answers `not_found`. Left out of `tools/list` while Sentry is not connected.

| Tool | Arguments | Result |
|---|---|---|
| `sentry_issue_get` | `issue` | summary and stats: title, culprit, level, status, linked Denrei issue, events and users over 24h with hourly counts, all-time totals, first and last seen, environments (Denrei names), first release, resolved-in release |
| `sentry_event_get` | `issue`, `event?` (default: the latest) | the full event: id, time, release, environment, message, stack trace with every frame flagged in-app or not, breadcrumbs, tags, contexts (device, OS, browser, runtime) |
| `sentry_events_since` | `issue`, `env` (Denrei or Sentry environment name), `since` (ISO time or a deployment id) | event and user counts since then, plus the first and last event times; how an agent checks its fix held after a deploy |

  `issue_get`, `session_get` promptContext and the delegation payload carry the `Sentry` block for linked Sentry issues: summary, then the latest event's release, environment, message, in-app frames, breadcrumbs and tags.
- Issue context: `issue_get`, `session_get` promptContext and the delegation payload include the issue's **inherited references** (its own, plan, project, and the project's brand kit) as the blocks `Mockups:\n- MCK-n Name (approved vN) — denrei://mockup/MCK-n` (the issue's linked mockups) and `References:\n- name (kind) — summary — denrei://ref/id`. Webhooks get `Evidence.created`.
- Resources: `denrei://issue/KEY-12`, `denrei://page/<id>`, `denrei://release/<id>`, `denrei://ref/{id}` (reference, markdown summary plus link), `denrei://mockup/{key}` (mockup summary plus its approved HTML), `denrei://session/<id>`, `denrei://agent/<id>/inbox`, `denrei://inbox/me` as markdown.

#### 4.10.1 Push: `subscriptions/listen`
One long-lived POST stream per client, opted in per notification type:
- `resourceSubscriptions` on the URIs above → `notifications/resources/updated` (issue edited, session prompted, inbox item added).
- `resourcesListChanged`, `toolsListChanged` (tool set changes when a token's scopes or the agent's allowed projects change).
- Task ids (Tasks extension) → `notifications/tasks`.

Fan-out reuses live sync (§4.14): Postgres `LISTEN/NOTIFY`; each instance serves the streams it holds. Clients surface these to the host app; whether the **model** sees them is client-specific, so waking an idle agent uses §4.10.2–4.10.3, not resource updates alone.

#### 4.10.2 Long-running tools: Tasks extension (`io.modelcontextprotocol/tasks`)
When the request declares the extension, these tools return a task handle (`resultType: "task"`) instead of blocking:
| Tool | Task completes when |
|---|---|
| `agent_wait_for_work` | a session is created/prompted for this agent; result = session + promptContext |
| `request_input` | the addressed human answers in Denrei (Inbox, issue, chat); result = the answer. The agent keeps working meanwhile |
| `release_cut`, `build_wait` | the release is shipped / the build reaches a terminal state |
- Task rows live in Postgres (durable across instances and client resumes); `ttlMs: null` for agent work, `pollIntervalMs` 5000; `tasks/get`, `tasks/update`, `tasks/cancel` (cancel = session `stop`).
- Clients without the extension get the blocking/long-poll form of the same tool.
- Claude Code (≥ 2.1.304, `2026-07-28` connections) backgrounds a task, keeps working, and hands the result to the model when it completes: this is how an open Claude Code session gets woken for new work without channels.
- If the Rust SDK ships no Tasks support, we implement the three methods and the `task` result type ourselves. **Spike** in E9: confirm the SDK lets a server register extension methods and a custom result type.

#### 4.10.3 Push into a running Claude Code session: channels (P1, research preview)
`denrei mcp channel` — a separate stdio server so `denrei mcp` can stay on `2026-07-28`:
- Declares `experimental["claude/channel"]` and, for approval relay, `experimental["claude/channel/permission"]`; negotiates `2025-11-25`, because Claude Code's v2 runtime does not register channel servers on `2026-07-28`.
- Holds a live-sync WebSocket as the agent's user (its inbox and agent sessions) and emits `notifications/claude/channel` with a short markdown body and `meta` `{issue, session_id, kind, url}` for: session created/prompted, input answered, stop, criterion passed/failed, CI failed on the agent's PR.
- Two-way through the normal Denrei tools (`activity_emit`, `comment_create`); `instructions` say so. No separate reply tool.
- Permission relay: `permission_request` becomes an `approval` input request in the addressee's Inbox (§4.9 input requests); the human's verdict goes back as `notifications/claude/channel/permission`. Only people with write access to the issue's project can answer — that is the sender gate. Issue text in events is user content: the `instructions` mark it untrusted.
- Limits: needs `claude --channels` (custom channels: `--dangerously-load-development-channels` until allowlisted), claude.ai or Console auth, and `channelsEnabled` on Team/Enterprise orgs. The runner stays the default for unattended work.

#### 4.10.4 Asking the user mid-call: Multi Round-Trip Requests
Tools return `resultType: "input_required"` with `inputRequests`; the client retries with `inputResponses`; state rides in signed `requestState` (stateless):
- form elicitation: confirm destructive or wide writes (delete, release ship, freeze override, bulk updates over 25 issues); pick a project when ambiguous.
- URL elicitation: connect a GitHub/GitLab account when `git_link_add` needs one.

#### 4.10.5 Not used
Sampling, Roots, Logging (deprecated in `2026-07-28`): logs go to stderr/OpenTelemetry, directories come as tool arguments. Legacy HTTP+SSE transport. `resources/subscribe` and the standalone GET stream (replaced by `subscriptions/listen`).

#### 4.10.6 Later
- **MCP Apps** extension (P1): `issue_get`, `release_get`, `my_inbox` return interactive UI (issue card with status/assignee pickers, release readiness) for hosts that render it.
- File transfer extension (draft, Nov 2026): attachments in/out once it stabilizes.
- Codex has no inbound notifications or resource subscriptions yet (openai/codex #15299, #16159): Codex uses the runner.
