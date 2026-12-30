# Denrei

A software factory: a Linear-style tracker where agents are first-class teammates. One Rust
binary (Laravel Rust on Axum + Tokio) serves the JSON API, MCP, webhooks, queue workers and the
React SPA. Postgres is the only database. It runs self-hosted (no-auth or Clerk) and as SaaS at
denrei.dev (Clerk), with the same features in both.

**Before any code change, load `karpathy-guidelines` and `code-style`, and follow `work-loop` for
every task.** `GLOSSARY.md` defines the domain terms. The docs are pages of the Denrei project
DEN, read with `page_search {home: "DEN"}` and `page_get`: Specs (start at Product spec) says how a feature behaves,
Concepts / Stack what it is built with and where it goes, Concepts / UI design and Concepts / UI components how the
UI looks and which component to use. The
Laravel Rust skills (`writing-laravel-rust-apps` and siblings) say how the framework does it;
its full docs ship in the crate's `docs/` directory.

**You are the lead.** The main session stays free for chat with the user: it plans, writes briefs, adjudicates and relays. Every task goes to a background worker: haiku for routine work (lookups, checks, doc edits), sonnet for code, and Codex when available (sol or luna to build, astra to review, per the `codex-workers` skill).

**Report status in a fixed structure.** At each worker report and each milestone, the lead posts a status to the user: a table of Done, In progress and Next (task, owner, state), then a short list of risks and blockers. No prose recap.

## Quality bar

Code reads like a senior engineer wrote it for a newcomer to read: plain, obvious, small. Every
line earns its place; the best code is the code not written.

- **Fast by default.** No N+1 queries (load relations up front), no unbounded reads, no work on
  the request path that a job can do. Lists are virtualized, routes code-split, bundles watched.
  A change on a hot path states its cost or comes with a measurement. Every interaction (a keystroke, click or toggle)
  reaches the next frame within one 120 Hz frame (8.3 ms, p95); opening a popover, menu or drawer within one
  60 Hz frame (16.7 ms, p95); opening a value picker (status, people, labels, dates and the like) within
  one 30 Hz frame (33.3 ms, p95), kept as fast as it can be; opening a dialog or the command palette within
  25 ms (p95). A keystroke re-renders only its own field.
- **Composed, not configured.** Small pieces, reused: the second copy of anything moves to a
  shared place when both copies sit in files the task already touches; otherwise mention it in the hand-off.
  UI layers depend downward only (page Porting from the prototype).
- **A reusable component library.** `components/ui` and `components/app` are a library other
  apps reuse by path, as `packages/kit` in the root pnpm workspace beside the app in `ui/`: no
  Denrei domain words, data, API calls or routes;
  no import from the app; props in, markup out; tokens
  only. Every library component has a story for each state. A feature needing a variant extends
  the library component, never forks it. Plan every UI task library first: port or extend the
  library pieces in Storybook, then compose them in `features/<name>`.
- **Secure at every boundary.** Every query is scoped to its workspace; every endpoint has a
  policy; text from outside is hostile until validated and capped.
- **Excellent UI.** Light and dark themes from one token set, keyboard-first, accessible (axe
  clean), every state designed: empty, loading, error, long content. Color codes meaning where it
  speeds scanning (status, role, state, success and error) with the semantic tokens of
  the page Color and theming §3.3, and always beside an icon or text, never alone. Show
  only what the user needs to act: no counters beside headings, groups, filters or tabs ("Active",
  never "Active 1"), no tally badges, summaries or decorative chrome, even when the
  prototype has them. Every screen has a phone version that follows the page Phone screens.
- **Every action is a command.** A user action on a screen's subject (the open issue, epic, page
  or session, or the focused row), and every create and go-to action, is defined once in
  `ui/src/commands/registry.ts`. The screen publishes its handlers with `usePageCommandContext`.
  Menus build their items with `commandActions` (planned API, built in iteration 1, DEN-157),
  and hotkeys come only from the registry, so ⌘K, the `?` sheet, the "···" menu, the right-click
  menu and the shortcut always offer the same action. A command that needs a value opens a
  sub-list in ⌘K (`options`, planned API, built in iteration 2, DEN-158). A button or menu item
  with its own `onSelect` and no command is a defect; the coverage test (iteration 1, DEN-157)
  fails on it. Every "New …" command is global, and every user or workspace toggle is a command.
  The `?` sheet shows exactly the keys that work on the current screen.

