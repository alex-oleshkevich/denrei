---
name: tech-stack
description: >-
  Denrei's chosen libraries, repo layout and known risks. Use it before
  adding a dependency, picking a library (auth, live sync, API contract, MCP,
  queue, editor, forms, hotkeys), deciding where a new Rust module or UI
  folder goes, or when asked "what do we use for X", "where does X live",
  "what is the fallback if the beta breaks".
---

# Tech stack

One binary built with Laravel Rust serves the JSON API, MCP, webhooks, queue workers and the
built React SPA. Postgres is the only database. It runs self-hosted (no-auth or Clerk) and as SaaS
(Clerk), with the same features in both modes.

## Rules

- The framework's feature comes first: queues, workflows, cache, rate limits, files, mail,
  policies, tests. A new crate or npm package needs the user's approval (`code-style`).
- Laravel Rust is a beta: its version is pinned exactly and upgraded on purpose, never by
  `cargo update`.
- All business logic lives in Rust. The UI renders, edits optimistically and syncs; it never
  decides.
- Risky picks keep a working fallback: TanStack DB (RC) → Query cache patching; TanStack Hotkeys
  (beta) → `react-hotkeys-hook`; `utoipa` → `ts-rs`.
- A row marked **Spike** in a reference is not decided. Prove it in a throwaway branch and update
  the row before code depends on it.

## Which reference to read

| Task | Read |
|---|---|
| Backend library: auth, tenancy, jobs, live sync, MCP, OAuth, files, tests | `${CLAUDE_SKILL_DIR}/references/backend.md` |
| Frontend library: routing, data, forms, hotkeys, editor, themes, lint, tests | `${CLAUDE_SKILL_DIR}/references/frontend.md` |
| Where a new module, route, collection or component belongs | `${CLAUDE_SKILL_DIR}/references/repo-layout.md` |

Related skills: `product-spec` (what the features need), `ui-components`, the Laravel Rust skills.

## Done

The dependency is the one listed here (or the change updates the reference with the reason),
it lives at the listed path, and its fallback still works.
