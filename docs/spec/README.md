# Product spec

Denrei is a Linear-style issue tracker where agents are first-class
teammates. Rust backend (Laravel Rust), React + shadcn frontend, MCP server, Clerk or no-auth.
The spec was a draft v0 when it was split into the files under ``.
Priorities: **P0** = MVP, **P1** = next, **P2** = later. Evidence: sections
about Linear describe what Linear does (research, 2026-11-12); everything else
is our decision.

## Principles (do not violate)

1. **Keyboard-first, instant UI**: optimistic updates, command palette,
   single-key shortcuts, no spinners on navigation.
2. **Agents are teammates, humans are accountable**: delegate is not assignee;
   every agent action is visible and attributable.
3. **Project is the unit**: statuses, labels, apps, releases, pages,
   repos and agent guidance are scoped to a project; the workspace adds shared
   labels, members and agents.
4. **Markdown everywhere agents touch**: issues, pages and release notes
   round-trip as markdown through MCP.
5. **Same behavior with or without auth**: auth mode changes who you are, never
   which features exist.

## Invariants

- Every write records `actor_id` and `on_behalf_of` for agent writes.
- Issue key = `<PROJECT_KEY>-<n>`, `n` monotonic per project. An issue has at most one epic.
  A future move of an issue to another project gives a new key, the old key redirects,
  and clears its release and apps.
- Statuses are per project in fixed categories (`backlog, unstarted,
  started, completed, canceled` + system `duplicate`). Priority is a fixed
  5-level enum.
- Agents are **apps** (one model for agents and integrations); first-party
  integrations use only the public platform (apps, scopes, API, webhooks, signals).
- Mutations are HTTP; push is WebSocket: every change reaches every open client,
  ordered by a per-workspace `sync_id`. The append-only activity log feeds
  activity, inbox and webhooks.
- API tokens work identically in Clerk and no-auth modes; workspaces,
  memberships and roles live in our DB, not Clerk.
- Todos and acceptance criteria are separate records, never description
  checkboxes. A criterion's status is open, passed or failed. People and agents
  set it. Nothing blocks on it.
- A release's issues are planned by people and agents. People, scripts, CI and
  agents tell Denrei that a release was released, through the API or MCP (`release_ship`).

## Which reference to read

Section numbers (§) inside the references keep the original spec numbering.

| Task | Read | Spec § |
|---|---|---|
| Entities, relations, workspaces, roles, projects, meta fields | `domain-model.md` | 2, 3, 4.1, 4.2 |
| Issue fields, comments, epics, views, shortcuts, statuses, labels | `issues-and-epics.md` | 4.3-4.5 |
| Todos, acceptance criteria, agent threads, input requests | `todos-acceptance-requests.md` | 4.15 |
| Agent registry, sessions, activities, delivery channels, guidance, promptContext | `agents-and-delegation.md` | 4.9 |
| MCP tools and resources | `mcp-server.md` | 4.10 |
| Inbox, triage rules | `inbox-and-triage.md` | 4.11, 4.12 |
| Apps and live versions, releases, readiness, version scheme, API and MCP (scripts and CI report a release with `release_ship`); builds, planner and CI triggers are later | `releases.md` | 4.7, 4.8 |
| Roadmap: epics and releases on a timeline, edit dates by drag, risk marks | `roadmap.md` | 4.21 |
| Workflows: trigger → steps builder, node catalog, dry-run test, runs, guards | `workflows.md` | 4.22 |
| Apps/OAuth/scopes, VCS, CI, chat, outbound webhooks, inbound signals | `integrations.md` | 4.13 |
| Activity log, live sync, WebSocket protocol, reconnect | `live-sync.md` | 4.14 |
| Clerk vs none, auth middleware, principals | `auth-modes.md` | 5 |
| Assistant chat, proposal cards, apply/undo, BYOK model provider | `assistant.md` | 4.17 |
| Loops: agent automations, triggers, runs, templates | `loops.md` | 4.18 |
| Pages wiki, wikilinks, editor features | `pages-wiki.md` | 4.6 |
| Explicit non-goals, stack summary, phases 1-5 | `scope-and-phasing.md` | 4.16, 6, 7 |
| References, brand kit, plan Design view (live HTML screens), design check, reference storage | `design-and-references.md` | 4.20 |
| AI providers, internal agents, off state, usage and budget | `ai-and-internal-agents.md` | 4.19 |
| What Linear does and which parts we copy | `linear-research.md` | 1 |

Related: `docs/ui/design/` (how it looks), `docs/ui/components/` (which components),
`docs/stack/` (libraries and layout).

## Done

A change matches the spec text for the behavior it touches, keeps the
invariants above, and stays inside the phase it belongs to. If the spec is
silent or lists the question under open decisions, say so instead of guessing.
