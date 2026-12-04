---
name: logging
description: How Denrei logs and traces with tracing and OpenTelemetry. Wide events, levels, which fields every line carries, what must never be logged. Use when adding or changing a log line, a handler, a job, a retry loop or an integration call, and when deciding a log level.
---

# Logging

Logs answer "what did Denrei just do, for whom, to what, and how did it end". The framework
already emits a span per request, query, job, cache lookup and outbound call; we add the domain
facts, not duplicates of those.

## Wide events

One event per meaningful outcome, with everything about it in fields:

```rust
// src/http/handlers/issues.rs
info!(workspace_id = %workspace.workspace_id, issue_id = %issue.issue_id, status = ?issue.status, "issue moved");
warn!(installation_id = %installation_id, attempt, error = format!("{error:#}"), "webhook delivery failed");
```

- The message is a short lowercase event (`issue moved`); facts go in fields.
- Ids are named `<entity>_id`, as in the code.
- Every line inside a request or job carries `workspace_id` when one exists.
- Errors: `error = format!("{error:#}")`, the whole chain on one line.
- Text from outside (titles, webhook bodies, agent output) goes in a `?` field, which escapes it.

## Levels

| Level | Examples |
|---|---|
| `error` | a job gave up, the database refused a write, startup failed |
| `warn` | a delivery failed and will retry, a client sent a bad request we did not expect |
| `info` | a state change a person cares about: issue moved, release shipped, agent session ended |
| `debug` | each retry attempt, sync fan-out detail |
| `trace` | per-message and per-row detail |

A retry loop logs the failure once at `warn`, each attempt at `debug`, the recovery at `info`.

## Never logged

Tokens, JWTs, cookies, API keys, webhook secrets, passwords, and the content of issues, pages or
agent transcripts. A type that holds a secret gets a `Debug` impl that prints a label, and a test
that formats it and checks the secret is absent.
