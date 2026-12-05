# Backend

Status: accepted 2026-12-04. Approved crates: `laravel-rust`, `jsonwebtoken`, `utoipa`, `rmcp`,
`axum` (`ws` feature),
`rust-embed` (the SPA in the release binary). Rows marked **Spike** need a short proof before code depends on them.

| Need | Pick | Notes |
|---|---|---|
| Framework | **Laravel Rust** (`laravel-rust`, pinned `=0.2.x`, `default-features = false`) on Axum + Tokio + SQLx | Beta: pin exact, upgrade deliberately with the `upgrading-laravel-rust` skill. No `inertia` feature: the UI is a SPA over the JSON API |
| Database | **PostgreSQL only** (`database-postgres`) | Full-text search, `LISTEN/NOTIFY`, concurrent writers, the database queue. Self-hosted runs Postgres beside the binary (compose) |
| Models and queries | Laravel `#[model]`, relationships with explicit `with` loading, `db::query!` for reports | No lazy loading, so no N+1 by design |
| Migrations | Laravel schema builder in `database/migrations/`, compiled into the binary | `denrei migrate` on a server needs no source tree |
| Schema conventions | `uuid` keys (v7, set by the model on create); fixed value sets as text + CHECK (`enumeration()`, `#[derive(Enum)]`), never native enums; `timestamptz`; a membership is ended with `removed_at`, not deleted | A native enum value cannot be removed, and each bound value needs a cast |
| Auth | One guard chain of `RequestGuard`s: API token (`dr_` prefix, sha256 stored) → Clerk session JWT → none | `docs/spec/auth-modes.md` §5. API tokens work the same in both modes |
| Clerk mode | Networkless JWT check against Clerk's JWKS (cached) | `jsonwebtoken`. Clerk supplies identity only |
| No-auth mode | Guard returns the local owner | `serve` refuses a non-loopback bind in none mode, with `APP_ENV` local or testing, and with `APP_DEBUG=true`, unless `--insecure-public` |
| Tenancy | `workspace_id` on every owned row; the workspace resolved once per request in middleware | Never fall back to another workspace. A query without the workspace scope is a security bug |
| Authorization | Laravel policies in `src/policies/` | Same scopes back app installs (`issues:create`, `app:assignable` …) |
| Jobs and timers | Laravel queues (database driver on Postgres), durable workflows, scheduler | Replaces River. Webhook delivery and retries, notification fan-out, agent timers |
| Live sync | Our own `/api/workspaces/{slug}/ws` in the binary (spec `live-sync.md`): `record_change` bumps `workspaces.last_sync_id` (the row lock orders commits) and sends `pg_notify` with ids only; one `PgListener` per process loads each changed row once and fans it out through a per-workspace `tokio::broadcast` | Not the framework's Reverb: its server is dev-only (production is Laravel Cloud), no custom broadcast driver, no catch-up. Wrap `on_upgrade` in Laravel's `Context::scope`; check `Origin` and workspace access on connect. `LISTEN` needs a direct connection, not a transaction pooler |
| API contract | `utoipa` (pinned `=6.0.x`) OpenAPI 3.1 from the handler and input types, exported by `denrei openapi:export` → `openapi-typescript` + `openapi-fetch` in the SPA | Spike passed (2026-12-04). `just api-check` in `verify`: regenerate, Redocly lint, `route:list` vs spec diff, `tsc`. `Sometimes<T>` and `Timestamp` need unchecked `#[schema(value_type = ..)]` overrides until laravel-rust gets an `openapi` feature; response bodies are checked by feature tests against `ApiDoc::openapi()`. TypeScript stays on 5.x |
| MCP | `rmcp` (pinned `=3.12.x`): a Laravel `POST /mcp` route behind the API-token guard, `legacy_session_mode(false)` + `NeverSessionManager`; stdio via `denrei mcp` | Spike passed (2026-12-04). Wrap `call_tool` and other DB-touching handlers in the captured Laravel `Context::scope`, or DB calls panic. Set `allowed_hosts` from `APP_URL`. Tasks: rmcp has the protocol; we write a Postgres task store |
| OAuth 2.1 server (apps) | **Spike** before E7 | Auth code + PKCE, client_credentials, Client ID Metadata Documents, RFC 9207 `iss` |
| Inbound mapping | **Spike**: a CEL crate | `docs/spec/integrations.md` §4.13.6 |
| Markdown | `pulldown-cmark` | Mentions, issue keys, `[[wikilinks]]`; storage stays markdown |
| Files | Laravel filesystem: local disk, `s3` feature for S3/R2/MinIO | Presigned uploads; limits per `docs/spec/` |
| Cache and rate limits | Laravel cache (database store) and rate limiting | Redis feature only when one instance is not enough |
| VCS, chat | Laravel HTTP client against the vendor REST APIs | An SDK only where the API surface is large (`octocrab` for GitHub, approval needed) |
| Mail | Laravel mail (Resend transport) | Enables the `minijinja` feature for templates |
| Observability | `tracing` wide events; `opentelemetry` feature in production | `logging` skill |
| Tests | `#[laravel::test]` with `refresh_database` on Postgres; `test_case` (dev-dependency, approved) for table tests | `testing` skill |

**We run no models.** Agents are external apps that talk to Denrei over the API and MCP. Revisit
only for small built-in features such as release-note polishing.
