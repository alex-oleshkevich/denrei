# Integration platform: apps, VCS, CI, chat, webhooks, signals

Original spec sections: §4.13. Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`.

### 4.13 Integration platform — P0 core, providers phased
Principle: **first-party integrations are built only on the public platform** (apps, scopes, API, outbound webhooks, inbound signals, attachments). Anything we ship, a third party could have built — so GitHub, CircleCI, Slack are reference implementations, not special cases.

#### 4.13.1 Apps, scopes, directory
Modeled on Linear's OAuth apps + manifests.
- **App** = OAuth 2.1 client: name, icon, developer, redirect URIs, grant types (`authorization_code`, `client_credentials`), distribution (`private` to one workspace / `public` in directory), optional webhook config (URL + resource types). Defined by form, URL params, or a versioned **JSON manifest** with published JSON Schema.
- Install actor: `user` (acts as the installer) or `app` (own identity, badged; used by agents and bots).
- Scopes: `read`, `write`, `issues:create`, `comments:create`, `admin`, `app:assignable`, `app:mentionable`, `signals:write`, `releases:write`. Admin picks allowed projects at install; `PermissionChange` / `AppRevoked` events sent on change.
- **Integration directory** in settings: first-party + public apps, install/uninstall, per-install config and health (last delivery, error rate).
- Rust side: compiled-in providers implement small capability traits; the registry wires install flow, config UI schema, inbound handler, outbound subscriptions.

```rust
// src/integrations/mod.rs
pub trait Provider: Send + Sync {
    fn manifest(&self) -> &Manifest; // id, name, capabilities, scopes, config JSON schema
    async fn install(&self, request: InstallRequest) -> Result<Installation>;
    fn verify_inbound(&self, request: &Request, installation: &Installation) -> Result<Bytes>; // provider-native signature check
    async fn translate(&self, installation: &Installation, body: Bytes, headers: &HeaderMap) -> Result<Vec<Signal>>;
    async fn deliver(&self, installation: &Installation, event: &Event) -> Result<()>; // post to chat, set commit status
}

