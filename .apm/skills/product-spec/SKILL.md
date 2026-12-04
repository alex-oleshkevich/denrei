---
name: product-spec
description: >-
  What Denrei (a Linear-style, agent-native issue tracker) is and must do.
  Use it before designing or building any product behavior: issues, epics,
  projects, statuses, labels, views, pages/wiki, apps, builds, releases,
  agents and delegation, agent sessions, internal agents, AI providers (BYOK),
  MCP tools, inbox, triage, todos,
  integrations, webhooks, signals, live sync over WebSocket, or Clerk/no-auth
  modes. Use it when a task says "how should X behave", "what fields does Y
  have", "which phase is Z in", or when writing API, schema or tests for those.
---

# Product spec

Denrei is a Linear-style issue tracker where agents are first-class
teammates. Rust backend (Laravel Rust), React + shadcn frontend, MCP server, Clerk or no-auth.
The spec was a draft v0 when it was split into the files under `references/`.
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

- Every write records `actor_id`, `actor_kind` and `on_behalf_of` for agent writes.
- Issue key = `<PROJECT_KEY>-<n>`, `n` monotonic per project; moving an issue
  gives a new key, the old key redirects. An issue has at most one epic.
- Statuses are per project in fixed categories (`triage, backlog, unstarted,
  started, completed, canceled` + system `duplicate`). Priority is a fixed
  5-level enum.
- Agents are **apps** (one model for agents and integrations); first-party
  integrations use only the public platform (apps, scopes, API, webhooks, signals).
- Mutations are HTTP; push is WebSocket; the append-only event log (with a
  per-workspace `seq`) feeds activity, inbox, webhooks and live sync.
- API tokens work identically in Clerk and no-auth modes; workspaces,
  memberships and roles live in our DB, not Clerk.
- Todos and acceptance criteria are separate records, never description
  checkboxes. Done gate: a completed status needs every criterion verified or
  waived. Agents cannot verify or waive.
- Release issue links come from CI (`denrei release`) or the `deploy` signal;
  planning is separate (planned vs shipped).

## Which reference to read

Section numbers (§) inside the references keep the original spec numbering.

| Task | Read | Spec § |
|---|---|---|
| Entities, relations, workspaces, roles, projects, meta fields | `${CLAUDE_SKILL_DIR}/references/domain-model.md` | 2, 3, 4.1, 4.2 |
| Issue fields, comments, epics, views, shortcuts, statuses, labels | `${CLAUDE_SKILL_DIR}/references/issues-and-epics.md` | 4.3-4.5 |
| Todos, acceptance criteria, agent threads, input requests | `${CLAUDE_SKILL_DIR}/references/todos-acceptance-requests.md` | 4.15 |
| Agent registry, sessions, activities, delivery channels, guidance, promptContext | `${CLAUDE_SKILL_DIR}/references/agents-and-delegation.md` | 4.9 |
| MCP tools and resources | `${CLAUDE_SKILL_DIR}/references/mcp-server.md` | 4.10 |
| Inbox, triage rules | `${CLAUDE_SKILL_DIR}/references/inbox-and-triage.md` | 4.11, 4.12 |
| Apps, builds, releases, planner, `denrei build`/`denrei release` | `${CLAUDE_SKILL_DIR}/references/releases.md` | 4.7, 4.8 |
| Roadmap: epics and releases on a timeline, edit dates by drag, risk marks | `${CLAUDE_SKILL_DIR}/references/roadmap.md` | 4.21 |
| Workflows: trigger → steps builder, node catalog, dry-run test, runs, guards | `${CLAUDE_SKILL_DIR}/references/workflows.md` | 4.22 |
| Apps/OAuth/scopes, VCS, CI, chat, outbound webhooks, inbound signals | `${CLAUDE_SKILL_DIR}/references/integrations.md` | 4.13 |
| Event log, WebSocket protocol, topics, resume, resync | `${CLAUDE_SKILL_DIR}/references/live-sync.md` | 4.14 |
| Clerk vs none, auth middleware, principals | `${CLAUDE_SKILL_DIR}/references/auth-modes.md` | 5 |
| Assistant chat, proposal cards, apply/undo, BYOK model provider | `${CLAUDE_SKILL_DIR}/references/assistant.md` | 4.17 |
| Loops: agent automations, triggers, runs, templates | `${CLAUDE_SKILL_DIR}/references/loops.md` | 4.18 |
| Pages wiki, wikilinks, editor features | `${CLAUDE_SKILL_DIR}/references/pages-wiki.md` | 4.6 |
| Explicit non-goals, stack summary, phases 1-5 | `${CLAUDE_SKILL_DIR}/references/scope-and-phasing.md` | 4.16, 6, 7 |
| References, brand kit, plan Design view (live HTML screens), design check, reference storage | `${CLAUDE_SKILL_DIR}/references/design-and-references.md` | 4.20 |
| AI providers, internal agents, off state, usage and budget | `${CLAUDE_SKILL_DIR}/references/ai-and-internal-agents.md` | 4.19 |
| What Linear does and which parts we copy | `${CLAUDE_SKILL_DIR}/references/linear-research.md` | 1 |

Related skills: `ui-design` (how it looks), `ui-components` (which components),
`tech-stack` (libraries and layout).

## Done

A change matches the spec text for the behavior it touches, keeps the
invariants above, and stays inside the phase it belongs to. If the spec is
silent or lists the question under open decisions, say so instead of guessing.
