# Domain model, workspaces and projects

Original spec sections: §2, §3, §4.1, §4.2. Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`.

## 2. Product principles
1. **Keyboard-first, instant UI** — Linear's feel is the product: optimistic updates, command palette, single-key shortcuts, no spinners on navigation.
2. **Agents are teammates, humans are accountable** — delegate ≠ assignee; every agent action visible and attributable.
3. **Project is the unit** — statuses, labels, apps, releases, pages, repos, agent guidance all scoped to a project; workspace adds shared labels, members, agents and the Wiki.
4. **Markdown everywhere agents touch** — issues, pages, release notes round-trip as markdown through MCP.
5. **Same behavior with or without auth** — auth mode changes only who you are, never what features exist.

---

## 3. Domain model

```mermaid
erDiagram
  USER ||--o{ MEMBERSHIP : has
  WORKSPACE ||--o{ MEMBERSHIP : has
  WORKSPACE ||--o{ PROJECT : contains
  WORKSPACE ||--o{ AGENT : installs
  WORKSPACE ||--o{ LABEL : "global labels"
  PROJECT ||--o{ LABEL : "project labels"
  PROJECT ||--o{ STATUS : "workflow"
  PROJECT ||--o{ ISSUE : contains
  PROJECT ||--o{ EPIC : contains
  PROJECT ||--o{ PAGE : contains
  WORKSPACE ||--o{ PAGE : "wiki"
  EPIC }o--o{ PAGE : "pages"
  PAGE }o--o{ PAGE : "links"
  PROJECT ||--o{ APP : contains
  PROJECT ||--o{ RELEASE : contains
  PROJECT ||--o{ REPO_LINK : "repos"
  EPIC ||--o{ ISSUE : groups
  ISSUE ||--o{ ISSUE : "sub-issues"
  APP ||--o{ APP_VERSION : "version history"
  RELEASE }o--o{ APP : "covers (version)"
  RELEASE |o--o{ ISSUE : "planned in"
  ISSUE }o--o{ APP : "affects"
  ISSUE ||--o{ AGENT_SESSION : "delegations"
  AGENT_SESSION ||--o{ ACTIVITY : emits
  ISSUE ||--o{ EVIDENCE : "results of work"
  AGENT_SESSION ||--o{ EVIDENCE : publishes
  EVIDENCE }o--o{ TODO : "links"
  EVIDENCE }o--o{ CRITERION : "links"
  PROJECT ||--o{ REFERENCE : "brand kit and files"
  REFERENCE }o--o{ ISSUE : "attached to (also plan, project)"
  PROJECT ||--o{ MOCKUP : "Mockups list"
  PLAN |o--o{ MOCKUP : "Design view"
  MOCKUP }o--o{ ISSUE : "built against"
  ISSUE ||--o{ GIT_LINK : "PRs/commits/branches"
```

Key rules:
- **Actor** = human user or agent. Every write records `actor_id` and `on_behalf_of` (human who delegated) for agent writes.
- **Issue key** = `<PROJECT_KEY>-<n>`, `n` per-project monotonic. A future move of an issue to another project gives a new key, the old key redirects, and clears its release and apps (`releases.md`, Issues in a release).
- An issue belongs to **at most one epic**; sub-issues inherit epic by default.
- **Evidence** is a first-class record on an issue (optionally on its session), linked many-to-many to todos and acceptance criteria; criteria and todos reference evidence ids, never inline refs. Details in `todos-acceptance-requests.md` §4.15.
- **Reference** is a file or link with a text summary, attached to any number of targets (project, plan, issue); a project's `brand` references form that project's brand kit (a project setting). An issue inherits issue → plan → project → brand kit (the project's references, then its brand kit). Bytes in object storage by content hash, metadata in the DB. Details in `design-and-references.md` §4.20.
- **Mockup** (`MCK-n`) belongs to a project and optionally a plan: device, versions of live HTML, comments, an approved version, optional variant-of link. Issues link to it (`mockupKeys`); approving adds the criterion "Matches mockup MCK-n". It is referenced from pages and comments (`[[mockup:MCK-1]]`). Details in `design-and-references.md` §4.20.3.
- Statuses: per-project, categories fixed as Linear (`backlog, unstarted, started, completed, canceled` + system `duplicate`). New project seeds a default workflow (copyable from a template project).
- Labels: workspace-scope or project-scope; label groups single/multi-select; archive & merge. Project-scope label names may shadow workspace labels only after explicit "convert" (avoid two `bug` labels).

---

### 4.1 Workspaces & members — P0
- A user belongs to many workspaces; switcher + `⌘K → Switch workspace`. URL: `/<workspace-slug>/…`.
- Roles: `owner`, `admin`, `member`. Every member sees every project.
- **Add members by exact email**, with a role; there is no list of users to pick from. Every email gets an invitation, with or without an account, so no account is exposed and nobody joins without consent (7 days; resend issues a new link and expiry, revoke ends it; at most 50 invitation emails per user per hour). Accepting needs a signed-in user with the invited email. Owners and admins manage members; nobody changes their own role or status, nobody changes an owner, and `owner` is never granted here. Members are disabled, never deleted. Every active member sees the member list and pending invitations, live.
- Later: Members → Invite also offers a shareable **invite link**: one per workspace, with its own role (default Member), Copy link and Reset link (confirm; the old link stops working, no undo).
- Workspace settings: name, slug, members, global labels, agents, integrations, agent guidance, API (one settings section: base URL and docs, personal tokens with scopes/expiry, OAuth applications, who may create keys).

### 4.2 Projects — P0
Self-contained unit (Jira-project semantics).
- Fields: name, key (2–5 uppercase letters or digits starting with a letter, unique per workspace; changing it breaks old links, there is no redirect), hue, description, lead, status (active/paused/archived).
- **Meta fields** (typed key/value, project-defined):
  - built-ins: `repositories[]` (provider + owner/name), `default_branch`, `branch_format` (e.g. `{user}/{key}-{slug}`), `local_workspace` (path hint for local agents). Environments are not a meta field: they have their own model (see releases.md §4.7a) and are rendered into agent context and exposed via MCP alongside the meta fields.
  - custom: text, url, select, number, date, user.
  - All meta fields are rendered into agent `promptContext` and exposed via MCP.
- Per-project settings: workflow statuses (CRUD, reorder within category, default status), labels, apps, version scheme, git automation map, agent guidance, triage rules, Definition of done (default criteria; "Todos completed by agents need evidence", default off), evidence quota.
- Project templates: create project from another (copy statuses, labels, apps, guidance).
- Delete: owners and admins delete a project from project settings → Danger zone by typing its name, from a signed-in session only (API keys, OAuth connections and agents are refused). The delete is permanent: it removes the project's issues, epics, pages, labels, statuses, memories and files, and the relations and links other projects have to its issues.

#### Project features — P0
Five parts of a project are optional, because not every project needs them. Settings → **Features** (second page of project settings, after Members) lists one switch per part, each with a one-line description:

| Switch | Covers | Description |
|---|---|---|
| **Mockups** | Mockups, the plan Design view | Design screens that agents build against. |
| **Environments and deployments** | Environments, deployments, temporary PR environments | Where each issue is deployed, including temporary pull request environments. |
| **Releases and apps** | Releases, the planner, changelog and Apps | Dated releases and the apps they ship. Apps exist to plan releases, so one switch covers both. |
| **Roadmap** | The Roadmap timeline (`roadmap.md`, §4.21) | A timeline of epics and releases by date. |
| **Workflows** | Workflows and their runs (`workflows.md`, §4.22) | Automations that react to issue, pull request and release events. |

- The **Releases and apps** row is later: version 1 always shows releases and apps (`releases.md`, Later).
- Model: `project.features = { mockups, environments, releases, roadmap, workflows }` (the `releases` key is later, `releases.md`), booleans, **all on by default** (new projects, and projects that never stored the field). The seeded API demo project has Roadmap off. Workflows off hides its sidebar item and routes, and no event starts a workflow; workflows and runs are kept.
- **Off hides, never deletes.** Mockups, environments and deployments keep their data and come back, unchanged, when the switch is turned on again (releases and apps too, later). Turning one off asks for a confirmation **only when the project has data in it**, and says what is kept ("Your 12 mockups stay and come back if you turn Mockups on again."); for Roadmap the data is the project's dated epics. Roadmap off leaves epics and releases untouched; with Releases and apps off (later) the Roadmap shows no release lane.
- A feature that is off **vanishes everywhere for that project**:
  - **Navigation and routes**: its sidebar items and ⌘K commands (`Go to Mockups`, `Go to Releases`, `Go to Apps` (later), `Go to Roadmap`, `Go to Environments`, `Go to Changelog`, `New mockup…`) are hidden. Opening its URL (`/mockups`, `/mockup/<key>`, `/releases`, `/apps` (later), `/changelog`, `/roadmap`, `/environments`) shows one empty state, "<Feature> is turned off for this project", with **Turn on in settings** going to Settings → Features. The project layout handles this once, not each page.
  - **Search and ⌘K results** leave out its objects (mockups; releases and apps later).
  - **Issues, lists and epics**: Environments off hides the Deployed property, list column, filter, activity lines and the epic rollup. Releases off (later) hides the issue Release and Apps properties, the release display option, and the Release and Apps pickers in the create dialog and quick view, and the epic release controls. Mockups off hides the issue Mockups block and cards, and no mockup link or "Matches mockup" criterion is created.
  - **Editor**: `[[` and `#` pickers leave out the feature's objects (also those of other projects that turned it off), and the `/mockup` command goes. Existing embeds and chips still render.
  - **Planning**: the plan's Design tab is hidden while Mockups is off in the plan's project, Finish creates no mockup links, and the target-release control goes while Releases is off (later).
  - **Settings**: the project settings entries for Apps (later) and Environments are hidden when their switch is off.
  - **Agents and MCP**: `agentContextFor` and the issue context blocks (`promptContext`, delegation payload) leave out the `Environments` block and the `Mockups` block when those features are off for the issue's project. MCP tools of a feature that is off for the project are omitted from `tools/list` for tokens scoped to it and return `feature_disabled` when called with an explicit project: `mockup_get` (Mockups), `environment_list` and `deployment_list` (Environments), `release_*`, `release_plan`, `app_list` and `build_list` (Releases and apps; later). `project_get` reports the `features` object.

**Workflow / WorkflowRun** (`workflows.md`, §4.22; mock types in `ui/src/mock/workflow-types.ts`)
- `Workflow`: `id`, `project`, `name`, `enabled`, `status` (`draft | published`), `version`, `trigger` + `graph {nodes[{id, type, name?, config}], edges[{from, to, branch?}]}` (draft), `published` snapshot `{version, trigger, graph, publishedAt}`, `owner`, timestamps. Workflow MCP tools (`workflow_*`) follow the Workflows switch like the other feature tools.
- `WorkflowRun`: `id`, `workflow`, `version`, `startedAt`, `durationMs`, `status` (`ok | failed | skipped`), `event` (summary) and `eventId`, `parentRun?`, `note?`, `steps[{node, status (ok | skipped | would-do | failed), message, input?, output?, startedMs, durationMs, branch?}]`.
