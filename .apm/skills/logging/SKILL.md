---
name: logging
description: How Denrei logs and traces: structured events and spans with tracing, JSON in production, OpenTelemetry. Event messages, field names, span context, errors, levels, what must never be logged. Use when adding or changing a log line, a span, a handler, a job, a retry loop or an integration call, and when deciding a log level.
---

# Logging

Logs are structured data, not prose: every line is an event with a fixed message and typed
fields, nested in spans that carry the context. An aggregator must be able to answer "every
failed delivery for installation 42" with one field query, never a regex over text.

Laravel Rust already runs each request, command, job and scheduled task in a span (request id,
method, route, job name and attempt), logs every 5xx with its cause chain, and writes the
request summary line. We add the domain facts. Framework docs: `logging.md`, `tracing.md`,
`context.md`.

## Events

```rust
// src/http/handlers/issues.rs
info!(issue_id = %issue.issue_id, from = ?previous, to = ?issue.status, "issue moved");
warn!(installation_id = %installation_id, attempt, error = %format_args!("{error:#}"), "webhook delivery failed");
```

- **The message is a constant**: a short lowercase past-tense event (`issue moved`,
  `webhook delivery failed`). Values never go into the message string; they go in fields, so
  every occurrence groups under one message.
- **Fields are a schema.** snake_case; ids are `<entity>_id` as in the code; units in the name
  (`duration_ms`, `size_bytes`, `count`); one name means one thing everywhere.
- **Field values keep their type**: numbers, bools and strings bare; `%` for `Display` (ids,
  timestamps); `?` for `Debug` (enums, outside text, which `?` escapes).
- No `println!`/`eprintln!`/`dbg!`: they bypass levels, spans and the JSON format.

## Context lives in spans

Set a fact once where it becomes known; every event below inherits it.

- **Tenancy**: the workspace middleware calls `laravel::context::add("workspace_id", ..)` once;
  every later line in that request or job carries it. Do not repeat `workspace_id` on events.
- **A unit of work** (an integration call, a sync fan-out, an agent run step) gets
  `#[tracing::instrument(skip_all, fields(installation_id = %installation_id))]`. Always
  `skip_all`, then name the fields: arguments may hold secrets or content.
- **A value known only later** (a created id, a result count): declare it
  `fields(issue_id = tracing::field::Empty)` and fill it with `Span::current().record(..)`.
- Spawn with `laravel::task::spawn`, which carries the context and the span; `tokio::spawn`
  drops both (and Laravel helpers panic inside it).

## Errors

- A handler returns the error; the framework logs every 5xx once, with its chain. Logging it
  as well writes it twice. 4xx are expected outcomes, not log lines.
- Log an error only where it is handled and not returned (a retry, a fallback, a swallowed
  failure): `error = %format_args!("{error:#}")` keeps the whole chain on one line.

## Levels

| Level | Examples |
|---|---|
| `error` | a job gave up, the database refused a write, startup failed |
| `warn` | a delivery failed and will retry, a client sent a bad request we did not expect |
| `info` | a state change a person cares about: issue moved, release shipped, agent session ended |
| `debug` | each retry attempt, sync fan-out detail |
| `trace` | per-message and per-row detail |

A retry loop logs the failure once at `warn`, each attempt at `debug`, the recovery at `info`.

## Output

`LOG_FORMAT=json` in production and in the self-hosted image (one object per line; fields,
spans and context as keys; `trace_id`/`span_id` when OpenTelemetry is on). `text` locally.
Tune noise with targets, not by deleting events: `LOG_LEVEL=info,app=debug,hyper=warn`.

## Never logged

Tokens, JWTs, cookies, API keys, webhook secrets, passwords, and the content of issues, pages or
agent transcripts: log ids and sizes instead. A type that holds a secret gets a `Debug` impl
that prints a label, and a test that formats it and checks the secret is absent.
