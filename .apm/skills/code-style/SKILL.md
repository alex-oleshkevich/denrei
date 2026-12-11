---
name: code-style
description: How Denrei code reads, in Rust and TypeScript. Short obvious code a newcomer follows on first read, realistic cases only, why-comments, naming, errors, money and ids, where files go. Use whenever writing or reviewing any code here, adding a module, file, dependency, config value or component, and when tempted to add a check, branch, helper or comment "just in case".
---

# Code style

Denrei is read by newcomers. A function is right when someone new to Rust or React reads it once
and can say what it does and why it is there. Senior-grade means *plain*, never clever.

## Short and obvious

- **Prefer the plain version.** A `match` or an `if` beats a clever chain; two clear lines beat
  one dense line.
- **Name things so they need no comment.** A well-named local beats a comment on an expression.
- **No ceremony.** No helper called once, no trait with one impl, no wrapper that only forwards,
  no builder for two fields, no conversion the caller did not need.
- **Search before writing.** Before a new function, hook or component, `rg` the codebase (or ask
  the codebase-memory MCP) for one that already does it. The second copy of anything moves to the
  shared parent and both copies are deleted.
- **Separate logical blocks with empty lines**: parse, validate, act, return.
- **Constants are for numbers only.** Limits, sizes and durations get a named `const` at the top
  of the file; text stays inline where it is used.

## Realistic cases only

- Handle what real input and real use produce. Skip branches nobody will hit; let them fail with
  a clear error.
- **Never cut a check that guards security or data**: authorization, tenant scoping, input from
  the network, anything that runs a process or a shell, anything that can destroy or leak data.
  Those stay however unlikely.

## Comments

- **The default is no comment.** The reader is smart and reads the code. A comment earns its place
  only when the code cannot show the fact: a vendor quirk, an order that matters, a deliberate
  omission, a security reason. One line, the concrete fact.
- No module headers, no doc comments that restate a name or signature, no narration of a block, no
  comment in a test that repeats the test's name. CLI commands keep a docstring: it is `--help`.
- A shortcut with a known ceiling says so: `// shortcut: <limit>, <when to upgrade>`.
- No commented-out code, no TODOs (file a Denrei issue).

## Names

- **An id says it is an id**: `issue_id`, `workspace_id`, `run_id`. Never a bare `id` field
  outside the database column itself; `issue` names an issue, never its id.
- Domain words come from the product, the same in the database, Rust, the API and the UI. One
  word per concept: never `Task` in Rust and `Issue` in the UI for the same thing.
- Booleans read as questions: `is_archived`, `has_children`, `can_edit`.

## Rust

- Types imported at the top and used by short name; no wildcard imports except the framework
  prelude (`use laravel::prelude::*`).
- **Closed sets are enums** dispatched with `match`; a trait is for an open set.
- **State is a variant, not a flag**: `RunStatus::Waiting { approval_id }`, never `is_waiting`
  beside an `Option`.
- **Structured values stay structured**: parsed once at the edge into a type, never passed as a
  magic string and re-split later.
- **Money and counts are integers**: costs in integer micro-units, never `f64` arithmetic.
- **Errors by handling**: a `thiserror` variant only when a caller branches on it; otherwise the
  framework's `Result` with context. No `unwrap`/`expect` outside tests and startup.
- **Share, don't copy**: large read-only data passed to many tasks is `Arc`.
- **Hot paths allocate on purpose**: borrow over clone, stream over buffer, `with_capacity` when
  the size is known. Queries select the columns they use and load relations up front.
- **Network bodies are capped** and every outbound call has a timeout.
- `#[derive(Copy)]` only on small plain values.

## TypeScript and React

- **Composition over configuration.** A component takes `children` and slots before it takes a
  tenth boolean prop. Variants go through `cva`, never ad-hoc class concatenation.
- **Components are pure**: props in, markup out. Data fetching lives in containers and route
  loaders, never in primitives.
- **Derive, don't store.** State that can be computed from props or query data is computed.
  Effects are an escape hatch for syncing with the outside world, not for data flow.
- **Styling uses design tokens** (`bg-surface`, `text-muted`), never raw palette colors or hex,
  so light and dark themes stay correct.
- **Accessible by default**: real `<button>`/`<a>`, labels on inputs, visible focus, every
  action reachable by keyboard.
- Type everything at the boundary (API types are generated, never hand-copied); no `any`, no
  non-null `!` on data from the network.
- **Actions are commands.** Add the command to `ui/src/commands/registry.ts` first, then render
  it in menus with `commandActions` (planned API, built in iteration 1, DEN-157). Never call
  `useHotkeys` or write a menu `onSelect` in a feature.

## Dependencies

Before a new crate or npm package: this codebase, then std and what `Cargo.lock` /
`pnpm-lock.yaml` already has, then a popular, maintained, small, secure package. **Every new
dependency needs the user's approval: hard stop.** Propose it with its current version, why
existing code does not cover it, and the alternative considered; then wait.

## Review question

Read the change as a newcomer: is there a line you would have to decode, a branch you cannot
imagine running, or an item you would ask "what is this for?" about? Simplify or delete it.