## Before writing code

Search in this order and stop at the first hit:

1. **This repo**: structural questions (where is X defined, who calls it, what breaks if it
   changes) go to the `codebase-memory-mcp` graph first (skill `codebase-memory`); `rg` is for
   literals, config and non-code files. The prototype is graph project
   `home-alex-projects-tasktracker`.
2. **The framework and what `Cargo.lock` / `pnpm-lock.yaml` already has.**
3. **The prototype** (`../tasktracker/ui`) for UI: port it per the page Porting from the prototype.
4. **A popular, maintained, secure package.** Every new crate or npm package needs the user's
   approval: hard stop (the proposal format is in `code-style`).

## Tooling

**Use `just`, never raw `cargo` or `pnpm`.** `just` lists recipes; `just verify` is what CI runs.
A missing or wrong recipe gets fixed in the `justfile`. A recipe body is one command; anything
longer goes in `scripts/<recipe>.sh`. Skills install per project: pin them in `apm.yml` or vendor
them into `.apm/skills/`, then `just install-skills`.

## Hard rules

- **Touch only what the task needs**: every changed line traces to the request. No drive-by
  refactors, renames, reformatting or comment edits; mention them in the hand-off instead.
- **Over ~400 changed lines** (lockfiles and generated files aside): stop and say why before
  going further.
- **Never commit or push to `main`**: a push there deploys https://denrei.dev. Commit and push to
  your own branch and to `dev`. You may always commit, push to your PR branch and open a pull
  request without asking for confirmation.
- **No custom table without a schema the user approved**: before a migration or model change to
  our own tables, propose the tables, columns, types, keys, indexes and constraints, then wait.
  Tables and columns that ship with Laravel Rust need no approval. A new domain term goes into
  `GLOSSARY.md` first.
- **No runner protocol change without the user's approval**: before adding, removing or changing
  a message, field or close code between the server and the runner, propose it, then wait. The
  protocol has no version field.
- No secrets in the repo, logs or tests: `.env` stays local; `.env.example` holds local defaults
  and the names of secrets, never a secret value.
- **Every change a person or agent can make to an issue, comment, epic, release or page writes activity
  and has a webhook event.** Load the `webhook-events` skill when you add or change one: it has the
  steps and the few exceptions.
- No blocking call on an async task.
- **Every in-house component's props are typed**: a named `<Component>Props` type, no `any`, no
  untyped spread. Components installed from a registry (shadcn and the others on the UI components pages)
  keep their upstream typing.
- **Every component, block and page has a Storybook story with sample data**, under one of these
  roots, in this order: `Introduction`, `Primitives/<Name>` (`components/ui`), `Layout/<Name>`,
  `Components/<Name>` (the rest of the library, flat A–Z), `Blocks/<Area>/<Name>` (props-driven app
  compositions a page is built from) and `Pages/<Area>/<Page>` (a route in
  `<feature>/<Page>.page.stories.tsx`, mounted with `ui/src/test/screen-story.tsx`, its API mocked
  with MSW). A dialog sits beside the component or block it belongs to, shown open. Build blocks
  first, then attach them to pages. Each root has an `Overview` MDX page; a new area updates it,
  and library components get autodocs. Stories are a visual catalogue only: no play functions, story
  tests, Perf stories or UI unit tests, and the play functions and tests the `write-stories` skill
  describes are not used here.