// Optional capabilities, exposed as `fn vcs(&self) -> Option<&dyn Vcs>` and the like.
pub trait Vcs { /* repos, pull requests, commits, checks, set commit status */ }
pub trait Ci { /* jobs, runs, CI template for an app */ }
pub trait Chat { /* post, update, thread, commands, unfurl */ }
```

#### 4.13.2 Code hosting (VCS)
Providers: **GitHub** (App), **GitLab** (OAuth app + group/project webhooks, self-managed URL) — P0. **Bitbucket, Gitea/Forgejo** — P2 via the same interface.
- Repos linked to project (and app path filters).
- Linking: branch name, PR/MR title, magic words (closing / non-closing / relation / ignore), commit messages on push, `KEY-NEW` creates issue from PR (P1). Agent session external-URL PR auto-links.
- Issue attachment card: PR/MR state (draft/open/merged/closed), review state with reviewer avatars, checks summary, preview links, branch, commits list.
- Project git automation map: branch pushed / PR opened / review requested / merged → status; multi-PR rule as §4.8.
- Close on PR merge (built, project setting, on by default): when the last open or draft pull request linked to an issue merges, the issue moves to Done, even with open acceptance criteria, and the activity names GitHub. A pull request closed without merging never closes an issue, a completed, canceled or duplicate issue stays as it is, and a redelivered merge does nothing.
- Repo views in project: open PRs/MRs by issue, recent commits, unlinked PRs (suggest link) — P1.
- Out of scope v1: two-way issue sync, in-app diff review.

#### 4.13.3 CI/CD
Providers: **GitHub Actions**, **GitLab CI**, **CircleCI** — P0; Buildkite, Jenkins — P2.
- Each CI integration ships: a ready-to-paste config template for `denrei build report` per app, and an inbound handler for the CI's own webhooks (e.g. CircleCI `workflow-completed`, GitLab pipeline events, GitHub `workflow_run`/`deployment_status`).
- Shown on issues and release readiness: latest run status per linked PR/commit, failing jobs, deploy events per environment.
- A successful deploy job can emit the `deploy` signal directly (no CLI step) when the integration is configured to map job → app step.

#### 4.13.4 Chat: Slack, Discord, Telegram
Modeled on Linear's Slack integration (the most complete), reduced per platform capability. Every chat user who acts must **link their account** (`/denrei link`); unlinked users can only file into a project's triage when the channel allows it (Linear "Asks"-lite).

| Feature (Linear Slack baseline) | Slack | Discord | Telegram |
|---|---|---|---|
| Create issue from message (message action / context menu), with project templates | ✓ | ✓ (message command) | ✓ (reply to message with `/issue`) |
| Slash command create / search / post issue | `/denrei` | `/denrei issue`, `/denrei search` | `/issue`, `/search` |
| **Synced thread**: chat thread ↔ issue comment thread both ways; thread told when issue completed / canceled / duplicate-resolved | ✓ | ✓ (threads) | ✓ (forum topics / reply chains) |
| Link message to existing issue (no sync) | ✓ | ✓ | ✓ |
| Rich unfurl of issue/epic/release/page links with actions (assign, comment, subscribe) | ✓ unfurl API | bot reply embed + buttons | bot reply + inline keyboard |
| Issue key mention → auto-reply link (dedupe 60 min per thread) | ✓ | ✓ (needs Message Content intent) | ✓ (privacy mode off or admin bot) |
| Channel notifications: project, epic, release, saved view (added / completed / canceled) | ✓ | ✓ | ✓ |
| Personal DM notifications (mirror of Inbox, filterable) | ✓ | ✓ | ✓ |
| **Agent elicitations in DM** with option buttons; reply routes back to the session | ✓ | ✓ | ✓ |
| Release published → post notes to channel | ✓ | ✓ | ✓ |
| `@denrei` mention → opens agent session with a workspace's designated chat agent; activities stream into the thread | P1 | P1 | P1 |
| Daily wrap (`/denrei wrap`: your started/completed issues last 24 h — Linear Discord) | ✓ | ✓ | ✓ |
| Auto-create channel per project | P2 | P2 | — |

Not copied: Linear's built-in "Linear Agent" in Slack (we route to any installed agent instead), Loops, Slackbot MCP.
Priority: Slack + Discord P1, Telegram P1 (after Slack, shares the chat capability layer).

#### 4.13.5 Outbound webhooks
Modeled on Linear webhooks.
- Scope: workspace (all projects) or one project. Created in settings or via API; also auto-created on app install from its webhook config. Admin/`admin` scope only.
- Resource types: `Issue`, `Comment`, `Attachment`, `Label`, `Reaction`, `Epic`, `Page`, `App`, `Build`, `Release`, `ReleaseNote`, `AgentSessionEvent`, `AppUserNotification`, `PermissionChange`, `AppRevoked`, `User`.
- Payload: `{action: create|update|remove|<event-specific>, type, actor{id,kind,name}, data, url, updatedFrom, createdAt, workspaceId, webhookId, webhookTimestamp}`.
- Headers: `Denrei-Delivery` (uuid), `Denrei-Event`, `Denrei-Signature` (hex HMAC-SHA256 of raw body), `Denrei-Timestamp`. Consumers reject if timestamp > 60 s off.
- Delivery: 5 s timeout, retries at 1 min / 1 h / 6 h, auto-disable after sustained failure (owner notified in Inbox). **Added over Linear**: delivery log with request/response, manual redeliver, test-send button, secret rotation with overlap window.
- Built from the event log (§4.14), so payloads are consistent with activity history.

#### 4.13.6 Inbound webhooks & signals
Settings → Inbound lists HTTP endpoints only (URL + secret + mapping); there are no email or public-form endpoints. The integrations directory lists only providers in this spec: GitHub, GitLab, GitHub Actions, Slack, Discord and Sentry (no Datadog, Figma, Buildkite or import tiles).
Linear has no generic inbound webhook (integrations call the API). We add one, so external apps can push signals without writing an API client.
- **Provider endpoints**: `/hooks/<provider>/<installation>` with provider-native verification (GitHub `X-Hub-Signature-256`, GitLab `X-Gitlab-Token`, CircleCI `circleci-signature`, Slack signing secret, Discord Ed25519, Telegram `X-Telegram-Bot-Api-Secret-Token`).
- **Generic inbound webhooks**: created per project → URL + secret (HMAC header or bearer). Accepts:
  1. our **canonical signal** JSON, or
  2. arbitrary JSON + a **mapping** (CEL expressions → signal fields) — P1, with a test console that previews the result on a sample payload.
- **Signal types** (normalized, also the internal format provider adapters emit):

| Signal | Effect |
|---|---|
| `issue.create` | create issue (default into triage), dedupe by `external_id` |
| `issue.comment` | comment on issue by key or `external_url` |
| `issue.update` | set status/labels/priority (scope-limited) |
| `attachment.upsert` | idempotent attachment keyed by URL (Linear model): title, subtitle, icon, metadata, rich messages/attributes — Sentry error, support ticket, Figma file |
| `deploy` | app, track step, sha, version, status → creates/updates releases (same semantics as `denrei build report`); plus `env`, `url`, `pr`, `branch`, `temporary` → records a deployment of that environment and creates a temporary one on first use (releases.md §4.7a); `app` and `release` are optional, so projects without apps can report deploys |
| `deploy.stop` | `env` (or `pr`) → ends a temporary environment; also emitted for a PR closed or merged and a GitHub `deployment_status: inactive` |
| `ci.run` | run status on commit/PR → shown on issue and readiness |
| `alert` | external alert → issue in triage or comment on matching issue (fingerprint dedupe) |
| `agent.prompt` | open/continue an agent session on an issue |
| `notify` | inbox notification to a user/project subscribers |

- Every signal: `idempotency_key`, `occurred_at`, `source`; stored with processing result; delivery log + replay; size limit 1 MB; rate limits per endpoint; actor = the integration (badged), optional `on_behalf_of` user by linked account.

#### 4.13.7 Sentry
Sentry is a first-party integration built on Sentry's public integration platform: a public Sentry App installed with OAuth, webhooks, Sentry UI components (issue-link and alert-rule-action) and the Sentry REST API. It is workspace-level and only workspace admins can connect, reauthorize or disconnect it: for other members those buttons are disabled with the tooltip "Only workspace admins can connect Sentry. Ask an admin." (disconnect likewise), and a deep link into the connect flow does not open it. Disconnecting revokes the token and keeps existing Denrei–Sentry links as plain links in each issue's References; the Undo toast restores the Sentry cards and removes those plain links.

**Connect and mapping (S1).** Settings → Integrations → Sentry runs the connect flow (consent, simulated OAuth redirect, Sentry organization, setup). Setup maps each Sentry project to a Denrei project with an optional App of that project (e.g. `ios-app → Mobile / Courier iOS`); changing a Sentry project's Denrei project, or unticking it, clears its App, and a row without a project says "Choose a project". Sentry environments map to Denrei environments by name, picked from the permanent environments of the mapped projects (or "Don't map"), with prefilled defaults (`production → Production`, `staging → Staging`). The "Create issues automatically" threshold (Never / Critical only / New in production / Every new error) stays as the simple no-alert-rule path.

**Sentry → Denrei (S1).** The issue-link panel on the Sentry issue page offers "Create Denrei issue" (prefilled title, culprit and link; project and affected App from the mapping) or "Link existing issue"; the link shows back in Sentry. An already linked Sentry issue keeps its link. The alert rule action "Create Denrei issue" takes project, priority, labels and an optional delegate agent, and lands in Triage with source Sentry, so triage rules apply. One Denrei issue per Sentry issue: a repeat alert adds the events it reports to the Sentry issue's counts and never creates a duplicate. A created Sentry issue fires the "Sentry issue" workflow trigger (action `created`). Pasting a Sentry issue URL (`https://sentry.io/…` or `https://<org>.sentry.io/…`, path `/issues/<id>/` or `/organizations/<org>/issues/<id>/`) into an issue body or a comment unfurls into a link card; a Sentry issue Denrei does not know shows the host and issue id.

