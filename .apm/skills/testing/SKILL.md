---
name: testing
description: Testing in Denrei across Rust and the UI. Which tier a test belongs to, where it lives, the GIVEN/WHEN/THEN criterion block, behavior over implementation, the mutation check for critical decisions, tenancy and auth tests, and what stays a manual list. Use when writing or judging any test, when a change has no obvious place to be tested, and before claiming a change is verified.
---

# Testing

## Which tier

| The code touches | Tier |
|---|---|
| Pure logic: parsing, status transitions, version math, permission rules | plain `#[test]` in `tests/` |
| An endpoint, a policy, a job, a workflow | `#[laravel::test]` in `tests/<area>.rs`: real HTTP through the app, fresh Postgres per test (`refresh_database`), fakes for mail, queue and time |
| UI logic without rendering: selectors, URL state, formatting | Vitest `unit` project |
| A component or a whole page | a Storybook story; it runs as a browser test with axe set to error |
| A flow across pages, or the SPA against the real server | `playwright-cli` live run, and an e2e test once the flow is stable |

Tests go through the public surface: routes for Rust, rendered output and user events for React.
Rust tests live in `tests/*.rs`, never in `src/`.

## Every test states its criterion

A comment block above each test, written for a newcomer, in the caller's words:

```rust
// tests/issues.rs
// A member cannot read another workspace's issue.
// GIVEN an issue in workspace "acme"
// WHEN a member of workspace "globex" asks for it by id
// THEN the reply is 404, not 403
// AND the reply says nothing about the issue
#[laravel::test]
async fn an_issue_is_invisible_outside_its_workspace() {
```

## Test behavior, not implementation

Assert what a caller sees: status, body, the rows that changed, the event that went out, what
the screen shows. Never private fields, call counts or internal order. A refactor that keeps the
behavior keeps every test green.

## Always tested

- **Tenancy**: every new read or write endpoint gets the "other workspace" test above.
- **Authorization**: every policy rule gets an allowed and a refused case.
- **Both auth modes** where behavior differs (no-auth, Clerk, API token).

## The mutation check

For a security- or data-critical decision (tenant scope, policy, token check, input limit),
break it on purpose and watch a test fail:

```bash
# break the condition, then
just test 2>&1 | rg "FAILED|panicked"
# restore it
```

If nothing fails, the test asserts less than it seems. That is the finding.

## What not to test

Framework behavior, wiring, wording, incidental defaults. No sleeps: drive time with the test
clock. A test that cannot fail is worse than none.

## What only a human can check

A change that only a person can confirm (feel of an animation, drag and drop, focus flow) ends
with a numbered manual list in the reply: what to do, what to expect, what counts as failure.

## Done

`just verify` is clean, every new decision has a test, every critical one survived the
mutation check, and anything untested is in a manual list.
