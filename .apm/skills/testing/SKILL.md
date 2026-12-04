---
name: testing
description: Testing in Denrei across Rust and the UI. Which tier a test belongs to, where it lives (`tests/*.rs` through the public surface), the GIVEN/WHEN/THEN criterion block, behavior over implementation, keeping tests off real data, splitting pure logic out of coupled code, deterministic race tests, the mutation check for critical decisions, tenancy and auth tests, and what stays a manual list. Use when writing or judging any test, when a change has no obvious place to be tested, and before claiming a change is verified.
---

# Testing

`docs/spec/` is the spec: every status, message text and behavior a test asserts is written
there. Test what the spec says, and fix the spec when a test shows it is wrong.

**Rust tests live in `tests/*.rs` and go through the public surface** (routes, console commands,
jobs, the crate's public API). No `tests.rs` and no `#[cfg(test)]` module in `src/`: private code
is tested through the public behavior that uses it. A test never calls an internal when a public
call reaches the same code.

## Which tier

| The code touches | Tier |
|---|---|
| Pure logic: parsing, status transitions, version math, permission rules | plain `#[test]` in `tests/` |
| An endpoint, a policy, a job, a workflow | `#[laravel::test]` in `tests/<area>.rs`: real HTTP through the app, fresh Postgres per test (`refresh_database`), fakes for mail, queue and time |
| The live-sync wire (`/api/ws`: resume, ordering, reconnect) | `#[laravel::test]` with a real socket client against the running app |
| UI logic without rendering: selectors, URL state, formatting | Vitest `unit` project |
| A component or a whole page | a Storybook story; it runs as a browser test with axe set to error |
| A flow across pages, or the SPA against the real server | a live run in a real browser through the `brr` CLI, and an e2e test once the flow is stable |

Rendered output and user events are the public surface for React.

## Split pure logic out of coupled code

If a property needs a socket, a browser or a running server to assert, move the arithmetic or
bookkeeping into a free function or a plain struct and test that: ordering and dedupe, cursor
math, sort keys, URL parsing, event application. What remains is wiring, covered by a live run
or stated as uncovered.

## Never touch real data

Tests and live runs use the test database and scratch directories, never the dev database, a
real `.env`, real Clerk users or real API tokens. Never mutate the process environment in a test
(edition 2024 makes it `unsafe`, and tests run threaded): pass values in, or use the framework's
config fakes.

## Every test states its acceptance criterion

Each test is preceded by a comment block that states the criterion it proves, one clause per
line: a one-line description, then `GIVEN`, `WHEN`, `THEN`, and `AND` for each further condition
or outcome. The block names what the assertions check, in the test's literal values; it is the one
place a test carries a comment beyond a "why".

Write it for a newcomer: short lines, plain words, the caller's point of view ("we ask", "the
reply says"), no type or field names unless the test is about them. Run it past the `humanizer`
skill.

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

- snake_case test names that read as the criterion.
- Table tests with `#[test_case]`, one case per row.
- Assert against the literal message text, or the function that builds it.

## Test behavior, not implementation

Assert what a caller sees: status, body, the rows that changed, the event that went out, what
the screen shows. Never private fields, call counts, internal order, or defaults the caller never
set. A refactor that keeps the behavior keeps every test green.

## Always tested

- **Tenancy**: every new read or write endpoint gets the "other workspace" test above.
- **Authorization**: every policy rule gets an allowed and a refused case.
- **Both auth modes** where behavior differs (no-auth, Clerk, API token).

## Races, deterministically

An ordering race (two writers in one workspace, a socket resuming while events land, a job and a
request on the same row) is tested by holding one step back, never by sleeping or by looping
until it flakes:

1. Drive to the state just before the window (a socket is connected at event N).
2. Hold back the step that closes the window: keep a transaction open, or stop a fake before it
   delivers.
3. Run the racing action (a second write, a reconnect with `since=N`), then release the held step.
4. Assert what the client saw: each event exactly once, in order.
5. Mutation check: undo the fix (drop the advisory lock, read before subscribing) and watch the
   test fail.

No `sleep`, no `waitForTimeout`: drive time with the test clock in Rust and fake timers in Vitest,
and wait on a condition in Playwright.

## The mutation check

For a security- or data-critical decision (tenant scope, policy, token check, input limit, event
ordering, a lock), break the decision and watch a test fail:

```bash
cp src/<path>.rs <scratchpad>/f.bak
# invert the condition, delete the guard, drop the filter
just test 2>&1 | rg "FAILED|panicked"
cp -f <scratchpad>/f.bak src/<path>.rs
```

If nothing fails, the test asserts less than it appears to. That is the finding.

## What not to test

Framework behavior, wiring, forwarding, incidental defaults, wording. A tautological test, or a
test that cannot fail, reads as coverage and is worse than none.

## What only a human can check

A change that only a person can confirm (feel of an animation, drag and drop, focus flow) ends
with a numbered manual list in the reply: what to do, what to expect, what counts as failure.

```
1. Drag an issue from Todo to Done on the board.
   Expect: the card lands under Done, and a second tab moves it within a second.
   Fails if: the card snaps back, or the second tab needs a reload.
```

## Done

- `just verify` clean: fmt-check, check, lint (`-D warnings`), test, and the UI checks.
- Every new decision has a test; every critical one survived the mutation check.
- Every Rust test sits in `tests/*.rs`.
- Anything no test reaches is in a manual list, never implied to be covered.