**On the Denrei issue (S1).** References shows a Sentry card per linked Sentry issue (multiple are allowed): title, culprit, level, events and users over 24h with a sparkline, all-time totals, relative first and last seen ("Last seen 2h ago"), environments, the release it first appeared in, how it was resolved, and "Open in Sentry". Cards are kept fresh by webhook and refreshed on open; Refresh shows "Updated just now" (announced politely to screen readers). The stats wrap on narrow screens.

**Status sync (S2).** Project setting "Resolve in Sentry when": the fix is deployed to Production (default), the issue is Done, or never. Resolution uses Sentry "resolved in release \<version or sha\>" — the complete Production deployment that shipped the issue; with "Done" and no such deployment yet it is "resolved in the next release". Only a resolved Sentry issue regresses (`resolved → unresolved`); new events on any other status only update the counts. On regression the Sentry integration (as its own actor, never a person) comments "Regressed in \<release\> · \<Denrei environment\> · N events", the linked issue reopens to Todo if it was completed or canceled, the "Sentry issue" workflow trigger fires (action `regressed`), and the assignee and the delegate's owner (whoever handed the issue to the agent) get an inbox item from Sentry. A regressed issue resolves again only on evidence newer than the regression: a Production deployment after it, or reaching Done after it. Ignored or archived in Sentry adds an activity line only. Assignees and comments are not synced.