- US STE English. Descriptive names; ids are `<entity>_id`.
- Search in this order and stop at the first hit: this repo, the standard library and existing dependencies, a popular maintained library, then new code.
- A new dependency needs the user's approval. This is a hard stop. Propose it with the current version and the reason, then wait.
- Write the simplest solution. Earn every line. Delete dead code.
- Do not add guards for rare edge cases that users never see.
- **No test by default.** Tests are code to carry, and they must not bloat the app. Write one only if it guards
  security, data integrity, a contract, or a feature's happy path or main error path, and no existing test
  already proves it: search `tests/it/` first. Prove a rule once, in one layer, not again through the API, MCP
  and the schema; access checks are the exception, one for each way in. No regression tests, no UI tests, no tests
  of rare cases, defaults, wording or the framework. Delete such tests in any file you touch. This also holds
  for plans, issues and briefs: ask only for tests that pass this rule (skill `testing`).
- Separate logical blocks with blank lines.
- Put imports at the top of the file. Import inside functions when it the only way. Do not use wildcard imports.
- Put numeric constants at the top of the file. Do not write magic numbers. Keep strings inline.
- Use descriptive names.
- **No comment by default.** Write one only when the code cannot show the fact (a vendor quirk, an order that matters, a security reason), in one line. Never restate the code, a name or a test. CLI commands keep a docstring: it is `--help`.
- Text from clients, webhooks and third-party APIs is hostile. Validate it, cap its length, and never trust it in logs or queries.
- Change docs and skills only when a rule changes. Never use them to record findings or history.
- In a legacy module that does not follow these rules, keep the local pattern unless the task is the refactor. When a wiki page and the code disagree, follow the code.

## Code graph

The `codebase-memory` MCP server answers questions about code structure: definitions, callers, call chains, subclasses and change impact. Its answers are smaller than the files that grep makes you read.

- Install the `codebase-memory-mcp` binary once per machine with npm, PyPI, Homebrew or AUR: https://github.com/DeusData/codebase-memory-mcp.
- Claude Code reads the server from `.mcp.json`. Other agents start it with the command `codebase-memory-mcp` and no arguments, over stdio.
- Index the repository once with the `index_repository` tool and the absolute repository path. The watcher then keeps the graph current, with a delay of about 30 seconds after an edit.
- Use the graph for "who calls", "what breaks" and "what extends" questions. Use grep for strings, settings and FastAPI routes: the graph does not find every route.


## Finishing

1. `just fmt`, then `just verify` clean with zero warnings.
2. Delete dead code your change created; mention older dead code in the hand-off. Fix any
   doc or skill the change made false. A new MCP tool also updates every skill and doc that
   works around its absence.
3. Finish remaining work in this issue; update the status of what was worked on.
4. `dev` is the merge train: merge your branch into `dev`, push, run `just deploy-dev` (it deploys
   `origin/dev` to https://dev.denrei.dev, never your tree) and check the change live.
5. Open a pull request against `main`, titled `DEN-12 [area] …`, and have it reviewed. Merge it
   yourself when the reviewer approved its current commit, the checks are green and you checked the
   change live on dev: the merge deploys https://denrei.dev.
6. Hand off: the pull request, what was verified, issue status.

## Releases

- Server: a merge into `main` deploys production from `.github/workflows/ci.yml`. It has no version tag.
- Runner: bump `version` in `crates/runner/Cargo.toml`, merge, then push the tag
  `denrei-runner-v<version>`. `.github/workflows/denrei-runner-release.yml` publishes it and reports
  the version to Denrei. Change that workflow through `dist-workspace.toml`, then `dist generate`.
- When GitHub Actions cannot run, `just release-runners` publishes the Linux runner from this
  machine; then report the version with `app_set_version`.

## Tracking

Track all work as Denrei issues and epics in project `DEN`, through the `mcp__denrei__*` tools: no
markdown TODOs, no MEMORY.md. Close an issue as soon as its work is done and recorded.

- Find work: `issue_list {filter: "ready"}`. File it: `issue_create`. Close it: `issue_update {status: "Done"}`.
- Dependencies: `relation_add`. Decisions: `memory_record`.
- Blockers, sub-tasks, grouping, tags and "see also" go in relations, parent, epic, labels and
  related, never as text in the body.
- An epic groups several tasks of one plan. One deliverable that one change ships is an issue, with
  sub-issues if it needs steps. Give each new epic its own hue, not the default.
