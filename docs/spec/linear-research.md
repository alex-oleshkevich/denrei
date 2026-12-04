# What Linear does (research)

Original spec sections: §1. Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`.

## 1. What Linear does (research summary)

Sources: linear.app/docs (conceptual model, inbox, triage, issue properties, assign/delegate, GitHub, reviews, releases, MCP) and linear.app/developers (agents, agent-interaction, best practices, signals, AIG). Read 2026-11-12.

### 1.1 Core model
| Linear concept | Notes | Our equivalent |
|---|---|---|
| Workspace | One per company; user can belong to many, switcher top-left | Workspace (same) |
| Team | Owns workflow statuses, labels, cycles, triage; issue key prefix (`ENG-123`) | **Project** (owns statuses, labels, key) |
| Project / Milestone | Group of issues around an outcome; milestones = stages | **Epic** |
| Initiative | Groups projects | not planned |
| Cycle | Repeating sprint per team | not planned (see §6) |
| Release pipeline / Release | CI-fed; continuous or scheduled; stages, freeze, release notes, changelog | **Pipeline** / **Release** (adopted as-is), grouped under **Component**; optional **Train** |
| Document | Rich-text docs on projects/initiatives | **Pages** (wiki tree) |

### 1.2 Workflow statuses & labels
- Statuses are per-team, ordered **within fixed categories**: `Triage → Backlog → Unstarted → Started → Completed → Canceled`, plus a system `Duplicate`. Categories drive automation and analytics; names/colors are free. Each team has a default status.
- Labels exist at **workspace** and **team** scope. **Label groups** add one nesting level, single- or multi-select (`Type/Bug` syntax creates group + label). Labels can be archived (kept on old issues, unselectable), merged, described (descriptions also feed AI triage). Same-named team labels filter together in cross-team views.
- Priority is a fixed enum: none/low/medium/high/urgent — deliberately not customizable.
- Relations: blocks / blocked-by / related / duplicate; sub-issues via parent.

### 1.3 Agents in Linear
- Agents are **workspace app users**, badged as agents, not billable, cannot log in or administrate.
- **Assignee vs delegate**: assigning to an agent sets `delegate`; a human stays `assignee` and accountable ("an agent cannot be held accountable" — AIG).
- **Agent Session** per run, created on delegation or @mention. States: `pending, active, awaitingInput, error, complete, stale` — derived automatically from the last emitted activity.
- **Agent Activities** (immutable): `thought`, `action` (tool + param + result), `elicitation` (question to human), `response` (final), `error`; humans add `prompt`. `thought`/`action` may be **ephemeral** (replaced by next). Agents should rebuild conversation from activities, not editable comments.
- **Signals**: human→agent `stop` (halt immediately, then emit final response/error); agent→human `auth` (account-linking link), `select` (multiple-choice options).
- **Plan**: session-level checklist `[{content, status: pending|inProgress|completed|canceled}]`, replaced wholesale on update.
- **External URLs** on session (agent dashboard, PR link).
- Delivery: **webhooks** (`created`, `prompted`); must 2xx within 5 s, first activity within **10 s** or session shown unresponsive; stale after 30 min silence (recoverable).
- `promptContext`: server-rendered XML-ish string with issue, parent, project, labels, the directive comment thread, other threads, and **guidance**.
- **Guidance**: markdown instructions at workspace and team level (team wins), versioned; tells agents which repo, commit conventions, review process.
- Best practice: on start, agent moves issue to first `started` status and sets itself as delegate if empty.
- Scopes: `app:assignable`, `app:mentionable`; admins pick which teams an agent can access.
- Visibility: delegated issues still appear in the human's "My issues"; filters/insights by delegate.
- MCP server: remote Streamable HTTP, OAuth 2.1 + DCR or API key; separate read-only endpoint.

### 1.4 Inbox
Notification center; auto-subscribe on create/assign/mention. **Priority** tab (configurable filter) vs Other. Keyboard-first (`G I`, `J/K`, `U` read, `H` snooze, `Backspace` delete). Snooze returns item at a time *or on new activity*. Reminders on any issue/doc. Cap 2,000 open notifications.

### 1.5 Triage
Status category acting as a project inbox for issues from integrations or outsiders. Actions: accept (`1`), decline (`2`), duplicate (`3`/`MM`), snooze (`H`). Rules (ordered, condition → set team/status/assignee/label/priority/**delegate to agent**). Rotating triage responsibility.

### 1.6 GitHub / GitLab
- Link by **branch name** containing key, **PR title** key, or **magic words** in PR title/description/commit: closing (`fixes`, `closes`, `resolves`, `implements`…), non-closing (`ref`, `part of`, `towards`…), relation (`relates to`), suppress (`skip`/`ignore KEY-1`). `KEY-NEW` creates an issue from a PR.
- Status automation: branch push / PR open / review / merge → mapped statuses; multiple PRs → transition when last one meets condition.
- Issue shows PR attachment with reviewer avatars + review state, checks, **preview links** (Vercel/Netlify/…, or any markdown link labelled "…Preview").
- Commit linking via push webhook. Optional two-way GitHub Issues sync.
- "Reviews": in-app diff review, guided reviews, risk scores, on-behalf-of agent attribution (needs code access) — large surface.

### 1.7 Releases (shipped 2026-04)
- **Pipeline** per product×environment (iOS prod, iOS nightly, web…). Type **continuous** (each deploy = completed release) or **scheduled** (dated, with stages like code-freeze/QA; started stages can be **frozen**).
- **Path filters** (globs) per pipeline for monorepos.
- CI CLI (`linear-release sync|update|complete`) scans commits since last release for issue keys/PR refs, attaches issues.
- An issue can appear in releases of several pipelines.
- "Move open issues to next release" when a scheduled release completes.
- **Release automation**: on release complete → move issues to Done (recommended pattern: merge → "Merged", release → "Done").
- **Release notes**: manual or AI-generated from included issues, per-pipeline template; **Changelog** tab aggregates notes chronologically.
