# Denrei

A software factory: a Linear-style tracker where agents are first-class teammates. One Rust
binary (Laravel Rust on Axum + Tokio) serves the JSON API, MCP, webhooks, queue workers and the
React SPA. Postgres is the only database. It runs self-hosted (no-auth or Clerk) and as SaaS at
denrei.dev (Clerk), with the same features in both.

**Before any code change, load `karpathy-guidelines` and `code-style`, and follow `work-loop` for
every task.** `product-spec` says how a feature behaves, `tech-stack` what it is built with and
where it goes, `ui-design` and `ui-components` how the UI looks and which component to use. The
Laravel Rust skills (`writing-laravel-rust-apps` and siblings) say how the framework does it;
its full docs ship in the crate's `docs/` directory.

## Quality bar

Code reads like a senior engineer wrote it for a newcomer to read: plain, obvious, small. Every
line earns its place; the best code is the code not written.

- **Fast by default.** No N+1 queries (load relations up front), no unbounded reads, no work on
  the request path that a job can do. Lists are virtualized, routes code-split, bundles watched.
  A change on a hot path states its cost or comes with a measurement.
- **Composed, not configured.** Small pieces, reused: the second copy of anything moves to a
  shared place when both copies sit in files the task already touches; otherwise file a bead.
  UI layers depend downward only (`ui-components`, porting.md).
- **Secure at every boundary.** Every query is scoped to its workspace; every endpoint has a
  policy; text from outside is hostile until validated and capped.
- **Excellent UI.** Light and dark themes from one token set, keyboard-first, accessible (axe
  clean), every state designed: empty, loading, error, long content.

## Before writing code

Search in this order and stop at the first hit:

1. **This repo**: structural questions (where is X defined, who calls it, what breaks if it
   changes) go to the `codebase-memory-mcp` graph first (skill `codebase-memory`); `rg` is for
   literals, config and non-code files. The prototype is graph project
   `home-alex-projects-tasktracker`.
2. **The framework and what `Cargo.lock` / `ui/pnpm-lock.yaml` already has.**
3. **The prototype** (`../tasktracker/ui`) for UI: port it per `ui-components`, porting.md.
4. **A popular, maintained, secure package.** Every new crate or npm package needs the user's
   approval: hard stop (the proposal format is in `code-style`).

## Tooling

**Use `just`, never raw `cargo` or `pnpm`.** `just` lists recipes; `just verify` is what CI runs.
A missing or wrong recipe gets fixed in the `justfile`. A recipe body is one command; anything
longer goes in `scripts/<recipe>.sh`. Skills install per project: pin them in `apm.yml` or vendor
them into `.apm/skills/`, then `just install-skills`.

## Hard rules

- **Touch only what the task needs**: every changed line traces to the request. No drive-by
  refactors, renames, reformatting or comment edits; mention them or file a bead instead.
- **Over ~400 changed lines** (lockfiles and generated files aside): stop and say why before
  going further.
- **Do not commit, push or `bd dolt push` unless asked.**
- No secrets in the repo, logs or tests: `.env` stays local; `.env.example` lists names only.
- No `unwrap`/`expect` outside tests and startup; no blocking call on an async task.
- US English. Descriptive names; ids are `<entity>_id`.

## Finishing

1. `just fmt`, then `just verify` clean with zero warnings.
2. Delete dead code your change created; file a bead for older dead code you noticed. Fix any
   doc or skill the change made false.
3. File beads for remaining work; update the status of what was worked on.
4. Hand off: changed files, what was verified, bead status, git commands left for the user.

<!-- BEGIN BEADS INTEGRATION v:1 profile:minimal hash:1105d646 -->
## Beads Issue Tracker

This project uses **bd (beads)** for issue tracking. Run `bd prime` to see full workflow context and commands.

### Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work
bd close <id>         # Complete work
```

### Rules

- Use `bd` for ALL task tracking — do NOT use TodoWrite, TaskCreate, or markdown TODO lists
- Run `bd prime` for detailed command reference and session close protocol
- Use `bd remember` for persistent knowledge — do NOT use MEMORY.md files

**Architecture in one line:** issues live in a local Dolt DB; sync uses `refs/dolt/data` on your git remote; `.beads/issues.jsonl` is a passive export. See https://github.com/gastownhall/beads/blob/main/docs/core-concepts/sync-concepts.md for details and anti-patterns.

## Agent Context Profiles

The managed Beads block is task-tracking guidance, not permission to override repository, user, or orchestrator instructions.

- **Conservative (default)**: Use `bd` for task tracking. Do not run git commits, git pushes, or Dolt remote sync unless explicitly asked. At handoff, report changed files, validation, and suggested next commands.
- **Minimal**: Keep tool instruction files as pointers to `bd prime`; use the same conservative git policy unless active instructions say otherwise.
- **Team-maintainer**: Only when the repository explicitly opts in, agents may close beads, run quality gates, commit, and push as part of session close. A current "do not commit" or "do not push" instruction still wins.

## Session Completion

This protocol applies when ending a Beads implementation workflow. It is subordinate to explicit user, repository, and orchestrator instructions.

1. **File issues for remaining work** - Create beads for anything that needs follow-up
2. **Run quality gates** (if code changed) - Tests, linters, builds
3. **Update issue status** - Close finished work, update in-progress items
4. **Handle git/sync by active profile**:
   ```bash
   # Conservative/minimal/default: report status and proposed commands; wait for approval.
   git status

   # Team-maintainer opt-in only, unless current instructions forbid it:
   git pull --rebase
   git push
   git status
   ```
5. **Hand off** - Summarize changes, validation, issue status, and any blocked sync/commit/push step

**Critical rules:**
- Explicit user or orchestrator instructions override this Beads block.
- Do not commit or push without clear authority from the active profile or the current user request.
- If a required sync or push is blocked, stop and report the exact command and error.
<!-- END BEADS INTEGRATION -->

<!-- BEGIN BEADS CODEX SETUP: generated by bd setup codex -->
## Beads Issue Tracker

Use Beads (`bd`) for durable task tracking in repositories that include it. Use the `beads` skill at `.agents/skills/beads/SKILL.md` (project install) or `~/.agents/skills/beads/SKILL.md` (global install) for Beads workflow guidance, then use the `bd` CLI for issue operations.

### Quick Reference

```bash
bd ready                # Find available work
bd show <id>            # View issue details
bd update <id> --claim  # Claim work
bd close <id>           # Complete work
bd prime                # Refresh Beads context
```

### Rules

- Use `bd` for all task tracking; do not create markdown TODO lists.
- Run `bd prime` when Beads context is missing or stale. Codex 0.129.0+ can load Beads context automatically through native hooks; use `/hooks` to inspect or toggle them.
- Keep persistent project memory in Beads via `bd remember`; do not create ad hoc memory files.

**Architecture in one line:** issues live in a local Dolt DB; sync uses `refs/dolt/data` on your git remote; `.beads/issues.jsonl` is a passive export. See https://github.com/gastownhall/beads/blob/main/docs/core-concepts/sync-concepts.md for details and anti-patterns.
<!-- END BEADS CODEX SETUP -->
