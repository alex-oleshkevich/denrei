# Agent rules for Denrei: what goes in AGENTS.md, a skill, a hook, a permission or a lint

Researched 2026-12-04 against vendor docs and arXiv. Scope: rules that (1) shrink the blast radius
of agent changes, (2) keep diffs minimal, (3) cut bloat and overengineering, (4) raise code quality.
Denrei state at the time: `AGENTS.md` 142 lines (about 70 of them Beads blocks), `CLAUDE.md` is
`@AGENTS.md`, `.claude/settings.json` holds only the `bd prime` SessionStart hook, and there is no
`Cargo.toml`, `ui/`, CI or first commit yet. Text marked **Opinion** is a judgment, not a sourced fact.

## 1. TL;DR

The rule of thumb from Anthropic's own docs: if something has to happen every time, use a hook, a
deny rule or a managed setting, because `CLAUDE.md` is guidance and Claude may decide a guideline
does not apply ([best practices](https://code.claude.com/docs/en/best-practices#enforce-the-rules-that-cant-have-exceptions)).

| # | Rule (one line) | Where | Denrei has it |
|---|---|---|---|
| 1 | `unwrap_used`, `expect_used`, `dbg_macro`, `todo`, `print_stdout`, `allow_attributes_without_reason` set to deny in Cargo `[lints]`; delete the prose copy | lint/CI | partial (prose only; clippy runs `-D warnings`) |
| 2 | Unused crates fail the build (`[lints.cargo] unused_dependencies = "deny"`); unused TS files, exports and deps caught by Biome + knip | lint/CI | no |
| 3 | Every changed line traces to the request: no drive-by refactors, renames, reformatting or comment edits | AGENTS.md | partial (`karpathy-guidelines` skill; `work-loop` says "surgical edits") |
| 4 | Delete dead code *your change* created; report older dead code as a bead, don't delete it | AGENTS.md | partial, and it contradicts the karpathy skill today |
| 5 | The "second copy moves to a shared place" rule applies inside the files the task touches; anything wider is a bead | AGENTS.md | no (stated without a scope limit) |
| 6 | Turn can't end until `just fmt` + `just lint` pass | hook (Stop) | partial (prose in Finishing) |
| 7 | Diff over ~400 changed lines (lockfiles excluded) gets one push-back: trim it or justify it | hook (Stop) + CI | no |
| 8 | New crate or npm package needs approval: `ask` on edits to `Cargo.toml` and `ui/package.json` | permission | partial (prose hard stop) |
| 9 | Commit, push and `bd dolt push` only when asked: `ask` rules | permission | partial (prose) |
| 10 | `just`, never raw `cargo`/`pnpm`/`npx`: deny rules | permission | partial (prose) |
| 11 | Never hand-edit lockfiles or generated skill dirs (`.claude/skills`, `.agents/skills`, `apm_modules`): deny `Edit` | permission | no |
| 12 | Never read `.env` or the Beads credential key: deny `Read` | permission | partial (prose "no secrets") |
| 13 | Optional per-task scope: edits outside the globs in `.claude/scope` are blocked | hook (PreToolUse) | no |
| 14 | Reviewers report correctness and spec gaps and skip style; don't "fix" every finding | skill:work-loop | no |
| 15 | AGENTS.md holds only what the code can't tell the agent; one Beads pointer, no rule duplicated in a skill | AGENTS.md | no (three Beads sections, several rules duplicated in `code-style`) |

## 2. Evidence

### What the empirical studies found (including where context files hurt)

- **Context files can hurt.** Gloaguen et al. (ETH Zurich / LogicStar, ICLR 2026) ran several agents
  and models on SWE-bench tasks with LLM-generated context files and on a new benchmark of repos
  that ship developer-written ones. Finding: context files "generally do not improve task success"
  while raising inference cost by over 20% ([arXiv:2602.11988](https://arxiv.org/abs/2602.11988)).
  Details from the paper ([HTML v3](https://arxiv.org/html/2602.11988v3), §4.2-4.3, App. B):
  - LLM-generated files: about -0.5 pp (SWE-bench) and -2 pp (their benchmark); cost +20% / +23%.
  - Developer-written files: about +2.4 pp on average, not statistically significant; up to +19%
    cost and about 3.3 extra steps. They beat LLM-generated files by about 7 pp.
  - Agents *do* follow instructions: a tool named in the file (`uv`) was used about 1.6 times per
    task versus under 0.01 when not named. So every requirement you write gets acted on, and
    unnecessary ones make the task harder.
  - Repository overviews did not help agents find the relevant files faster.
  - With all other docs removed, LLM-generated files helped (about +2.7 pp): they mostly duplicate
    existing docs.
  - Authors' advice: skip generated files; human-written files should hold only what is missing,
    such as non-standard conventions and non-functional requirements.
- **Efficiency can improve.** Lulla et al. ran agents on 124 real PRs across 10 repos with and
  without AGENTS.md: median runtime -28.6%, output tokens -16.6%, completion comparable
  ([arXiv:2601.20404](https://arxiv.org/abs/2601.20404)). The two studies differ in setup (benchmark
  issues versus real PRs); both are preprints. Honest summary: a context file is not a reliable
  success-rate lever; it pays off when it saves the agent rediscovery work and costs when it adds
  requirements.
- **Structure barely matters; session length does.** McMillan ran 1,650 Claude Code sessions varying
  file size, instruction position, file architecture and conflicts between files: no detectable
  effect on adherence after correction, with Bayes factors supporting the null for size and
  conflicts. The largest effect: each extra generated function lowered the odds of compliance by
  about 5.6% (OR 0.944) ([arXiv:2605.10039](https://arxiv.org/abs/2605.10039)). This conflicts with
  Anthropic's "longer files reduce adherence" claim (below); it supports enforcing the important
  rules mechanically, because prose compliance decays as a session goes on.
- **What people actually write.** 2,303 context files from 1,925 repos: test procedures (75.9%),
  implementation details (70.8%) and architecture (68.1%) dominate; security (14.8%) and
  performance (14.5%) are rare. The files grow by small additions, like config code
  ([arXiv:2511.12884](https://arxiv.org/abs/2511.12884)). Denrei's "Secure at every boundary" and
  "Fast by default" bullets cover exactly the rare, valuable categories.

### What the vendor docs say

- **Context, not configuration.** "Claude treats CLAUDE.md files and auto memory as context. They
  aren't enforced configuration. To block an action regardless of what Claude decides, use a
  PreToolUse hook" ([memory](https://code.claude.com/docs/en/memory)). Instructions, `CLAUDE.md` and
  skills are non-deterministic; hooks, deny rules, managed settings, tests and CI are deterministic
  ([best practices](https://code.claude.com/docs/en/best-practices#deterministic-and-non-deterministic-instructions)).
- **Size.** Target under 200 lines per CLAUDE.md; "Longer files consume more context and reduce
  adherence"; `@` imports don't reduce context cost because imported files load with the importer
  ([memory](https://code.claude.com/docs/en/memory#write-effective-instructions)).
- **Content test.** Keep only what Claude couldn't work out from the code: the exact verify commands,
  misleading code, decisions not in the repo, anything corrected twice. "Describe your architecture
  and file layout in CLAUDE.md" is listed as advice you can stop following
  ([best practices](https://code.claude.com/docs/en/best-practices#keep-claudemd-short)).
- **Specific and verifiable.** "Use 2-space indentation" beats "Format code properly";
  contradictory instructions make Claude "pick one arbitrarily"; `/doctor prompt-audit` finds
  conflicts and stale references ([memory](https://code.claude.com/docs/en/memory#write-effective-instructions)).
- **Routing.** Multi-step procedures or rules for one part of the codebase go to a skill or a
  path-scoped `.claude/rules/*.md` with `paths:` frontmatter
  ([memory](https://code.claude.com/docs/en/memory#path-specific-rules)). Skills load only their name and
  description until used ([best practices](https://code.claude.com/docs/en/best-practices#put-team-procedures-in-skills)).
- **Emphasis.** Adding IMPORTANT/ALL CAPS "mostly makes Claude over-apply the rule"; a missed line
  means either the file is too long or the rule belongs in a hook
  ([best practices](https://code.claude.com/docs/en/best-practices#what-you-can-stop-doing)). "Keep going,
  don't be lazy" lines "are more likely to cause over-work than fix a stall" (same table).
- **Bloat from review.** A reviewer asked to find problems "will always find something. If you fix
  every finding, you end up with extra abstraction layers and tests for cases that can't happen";
  tell it to skip style ([best practices](https://code.claude.com/docs/en/best-practices#review-against-your-spec)).
- **Keep enforcement small too.** "Every hook and deny rule will occasionally fire when it shouldn't
  ... If you ever find yourself at forty of them, most are probably preferences"
  ([best practices](https://code.claude.com/docs/en/best-practices#choose-who-a-rule-applies-to)).
- **Context engineering.** Find "the smallest set of high-signal tokens"; aim for the "right
  altitude" between brittle hardcoded logic and vague guidance; avoid a "laundry list of edge
  cases", prefer canonical examples
  ([Anthropic engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)).
- **AGENTS.md spec.** Plain Markdown, no required fields; nested files per package, "the closest
  AGENTS.md to the edited file wins"; user prompts override it; agents run the checks it lists
  ([agents.md](https://agents.md/)).
- **Codex.** Reads `AGENTS.override.md` then `AGENTS.md` per directory from repo root to cwd, at most
  one file per directory, stops at `project_doc_max_bytes` (default 32 KiB); keep rules concise and
  "reserve formatting and lint checks for CI"
  ([Codex AGENTS.md](https://learn.chatgpt.com/docs/agent-configuration/agents-md), redirected from
  developers.openai.com/codex/guides/agents-md). Codex hooks support PreToolUse/PostToolUse/Stop,
  but file edits arrive as `apply_patch` with the patch text, not a `file_path`, and the docs say
  "Treat tool hooks as a useful guardrail, not a complete enforcement boundary"
  ([Codex hooks](https://learn.chatgpt.com/docs/hooks.md)).
- Denrei's `CLAUDE.md` = `@AGENTS.md` is the documented way to share one file across tools
  ([memory](https://code.claude.com/docs/en/memory#agents-md)).
- **Karpathy guidelines** (Denrei pins the `multica-ai` copy; canonical
  [forrestchang/andrej-karpathy-skills](https://github.com/forrestchang/andrej-karpathy-skills)):
  Think before coding, Simplicity first ("If you write 200 lines and it could be 50, rewrite it"),
  Surgical changes ("Every changed line should trace directly to the user's request"; "If you
  notice unrelated dead code, mention it - don't delete it"), Goal-driven execution. It states a
  bias "toward caution over speed".
- **Diff size.** Google's review guide: "100 lines is usually a reasonable size for a CL, and 1000
  lines is usually too large" ([small CLs](https://google.github.io/eng-practices/review/developer/small-cls.html)).
  The 400 cap below is an **Opinion** inside that range.

## 3. Blast-radius mechanisms (paste-ready)

Schema checked against [hooks reference](https://code.claude.com/docs/en/hooks) and
[hooks guide](https://code.claude.com/docs/en/hooks-guide) on 2026-12-04: three levels (event, matcher
group, handler); command hooks read JSON on stdin; exit 2 blocks on PreToolUse and keeps Claude
working on Stop, with stderr as the reason; Stop input has `stop_hook_active`; a Stop hook is
overridden after 8 consecutive blocks; `onFailure: "block"` (v2.1.295+) makes a crashing hook block
instead of pass. Both scripts below were run against test input.

### 3.1 `.claude/settings.json` (merge with the existing SessionStart hook)

Deny rules hold in every mode including `bypassPermissions`; ask rules still prompt in auto mode;
order is deny, then ask, then allow ([permissions](https://code.claude.com/docs/en/permissions),
[permission modes](https://code.claude.com/docs/en/permission-modes)).

```json
{
  "permissions": {
    "deny": [
      "Read(./.env)", "Read(./.env.local)", "Read(./.beads-credential-key)",
      "Edit(/Cargo.lock)", "Edit(/ui/pnpm-lock.yaml)", "Edit(/apm.lock.yaml)",
      "Edit(/.claude/skills/**)", "Edit(/.agents/skills/**)", "Edit(/apm_modules/**)",
      "Bash(cargo *)", "Bash(pnpm *)", "Bash(npx *)"
    ],
    "ask": [
      "Bash(git commit *)", "Bash(git push *)", "Bash(bd dolt push *)",
      "Edit(/Cargo.toml)", "Edit(/ui/package.json)"
    ]
  },
  "hooks": {
    "SessionStart": [
      { "matcher": "", "hooks": [{ "type": "command", "command": "bd prime --hook-json" }] }
    ],
    "PreToolUse": [
      { "matcher": "Edit|Write|NotebookEdit",
        "hooks": [{ "type": "command", "onFailure": "block",
                    "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/scope.sh" }] }
    ],
    "Stop": [
      { "hooks": [{ "type": "command", "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/stop-gate.sh" }] }
    ]
  }
}
```

Why each line:
- `Read(.env…)`: also blocks `Edit`/`Write` there and `cat .env`, not a script that opens it
  ([best practices](https://code.claude.com/docs/en/best-practices#limit-access-with-permission-rules-and-the-sandbox));
  listed one by one so `.env.example` stays readable.
- `Edit(` lockfiles, generated skill dirs`)`: rules match tool calls, so `just`/`apm` still update them.
- `Bash(cargo|pnpm|npx *)`: turns "use `just`" into a hard rule; deny also matches inside `&&`,
  subshells and loops ([permissions](https://code.claude.com/docs/en/permissions)).
- `ask` on `Cargo.toml`/`package.json`: the dependency hard stop becomes a human prompt. Side
  effect: lint or feature edits there also prompt (**Opinion**: acceptable, they are rare).
- `ask` on commit/push: blocks the default, still allows it when you asked.
- Don't rely on auto mode's classifier for "never" rules: it is a judgment, not a rule
  ([best practices](https://code.claude.com/docs/en/best-practices#limit-access-with-permission-rules-and-the-sandbox)).

### 3.2 `.claude/hooks/stop-gate.sh` (chmod +x)

Formats, then fails the stop until clippy is clean; pushes back once per turn on a big diff.

```bash
#!/usr/bin/env bash
# Stop gate: format, then clippy must pass; a diff over the cap gets one push-back per turn.
input=$(cat)
cd "${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel)}" || exit 0
git diff --quiet HEAD -- 2>/dev/null && [ -z "$(git ls-files --others --exclude-standard)" ] && exit 0

if ! out=$(just fmt lint 2>&1); then
  printf 'just fmt lint failed:\n%s\n' "$(tail -n 40 <<<"$out")" >&2
  exit 2
fi

[ "$(jq -r '.stop_hook_active' <<<"$input")" = "true" ] && exit 0
max=${DENREI_MAX_DIFF_LINES:-400}
tracked=$(git diff --numstat HEAD -- . ':!*.lock' ':!*lock.yaml' 2>/dev/null | awk '{n += $1 + $2} END {print n + 0}')
untracked=$(git ls-files -z --others --exclude-standard | xargs -0 -r cat | wc -l)
if [ $((tracked + untracked)) -gt "$max" ]; then
  echo "The diff is $((tracked + untracked)) lines (cap $max). Drop every line the task did not ask for; if it must stay this big, say why in your final message." >&2
  exit 2
fi
```

Notes: lint failures block on every stop (the 8-block cap ends a hopeless loop); the diff check
uses `stop_hook_active` so it nudges once rather than trapping the agent. Tests stay in
`just verify` because a Stop hook runs at every turn end (**Opinion**: clippy is cheap enough
incrementally, the full suite is not). Wire it in after the Cargo/UI scaffold exists, or
`just fmt` (which calls `ui-fmt`) fails on a missing `ui/`. For Codex, the same script works as a
Stop hook in `.codex/hooks.json` (exit 2 continues the turn, stdin has `stop_hook_active`;
[Codex hooks](https://learn.chatgpt.com/docs/hooks.md)):

```json
{ "hooks": { "Stop": [{ "hooks": [{ "type": "command", "command": ".claude/hooks/stop-gate.sh" }] }] } }
```

### 3.3 `.claude/hooks/scope.sh` (optional, chmod +x)

The user or orchestrator writes the task's globs to `.claude/scope` (gitignored, one per line, e.g.
`src/issues/*`); no file means no limit. `.claude/` is a protected path, so the agent writing its own
scope prompts in default mode and goes to the classifier in auto mode
([permission modes](https://code.claude.com/docs/en/permission-modes#protected-paths)).

```bash
#!/usr/bin/env bash
# Deny edits outside the globs listed in .claude/scope (one per line). No file, no limit.
scope="$CLAUDE_PROJECT_DIR/.claude/scope"
[ -f "$scope" ] || exit 0
f=$(jq -r '.tool_input.file_path // .tool_input.notebook_path // empty')
rel=${f#"$CLAUDE_PROJECT_DIR"/}
while IFS= read -r glob; do
  [ -n "$glob" ] && [[ $rel == $glob ]] && exit 0
done < "$scope"
echo "$rel is outside this task's scope (.claude/scope). Ask the user before widening it." >&2
exit 2
```

It does not port to Codex as-is (edits arrive as `apply_patch` text). Shell commands can still
write files; for an OS-level boundary use the sandbox (`/sandbox`) and, for parallel builders,
subagents with `isolation: worktree`, which run in a temporary git worktree
([sub-agents](https://code.claude.com/docs/en/sub-agents#supported-frontmatter-fields)).

### 3.4 Cargo `[lints]` + `clippy.toml`

`[lints]` is honored since Rust 1.74 ([manifest](https://doc.rust-lang.org/cargo/reference/manifest.html#the-lints-section));
lint groups from the [clippy index](https://rust-lang.github.io/rust-clippy/master/index.html), config
keys from [lint configuration](https://doc.rust-lang.org/clippy/lint_configuration.html). Verified on
cargo/clippy 1.100.1 in a scratch crate: `unwrap()` and `dbg!` fail outside tests, pass inside;
an unused crate fails; `#[allow]` fails; `#[expect(clippy::unwrap_used, reason = "...")]` passes.

```toml
[lints.rust]
unsafe_code = "forbid"

[lints.clippy]
unwrap_used = "deny"                       # restriction; replaces the prose rule
expect_used = "deny"                       # startup sites: #[expect(clippy::expect_used, reason = "...")]
dbg_macro = "deny"                         # restriction
todo = "deny"                              # "no TODOs, file a bead"
unimplemented = "deny"
print_stdout = "deny"                      # logging goes through tracing
print_stderr = "deny"
allow_attributes = "deny"                  # #[expect] instead, so stale suppressions fail
allow_attributes_without_reason = "deny"   # every suppression says why
too_many_lines = "warn"                    # pedantic, default 100 lines; -D warnings makes it fail
cognitive_complexity = "warn"              # restriction, default 25

[lints.cargo]
unused_dependencies = "deny"               # built into cargo; skips [dev-dependencies]
```

```toml
# clippy.toml
allow-unwrap-in-tests = true
allow-expect-in-tests = true
allow-dbg-in-tests = true
allow-print-in-tests = true
```

`unused_dependencies` is a warn-by-default cargo lint
([cargo lints](https://doc.rust-lang.org/cargo/reference/lints.html#unused_dependencies)), so
cargo-machete / cargo-udeps are no longer needed for normal deps. Caveats from that page: only
selected targets' tables are checked, and a dep kept only to enable a transitive feature can be a
false positive.

### 3.5 Biome (`ui/biome.json`) and knip

Rule names and groups from the Biome docs
([noExcessiveCognitiveComplexity](https://biomejs.dev/linter/rules/no-excessive-cognitive-complexity/),
default max 15 and not in the recommended set;
[noExcessiveLinesPerFunction](https://biomejs.dev/linter/rules/no-excessive-lines-per-function/), v2+,
not recommended).

```json
{
  "linter": {
    "rules": {
      "correctness": { "noUnusedImports": "error", "noUnusedVariables": "error" },
      "suspicious": { "noExplicitAny": "error", "noConsole": "error" },
      "style": { "noNonNullAssertion": "error" },
      "complexity": {
        "noExcessiveCognitiveComplexity": "error",
        "noExcessiveLinesPerFunction": { "level": "error", "options": { "maxLines": 80 } }
      }
    }
  }
}
```

`noExplicitAny` and `noNonNullAssertion` enforce code-style's "no `any`, no `!` on network data".
knip finds unused files, exports and dependencies; `knip --production` limits it to production
entry points ([knip](https://knip.dev/features/production-mode)). knip is a new dev dependency, so it
needs your approval first; add it as a `just ui-dead` recipe and to `just verify`.

### 3.6 CI diff check

```bash
# scripts/diff-size.sh: fail a branch that changes more than $1 lines (default 400) against main.
n=$(git diff --numstat origin/main...HEAD -- . ':!*.lock' ':!*lock.yaml' | awk '{n += $1 + $2} END {print n + 0}')
[ "$n" -le "${1:-400}" ] || { echo "diff is $n lines, cap ${1:-400}: split the change" >&2; exit 1; }
```

**Opinion**: make this a warning label on the PR rather than a failure at first; a 400-line cap
fits feature work, not scaffolding or generated migrations.

## 4. Anti-patterns in AGENTS.md

| Anti-pattern | Why | Source |
|---|---|---|
| Long file | Anthropic: >200 lines reduces adherence. McMillan found no size effect; Gloaguen found more instructions mean more steps and cost. Either way, extra lines cost tokens on every task | [memory](https://code.claude.com/docs/en/memory#write-effective-instructions), [2605.10039](https://arxiv.org/abs/2605.10039), [2602.11988](https://arxiv.org/abs/2602.11988) |
| Repo overview / file layout | Did not speed up finding files; Claude reads the repo itself | [2602.11988](https://arxiv.org/html/2602.11988v3), [best practices](https://code.claude.com/docs/en/best-practices#what-you-can-stop-doing) |
| Vague rules ("write clean code") | Not verifiable; "right altitude" sits between vague guidance and brittle logic | [memory](https://code.claude.com/docs/en/memory#write-effective-instructions), [context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) |
| IMPORTANT / ALL CAPS | Makes Claude over-apply the rule; a rule that can't bend belongs in a hook | [best practices](https://code.claude.com/docs/en/best-practices#what-you-can-stop-doing) |
| "Never X" prose for zero-exception rules | Prose is advisory; use deny rules or hooks | [best practices](https://code.claude.com/docs/en/best-practices#enforce-the-rules-that-cant-have-exceptions) |
| A bare "don't" with no alternative | Codex: explain the behavior to flag along with the safe path or exception. (No primary source found that negation itself lowers adherence; treat that claim as folklore) | [Codex AGENTS.md](https://learn.chatgpt.com/docs/agent-configuration/agents-md) |
| Same rule in AGENTS.md and a skill | Pays the tokens twice; copies drift apart and then contradict, and Claude picks one arbitrarily | [memory](https://code.claude.com/docs/en/memory#write-effective-instructions) |
| Procedures and area-specific rules inline | Belong in a skill or a `paths:`-scoped rule that loads on demand | [memory](https://code.claude.com/docs/en/memory#path-specific-rules) |
| Edge-case laundry lists | Prefer canonical examples | [context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) |
| "Keep going / be thorough / don't be lazy" | Causes over-work; give a check to pass instead | [best practices](https://code.claude.com/docs/en/best-practices#what-you-can-stop-doing) |
| LLM-generated context file kept as is | Mostly duplicates docs; -0.5 to -2 pp, +20% cost | [2602.11988](https://arxiv.org/abs/2602.11988) |
| Too many hooks/deny rules | Each misfires sometimes and needs upkeep; keep the enforced set small | [best practices](https://code.claude.com/docs/en/best-practices#choose-who-a-rule-applies-to) |

## 5. Proposed edits to Denrei's AGENTS.md

Net effect: about 142 lines down to about 65, with three conflicts resolved. Lines marked `-` that
become lints or permissions should be removed only after that config lands.

```diff
 ## Quality bar
 - **Composed, not configured.** Small pieces, reused: the second copy of anything moves to a
-  shared place. UI layers depend downward only (`ui-components`, porting.md).
+  shared place when both copies sit in files the task already touches; otherwise file a bead.
+  UI layers depend downward only (`ui-components`, porting.md).
-- **Fast by default.** ... Lists are virtualized, routes code-split, bundles watched.
+- **Fast by default.** ... (move "lists virtualized, routes code-split, bundles watched" to ui-components)
-- **Excellent UI.** Light and dark themes ... every state designed ...
+  (whole bullet: already in ui-design and work-loop; AGENTS.md already routes to both)

 ## Hard rules
+- Touch only what the task needs: every changed line traces to the request. No drive-by
+  refactors, renames, reformatting or comment edits; mention them or file a bead instead.
+- Over ~400 changed lines (lockfiles aside)? Stop and say why before going further.
 - **Do not commit, push or `bd dolt push` unless asked.**      (keep; also an `ask` rule)
-- No `unwrap`/`expect` outside tests and startup; no blocking call on an async task.
+- No blocking call on an async task.                          (unwrap/expect move to clippy)
-- Comments explain why, never what; each module opens with one line saying what it owns.
+  (duplicate of code-style, which is loaded before any code change)

 ## Before writing code
 4. **A popular, maintained, secure package.** Every new crate or npm package needs the user's
-   approval: hard stop. Propose it with its current version, why existing code does not cover
-   it, and the alternative considered; then wait.
+   approval: hard stop (the proposal format is in `code-style`).

 ## Finishing
-2. Delete dead code; fix any doc or skill the change made false.
+2. Delete dead code your change created; file a bead for older dead code you noticed. Fix any
+   doc or skill the change made false.

-<!-- BEGIN BEADS INTEGRATION ... --> (about 50 lines)
-<!-- BEGIN BEADS CODEX SETUP ... --> (about 20 lines)
+## Beads
+Track all work in `bd` (no markdown TODOs, no MEMORY.md; `bd remember` for decisions). Context
+is injected at session start by `bd prime`; run it again if it is missing.
```

Why these and not more:
- The Beads blocks are the bulk of the file, are already injected by the SessionStart hooks in
  `.claude/settings.json` and `.codex/hooks.json`, and their "Session Completion" duplicates
  "Finishing". Caveat: they are generator-managed; `bd setup` may write them back, so check how to
  keep the minimal profile before deleting by hand (not verified here).
- "Delete dead code" in Finishing contradicts the karpathy skill Denrei mandates ("mention it -
  don't delete it"); contradictions resolve arbitrarily
  ([memory](https://code.claude.com/docs/en/memory#write-effective-instructions)). The rewrite keeps
  both intents.
- The unscoped "second copy moves to a shared place" rule invites cross-module refactors, which is
  the opposite of a small blast radius. **Opinion**: the bead keeps the dedupe without widening the
  diff.
- The product paragraph and skill routing stay: the code can't tell an agent those.
- Later, outside this file: `work-loop` step 3 tells reviewers to skip style (TL;DR #14).
