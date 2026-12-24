---
name: testing
description: Testing in Denrei. Which tests to write and which to delete (Rust only; the UI has no automated tests), where a test lives (`tests/it/*.rs` through the public surface), the GIVEN/WHEN/THEN criterion block, behavior over implementation, keeping tests off real data, deterministic race tests, the mutation check, and what stays a manual list. Use when writing, judging, reviewing or deleting any test, when fixing a bug, when a change seems to need a test, and before claiming a change is verified.
---

# Testing

A test is code that every later change must carry. Write one only when it guards something that
would hurt a user or another system if it broke. Fewer, stronger tests beat many weak ones.

## What earns a test

A Rust test earns its place only if it guards one of these:

- **Security and tenancy**: workspace scope, each policy rule (allowed and refused), authentication
  (session, API key, OAuth, Clerk, runner token), input caps and validation at a trust boundary,
  secrets never leaked.
- **Data integrity**: no data loss, soft delete and retention, DB constraints that stop bad data,
  ordering and races, idempotency, migrations that transform data.
- **A contract others depend on**: REST status and body shape, MCP tool inputs and outputs, the
  runner protocol (messages, close codes), the live-sync wire format, webhooks.
- **One happy path and the main error paths of a feature.**

Everything else gets no test:

- **No regression tests.** A bug fix gets a test only when the bug was in one of the areas above
  and no existing test covers it.
- No test of framework behavior, wiring, forwarding, defaults, config loading or wording outside a
  contract.
- No second test of the same branch with other values or fields: keep the clearest one, or one
  `#[test_case]` table.
- No second test of the same rule in another layer. Prove it once, through the API where possible, and
  not again through MCP, an action call or the schema. Access checks are the exception: each way in
  (session, key, MCP) needs its own. A schema test stays only if no API path reaches the constraint.
- Before you write a test, search `tests/it/` for one that already proves the rule.
- No test for a rare edge case users never see, and no test that cannot fail.
- When you touch a file with tests outside these areas, delete them in the same change.

**The UI has no automated tests.** Storybook stories are visual only: one story per state, with
sample data. No `play` functions, story tests, Perf stories, Vitest unit tests or Playwright e2e
tests. Check a UI change by looking at it: Storybook, screenshots at 375 and 1280 px in light and
dark, and a live run on dev (skill `live-testing`).

## Where a test lives

| The code touches | Test |
|---|---|
| Pure logic with real branching: parsing, status transitions, permission rules | plain `#[test]` in `tests/it/` |
| An endpoint, a policy, a job, a workflow | `#[laravel::test]` in `tests/it/<area>.rs`: real HTTP through the app, fresh Postgres per test (`refresh_database`), fakes for mail, queue and time |
| The live-sync wire (`/api/ws`: resume, ordering, reconnect) | `#[laravel::test]` with a real socket client against the running app |
| The runner or the client crate | `crates/runner/tests/it/*.rs`, `crates/client/tests/it/*.rs` against a fake host or fake docker |
| Any UI: a component, a page, a flow | no test: a visual story and a live run |

**Rust tests live in `tests/it/*.rs` and go through the public surface** (routes, console commands,
jobs, the crate's public API). No `tests.rs` and no `#[cfg(test)]` module in `src/`: private code
is tested through the public behavior that uses it.

Each crate has one test program, `tests/it/`. A new file is a module listed in `tests/it/main.rs`,
not a new file directly in `tests/`; shared helpers go in `tests/it/common/`. Filter by module or
test name: `just test issues::`.

The Specs pages of the Denrei project DEN are the spec: every status and behavior a test asserts is written there. Fix the spec
when a test shows it is wrong.

If a property needs a socket or a running server to assert, move the bookkeeping (ordering, dedupe,
cursor math, sort keys) into a free function and test that. The rest is wiring: a live run covers
it.

## Every test states its acceptance criterion

Each test is preceded by a comment block that states the criterion it proves, one clause per line:
a one-line description, then `GIVEN`, `WHEN`, `THEN`, and `AND` for each further condition or
outcome, in the test's literal values. Write it for a newcomer: short lines, plain words, the
caller's point of view. Never edit an existing block except to match an approved spec change.

```rust
// tests/it/issues.rs
// A member cannot read another workspace's issue.
// GIVEN an issue in workspace "acme"
// WHEN a member of workspace "globex" asks for it by id
// THEN the reply is 404, not 403
// AND the reply says nothing about the issue
#[laravel::test]
async fn an_issue_is_invisible_outside_its_workspace() {
```

- snake_case test names that read as the criterion.
- Assert what a caller sees: status, body, the rows that changed, the event that went out. Never
  private fields, call counts or internal order. A refactor that keeps the behavior keeps every
  test green.

## Never touch real data

Tests use the test database and scratch directories, never the dev database, a real `.env`, real
Clerk users or real API tokens. Never mutate the process environment in a test (tests run
threaded): pass values in, or use the framework's config fakes.

## Races, deterministically

Test an ordering race by holding one step back, never by sleeping or looping until it flakes:

1. Drive to the state just before the window (a socket is connected at event N).
2. Hold back the step that closes the window: keep a transaction open, or stop a fake before it
   delivers.
3. Run the racing action, then release the held step.
4. Assert what the client saw: each event exactly once, in order.

Drive time with the test clock. No `sleep`.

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

## What only a human can check

A change that only a person can confirm (every UI change, the feel of an animation, drag and drop,
focus flow, the speed budgets in AGENTS.md) ends with a numbered manual list in the reply: what to
do, what to expect, what counts as failure.

```
1. Drag an issue from Todo to Done on the board.
   Expect: the card lands under Done, and a second tab moves it within a second.
   Fails if: the card snaps back, or the second tab needs a reload.
```

## Done

- `just verify` clean with zero warnings.
- Every new test guards security, data, a contract, or a feature's happy or main error path; no
  regression test, no UI test.
- Every critical decision survived the mutation check.
- Anything no test reaches is in a manual list, never implied to be covered.
