# Repo layout

Status: accepted 2026-12-04. The Rust side follows Laravel Rust's own structure, so the framework
docs and skills apply as written. The SPA lives in `ui/` instead of `resources/js`.

| Path | Contents |
|---|---|
| `Cargo.toml`, `build.rs` | the one application crate; library name `app` (framework rule) |
| `src/app.rs` | configuration: migrations, guards, route files, middleware |
| `src/routes/{api,channels}.rs` | route files; the SPA calls `api.rs` |
| `src/http/handlers/<resource>.rs` | one module per resource (`issues`, `epics`, `releases` …) |
| `src/http/middleware/`, `src/http/guards.rs` | workspace resolution, the auth guard chain |
| `src/models/` | one model per table |
| `src/policies/` | authorization per model |
| `src/jobs/`, `src/workflows/`, `src/events/`, `src/listeners/` | background work and domain events |
| `src/mcp/` | MCP server and tools |
| `src/console/` | `denrei` commands and the schedule |
| `database/migrations/`, `database/seeders/` | schema and demo data |
| `tests/<area>.rs` | HTTP-level tests through the public routes |
| `packages/kit/src/components/ui/` | primitives: shadcn on Base UI, owned source |
| `packages/kit/src/components/app/` | pure composed components: props in, JSX out, no data access |
| `ui/src/containers/` | components connected to data |
| `ui/src/features/<name>/` | one product surface each, imported only through its `index.ts` |
| `ui/src/routes/` | TanStack Router file routes; thin, they compose features |
| `ui/src/collections/` | TanStack DB collections and the live-sync client |
| `ui/src/commands/`, `ui/src/overlays/` | command registry, hotkeys, ⌘K, overlay stack |
| `packages/kit/src/theme/` | OKLCH theme generator, provider, scopes |
