# Not planned, tech stack summary and phasing

Original spec sections: §4.16, §6, §7. Section numbers (§) in this file keep the original spec numbering; see the map in `README.md`.

### 4.16 Not planned (explicit)
Cycles/sprints, Gantt dependencies, initiatives, customer requests, SLAs, insights/analytics, MS Teams, email intake, in-app code review, GitHub issue two-way sync, mobile apps. Revisit after P1. The read-only epics and releases timeline is planned (§4.21, `roadmap.md`).

---

### 4.17–4.18 Assistant, Loops and planning features (added)
| Feature | Priority | Notes |
|---|---|---|
| Definition of Ready, dependency-aware planning (warnings, epic critical path, earliest release) | P0 | part of release planning (§4.8) |
| Assistant (§4.17: chat, proposal cards, apply/undo, BYOK) | P1 | `assistant.md` |
| Spec → issues ("Break down into issues"), re-plan proposals | P1 | depend on the Assistant cards |
| Design and references (§4.20: references with inheritance and brand kit, plan Design view with live HTML screens, design check in Review, `references.*` MCP tools) | P1 | `design-and-references.md`; storage through `go-components/files`; Figma import not planned |
| Loops (§4.18: schedule/issue triggers, runs, templates) | P1 | `loops.md`; run as agent sessions |

Still **not planned**: cycles, initiatives and Gantt dependencies (see §4.16 above). The Roadmap timeline (§4.21, P1) is planned.

---


## 6. Tech stack

Component choices per page: the `docs/ui/components/`.

The stack table moved to the `docs/stack/`. Logic stays in Rust; TanStack DB collections + optimistic transactions + live push (§4.14) give most of the local-first feel without a second server.

```mermaid
flowchart TB
  subgraph Clients
    UI[React SPA]
    MCPC[MCP clients: Claude Code, Codex, Cursor]
    RUN[denrei agent run]
    CI[CI: denrei release]
  end
  subgraph Server[denrei serve - Rust binary]
    API[REST /api]
    WS[WebSocket /ws]
    MCP[/mcp/]
    WH[git webhooks /hooks]
    Q[queue workers]
  end
  PG[(Postgres)]
  GH[GitHub / GitLab]
  AG[Hosted agents]
  UI --> API & WS
  MCPC --> MCP
  RUN --> WS & MCP
  CI --> API
  GH --> WH
  API & MCP & WH --> PG
  Q --> PG
  Q -->|signed webhooks| AG
  Q -->|API| GH
```

---

## 7. Phasing

| Phase | Scope |
|---|---|
| 1 — Core tracker | auth (both modes), workspaces, projects with statuses and labels; issues (type, create, edit, sub-issues, relations, archive, trash with 30-day restore, move between projects); list and board views (Active / Backlog / All, grouping, ordering, manual drag order, filters in the URL); My issues; epics list and detail; comments (markdown, stored @mentions, one reply level); activity log; todos and acceptance criteria (open, passed or failed; nothing blocks on them); ⌘K command palette and shortcuts from one command registry; WebSocket live sync for every entity |
| 2 — Platform + Agents + MCP | project meta fields, apps/OAuth/scopes/manifests, outbound webhooks (+ delivery log), canonical inbound signals, attachments; agents as apps, delegation, sessions/activities/plan/signals, guidance, promptContext, MCP server, `denrei agent run`, Inbox |
| 3 — Releases | apps (planned/continuous, tracks, rollout), builds, multi-app releases (stages, freeze), issue reach, status automations, planner, readiness, release notes, changelog, `denrei build report` / `denrei release` CLI, `deploy` signal |
| 4 — Code + CI + Pages | GitHub/GitLab VCS providers, GitHub Actions/GitLab CI/CircleCI providers + templates, PR/CI cards; Pages wiki with wikilinks/backlinks, history |
| 3 — Releases (cont.) | Definition of Ready and dependency-aware planning ship with the planner (P0) |
| 5 — Chat + P1 sweep | chat capability layer → Slack, Discord, Telegram; CEL-mapped inbound webhooks; directory for public apps; triage + rules, Assistant, Loops, spec → issues and re-plan proposals, OAuth for MCP, push/email, page history/import/export |

Pages could swap with Releases if documentation matters sooner.

Saved views and search come after phase 1; their phase is not set yet.