**Agents (S3).** A delegated agent's context (`promptContext`, the delegation payload, the References panel's "Agents get") carries a `Sentry` block per linked Sentry issue: summary, then the latest event's release, environment (Denrei name with the Sentry one), message, stack trace limited to in-app frames (most recent call first), breadcrumbs (oldest first) and tags. The agent session page shows the same as a collapsed "From Sentry: \<short id\>" section under the issue title. More is read through the read-only MCP tools `sentry_issue_get`, `sentry_event_get` and `sentry_events_since` (mcp-server.md §4.10), which Denrei proxies with the installation token; agents never get the token. The triage rule "Source is Sentry → Delegate to Codex for reproduction" works unchanged.

**Proof of fix (S3).** Issues created from Sentry get the acceptance criterion "Error stops in Production (Sentry)". A complete, successful deployment to a permanent Production environment that ships a linked issue starts a watch on each of its Sentry issues (independent of "Resolve in Sentry when"; an open watch is not restarted). The watch window is the project setting "Watch Production after a fix" next to "Resolve in Sentry when": 1 hour, 24 hours (default) or 7 days. The Sentry card shows "Watching Production for new errors until \<time\>" while a watch is open. Only events in the watched environment count (by the environment mapping); repeat alerts and webhooks report events the same way. The Sentry integration publishes `monitor` evidence (author kind `ci`, provenance "Captured by Sentry", todos-acceptance-requests.md §4.15) linked to the criterion: once the window ends with no new event, it passes ("No new events in Production for 24h after deploy a1b2c3d"); at the first new event inside the window it publishes at once as failed ("New events in Production 9h after deploy a1b2c3d"), and the issue's assignee, delegate's owner, reporter and subscribers get an inbox item "Proof of fix failed: …". The criterion is the monitors' bound check over the issue's latest monitor per Sentry issue: failed while any of them failed (a pass of another Sentry issue never overwrites it; a later pass of the same one after a new fix deploy does), passed once all monitored ones passed and none is still watched. Changing the window re-judges open watches; published monitors never change.

**Deploy health (S4).** With Sentry connected, each permanent environment card on the Environments page shows "Sentry: N new issues since this deploy" (or "Sentry: no new issues since this deploy"), linking to the environment dialog's **New errors** tab. A Sentry issue counts for a deployment when its first-seen time falls between that deployment and the environment's next complete deployment, one of its Sentry environments maps to that environment, and its Sentry project maps to the environment's project. The New errors tab lists them for the deployment in the URL (`deployment=`), else the current one: level, short id, title, events, first seen, "Open in Sentry", and "Create issue" (the issue-link panel's "Create Denrei issue", so one Denrei issue per Sentry issue) or the key of the issue that already tracks it. Deployment history rows show "N new errors", which opens the tab on that deployment. **Send deployments to Sentry** (Sentry setup → Deployments, off by default because most CI already does it): each successful deployment to a permanent environment (never a temporary one) creates or reuses the Sentry release (version, else SHA) for the Sentry projects mapped to the deployment's project and records a deploy in the Sentry environment mapped to the Denrei one (else the environment name in lower case); the row shows the last release sent.

**Demo controls.** Until the Sentry App ships, a collapsed "Demo controls" section on the connected Sentry page (admins only) stands in for Sentry: "Send a test error" (alert rule: creates the issue once, then only updates counts), "Link to MOB-142" (disabled once linked), "Mark as regressed" (regresses once, then only updates counts), "Mark as ignored" (disabled once ignored), "Deploy the fix" (CI deploys MOB-149 to Production and its watch starts; disabled while watched) and "Send new errors" (new events while watched fail the check; disabled until the fix is deployed).
