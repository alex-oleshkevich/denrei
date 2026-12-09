# Step M: Session chat and context info mockups in Storybook (epic dn-381, task dn-381.4), draft 2026-12-09

Status: draft, not approved. Scope narrowed by the user 2026-12-09: "pure chat only + context
info (windows, limits)", where limits = quotas, usage and cost. Storybook only: library pieces,
Blocks and Pages stories with sample data and MSW. No server code, no migration, no runner
protocol change, no dev deploy of session pages until the first backend slice ships (lead,
2026-12-09). The data shapes are the mockup's own (`ui/src/features/sessions/sessions-data.ts`);
`docs/plans/sessions.md` (dn-381.2) and the schema and protocol proposal (dn-381.3) confirm or
change them. Sweep commit: `6daded5`.

## Header

- **Goal:** the user opens Storybook and sees one session as a chat, with realistic data, in light
  and dark at 375 and 1280 px: the header (title, status, agent, model, effort, issue or project
  link, Stop then Force stop, the context meter), the chat timeline, the docked composer with the
  agent, model and effort chips, and the **Usage** popover with the context window, the account
  quotas, this session's tokens and working time, and its cost. Every state in the matrices below
  has a story.
- **Architecture:** library first. Kit: `Composer` and `AnswerCard` (new, ported), a `tone` on
  `ProgressBar` and `ProgressRing` (extended), shadcn `trace` and `marker` (registry). Feature:
  `ui/src/features/sessions` composes them. One route, `/$workspace/sessions/$session_id`, exists
  only so the page story can mount it with `AppAt` (`ui/src/test/screen-story.tsx:27`); it is not
  in the sidebar. MSW answers every request.
- **Closest existing patterns:** prototype `../tasktracker/ui/src/features/agents/SessionView.tsx`
  and `thread.tsx` (session page and its rows); `ui/src/features/settings/connections/connections-data.ts:8`
  (query hook); `ui/src/features/inbox/Inbox.page.stories.tsx` (page story).
- **Reference class:**
  - Runner view dialog (`docs/plans/runner-view.md`): one surface, few states, one review round.
  - Pages wiki UI (dn-bpa): new feature folder, route, page stories; surprises in story settling
    and MSW defaults.
  - Expect: 7 slices, two review rounds; the likeliest findings in the chat virtualizer (dynamic
    heights, stick to bottom) and in fidelity to the prototype.

If this plan contradicts the tree, stop and report it. The plan is more likely wrong than you
are.

**Do not:**
- add server routes, models, migrations, MCP tools or runner messages;
- add tabs, a sessions list, a sidebar link or an issue block (struck below);
- add a dependency;
- show a number that is not context, quota, token, time or cost information the user asked for;
  no counters beside headings or labels, no tally badges, no turn summaries such as "Ran 3
  commands"; menus and selects text only.

## Phase 1: what the sources can feed

Our runner speaks ACP to `claude-agent-acp` and to `codex-acp` (`docs/plans/runner-protocol.md`).
Nothing below was run against a live agent; **read (source)** means read in the pinned source, and
task 0.2 of the runner plan measures it on a live machine. The runner protocol carries none of
the context or quota fields today: it does not forward `usage_update` and it drops `_meta`
(`runner-protocol.md` §Decided, "Updates mirror ACP"); `session/state` carries only
`input_tokens, output_tokens, cache_read_tokens, active_ms, cost_usd?, model`; `runner/quota` is
postponed (§Struck, types `{limits: [{name, used_percent, resets_at}]}` approved 2026-12-08).
Feeding the context window, compaction and quotas is a runner protocol change for dn-381.3 to
propose.

Sources: claude-agent-acp 0.115.0 in the pnpm cache
(`~/.cache/pnpm/dlx/…/@agentclientprotocol/claude-agent-acp/dist/v1/acp-agent.js`, with
`@anthropic-ai/claude-agent-sdk` 0.3.333 `sdk.d.ts`); codex-acp at `zed-industries/codex-acp@296069e`
(`src/thread.rs`, `src/codex_agent.rs`); Codex app-server protocol at
`openai/codex@b6ca75f` (`codex-rs/app-server-protocol/src/protocol/v2/{thread,account,shared,item}.rs`).

| Field | Claude Code (claude-agent-acp) | Codex (codex-acp) | In the mockup |
|---|---|---|---|
| Context used and window size | **read (source)**: `usage_update {used, size}` after each assistant result and after a compaction (`acp-agent.js:4430-4447`, `:3545-3556`); `size` from the SDK's `modelUsage.contextWindow` (`:4420-4423`) | **read (source)**: `usage_update {used, size}` from `TokenCount` when the model's window is known (`thread.rs:1128-1136`) | shown |
| Last compaction | **read (source)**: `compaction_update` when the client advertises `session.compaction`, else presented as a `tool_call` (`context-compaction.js:4-7`, `acp-agent.js:2107-2114`); `usage_update` with the post-compaction size follows | **read (source)**: only the agent text "Context compacted" (`thread.rs:1455-1457`); app-server has a `contextCompaction` item (`item.rs:520`) that codex-acp does not map | shown for both, Codex fed from the text (A3) |
| Quota windows | **read (source)**: `rate_limit_event` rides on `usage_update._meta["_claude/rateLimit"]` (`acp-agent.js:5461-5478`, `:2237-2254`): `{status: allowed \| allowed_warning \| rejected, resetsAt?: epoch s, rateLimitType?: five_hour \| seven_day \| seven_day_opus \| seven_day_sonnet \| overage …, utilization?, surpassedThreshold?}` (`sdk.d.ts:6403-6430`); sent when it changes, one window per event; `utilization` optional | **not fed**: codex-acp ignores the rate limits of `TokenCount`; app-server has `RateLimitSnapshot {primary, secondary: {used_percent, window_duration_mins, resets_at}, plan_type, rate_limit_reached_type}` (`account.rs:845-939`) that the runner cannot see through ACP | Claude shown; Codex shown as unknown |
| Usage limit hit, reset time | **read (source)**: failed turn error data `{errorKind: "rate_limit", rateLimit: {…resetsAt}}` (`result-end.js:9-13`) | **read (source)**: failed turn error data `{message, codex_error_info: "usage_limit_exceeded"}`, no reset time (`thread.rs:1370-1381`, `shared.rs:79`) | Claude with reset time; Codex without |
| Context window exceeded | not seen (Claude compacts on its own) | **read (source)**: `codex_error_info: "context_window_exceeded"` (`shared.rs:77`) | error row for Codex |
| Tokens per turn | **read (source)**: `usage {inputTokens, outputTokens, cachedReadTokens, …}` on the prompt result (`runner-protocol.md` D8, `acp-agent.js:4428-4445`) | **not fed**: `PromptResponse::new(stop_reason)` carries no usage (`codex_agent.rs:808`) | Claude per turn and per session; Codex "–" |
| Working time | the runner measures `active_ms` (planned, `runner-protocol.md` §Usage) | same | shown |
| Cost | **read (source)**: `usage_update.cost {amount, currency: "USD"}`, the session total from the SDK's `total_cost_usd` (`acp-agent.js:4433-4442`), which the SDK calls a USD estimate at list prices, not an invoice (`sdk.d.ts:7905`) | **not fed** | Claude "reported"; Codex "–" |
| Estimated cost | needs tokens and a price table; the price table does not exist (`runner-protocol.md` §Struck) | needs tokens too | designed, not fed today (spec rule, user asked) |

Struck from the design because no source feeds it: the Codex quota bars (until the runner can
read Codex's rate limits), Codex token counts and per-turn tokens, a Codex reset time on the
usage-limit error, the Claude quota windows that Claude has not yet reported in this session (a
window shows only after its first event), and the dollars of a Claude subscription as money
charged (the SDK figure is a list-price estimate; see Q1).

## Screen and regions

### Session page (`/$workspace/sessions/$session_id`)
- **Shell header:** `ShellHeader` (`ui/src/layouts/PanelLayout.tsx`), crumbs `Sessions › <title>`
  with no link on "Sessions" (there is no list yet). Actions: the **context meter**, then **Stop**
  while the agent works; after Stop, the text "Stopping…", and once `STOP_CONFIRM_WAIT_MS` (10 s)
  passes without the agent confirming, **Force stop** with a `ConfirmDialog`.
- **Session header** (fixed under the shell header): title (h1); meta line: status (icon and
  word), agent avatar and name, model, effort; source line: issue key and title (link) or
  project (link), branch with `CopyButton`, started by and when. Wraps on 375.
- **Chat** (scrolls): the timeline, max width `max-w-doc`, virtualized.
- **Dock** (fixed at the bottom): `Composer` with the agent, model and effort chips.

### Where context info sits
A **context meter** in the shell header's actions: a `ProgressRing` and one short text, which
opens the **Usage** popover (`Popover` from the kit). One design at every width; at 375 the
popover takes the panel width. The meter shows the most pressing fact only:
1. a quota hit: red ring, "Limit reached · 14:00";
2. a quota near its limit: orange ring, "5-hour 92%";
3. the context window: ring at its fill, "Context 42%"; orange at 80 %, red at 95 %;
4. nothing known: "Usage" with no ring.

At 375 the text drops to the percent ("42%") beside the ring; the button's accessible name keeps
the words ("Context 42% used. Open usage."). The popover holds four sections, each a heading and
plain rows:
- **Context window:** `ProgressBar`, "84k of 200k tokens", "Compacted 18m ago" or "Not compacted
  in this session".
- **Quotas** (the agent's account, not this session): one row per window the agent reported:
  name ("5-hour", "Weekly", "Weekly Opus"), bar and "61% used" when the agent gave a number, or
  "Near the limit" / "Under the limit" when it gave only a status, then "Resets at 14:00" or
  "Resets Mon 09:00".
- **This session:** tokens in, out and cached in; working time "14m 20s".
- **Cost:** "$1.84" with the word "reported" or "estimated"; "$1.84+" and "Cost unavailable for
  part of this session" when a part has none; "–" when none is known, never "$0.00"
  (`docs/spec/agents-and-delegation.md:33-37`). For Claude Code: "At API list prices." (Q1).

While the runner is offline every section shows its last value and "As of 12m ago" under the
section heading; the meter text turns tertiary.

These numbers are shown because the user asked for them and each one leads to an action: compact
or start a new session (context), switch the model or wait (quota), judge the spend (tokens and
cost).

### Chat timeline
One thread, oldest first, opens at the end and follows new items while the reader is at the
bottom (prototype `SessionView.tsx:331-361`).
- **Message:** person or agent, markdown (`RichTextView variant="compact"`), relative time. No
  model label on replies.
- **Turn:** a finished turn folds to "Worked for 1m 3s"; a click or Enter opens its step lines and,
  when the agent reported them, one tokens line "8.2k in · 1.1k out · 6k cached". The running turn
  shows step lines as they come and ends with "Working for 1m 12s"; with no step 10 s after the
  start, "No answer from Claude Code yet" (`docs/ui/design/agents-in-ui.md` §9).
- **Step line** (`Trace` row): icon by kind, the one short line Denrei stores, running, done or
  failed. With the runner online a step opens to its detail; offline it does not open.
- **Handoff divider** (`Marker`): "Context handoff · Claude Code → Codex · gpt-5"; red
  "Context handoff failed · Claude Code → Codex" when it failed.
- **Options divider** (smaller, above the user message): only what changed, "gpt-5 high → gpt-5
  low".
- **Compaction divider:** "Context compacted · 186k → 31k" (Claude), "Context compacted"
  (Codex, no sizes).
- **Approval row** (`AnswerCard`): "Waiting for approval", the agent's request, one button per
  choice it offered (Allow once, Always allow, Reject); answered: "Approved: Allow once · Grace
  Hopper".
- **Question row** (`AnswerCard`): "Waiting for your answer", the question, option buttons, "Other
  answer…" focuses the composer; answered: one line.
- **Runner offline line** under an open approval or question: "The runner is offline. Stop the
  session or wait for it to come back."
- **Error rows**, each with **Retry** where it can work: usage limit "Usage limit reached: 5-hour.
  It resets at 14:00." (Claude; Retry enabled after the reset) or "Usage limit reached." (Codex);
  context full "The context window is full. Send /compact or start a new session." (Codex); runner
  "The runner failed the turn: agent crashed."; agent "The agent failed the turn."
- **Waiting row:** "Waiting for Codex to come online".
- **Stop row:** "Sample User stopped the session".
- **Offline notice** (first row while the runner is offline): "The runner is offline. Step
  details show again when it is back."

### Dock
`Composer` with chips: agent (`PersonPicker` with presence), model and effort (`PickerPopover`
+ `PickerList`, text options). Model and effort are disabled while the agent is offline, with the
hint "Codex is offline, so it uses its own model and effort." Hints: working "Claude Code is
working. Your message waits for the current step."; waiting "Codex is offline. The session starts
when it comes online."; stopping "Stopping…"; closed: disabled, placeholder "This session is
closed."; a usage limit hit: "The 5-hour limit resets at 14:00. You can switch the agent or the
model now."

## State matrices

### Session status (header)

| Status | Word, icon, token | From (for the backend plan) | Story |
|---|---|---|---|
| needs_approval | Needs approval, `ShieldQuestion`, `text-hue-orange-solid` | `asking` with a `session/ask` open | `Blocks/Sessions/SessionStatus` AllStatuses |
| needs_answer | Needs answer, `MessageCircleQuestion`, orange | `asking` on an agent question (A5) | same |
| runner_offline | Runner offline, `Unplug`, orange | open session, runner disconnected | same |
| working | Working, `CircleDot`, `text-brand` pulse | `working` | same |
| waiting | Waiting, `Hourglass`, `text-fg-tertiary` | server-only `waiting` | same |
| failed | Failed, `CircleX`, `text-error` | `idle` or `ended` with a failure reason | same |
| plan_ready | Plan ready, `ListChecks`, `text-brand` | `idle` after a plan proposal (A6) | same |
| done | Done, `CircleCheck`, `text-hue-green-solid` | `idle`, turn ended normally | same |
| stopped | Stopped, `CircleStop`, tertiary | `idle` after `session/stop` (A7) | same |
| closed | Closed, `Archive`, tertiary | `ended` without a failure reason | same |

Tokens follow `docs/ui/design/color-and-theming.md` §3.3 and
`packages/kit/src/components/app/presence.tsx:8-14`.

### Page and header

| State | Story |
|---|---|
| loading | `Pages/Sessions/Session` Loading (MSW `delay("infinite")`) |
| error | `Pages/Sessions/Session` LoadError (500) |
| not found | `Pages/Sessions/Session` NotFound (404) |
| working, long thread | `Pages/Sessions/Session` Default, Dark, Mobile |
| needs approval, closed, usage limit | `Pages/Sessions/Session` NeedsApproval, Closed, UsageLimit |
| every status | `Blocks/Sessions/SessionHeader` one story per status |
| stopping, force stop offered | `Blocks/Sessions/SessionHeader` Stopping, ForceStop |
| standalone (no issue, no project, no branch) | `Blocks/Sessions/SessionHeader` Standalone |
| long title and names | `Blocks/Sessions/SessionHeader` LongContent |
| keyboard and frame budget | `Pages/Sessions/Session` PerfOpenUsage |

### Chat

| State | Story |
|---|---|
| just started, before the first step | `Blocks/Sessions/SessionChat` JustStarted |
| no answer after 10 s | `Blocks/Sessions/SessionChat` NoAnswerYet |
| working | `Blocks/Sessions/SessionChat` Working |
| long thread: folded turns, a question and an approval answered, handoff, options change, compaction | `Blocks/Sessions/SessionChat` LongThread |
| turn open with tokens line, step detail open | `Blocks/Sessions/SessionChat` StepDetail |
| needs approval / needs answer | `Blocks/Sessions/SessionChat` NeedsApproval, NeedsAnswer |
| runner offline | `Blocks/Sessions/SessionChat` RunnerOffline |
| waiting for an offline agent | `Blocks/Sessions/SessionChat` Waiting |
| usage limit (Claude, Codex), context full, runner error, agent error | `Blocks/Sessions/SessionChat` UsageLimitClaude, UsageLimitCodex, ContextFull, RunnerError, AgentError |
| failed handoff | `Blocks/Sessions/SessionChat` HandoffFailed |
| plan ready (the plan as the agent's message) | `Blocks/Sessions/SessionChat` PlanReady |
| stopped, closed | `Blocks/Sessions/SessionChat` Stopped, Closed |
| 2000 items | `Blocks/Sessions/SessionChat` PerfExpandTurn |
| each row alone | `Blocks/Sessions/TimelineItems` one story per row kind |

### Dock and chips

| State | Story |
|---|---|
| agent online, pickers open | `Blocks/Sessions/SessionChips` Default, AgentPickerOpen, ModelPickerOpen, PerfOpenAgentPicker |
| agent offline (model, effort disabled) | `Blocks/Sessions/SessionChips` AgentOffline |
| working, waiting, stopping, closed, limit hit | `Blocks/Sessions/SessionDock` Working, Waiting, Stopping, Closed, LimitHit |
| long text | `Blocks/Sessions/SessionDock` LongText |

### Context meter and Usage popover

| State | Meter | Popover | Story |
|---|---|---|---|
| unknown: nothing reported (just started; Codex has only context) | "Usage", no ring | each unknown section says so: "Codex does not report its quotas.", tokens "–", cost "–" | `Blocks/Sessions/UsagePanel` Unknown, CodexPartial |
| normal | ring, "Context 42%" | bar, "84k of 200k tokens", compaction line; quota rows; tokens; working time; "$1.84 reported" | `Blocks/Sessions/UsagePanel` Default, Dark, Mobile |
| context near full (≥ 80 %) | orange ring, "Context 86%" | orange bar, "172k of 200k tokens" | `Blocks/Sessions/UsagePanel` ContextNearFull |
| context full (≥ 95 %, or Codex `context_window_exceeded`) | red ring, "Context full" | red bar, "Send /compact or start a new session." | `Blocks/Sessions/UsagePanel` ContextFull |
| quota near limit (≥ 80 %, or Claude `allowed_warning`) | orange ring, "5-hour 92%" | orange bar or "Near the limit", reset time | `Blocks/Sessions/UsagePanel` QuotaNearLimit, QuotaWarningNoPercent |
| quota hit (`rejected`, usage-limit error) | red ring, "Limit reached · 14:00" | red row "Limit reached", "Resets at 14:00" | `Blocks/Sessions/UsagePanel` QuotaHit |
| runner offline | tertiary text, last values | "As of 12m ago" under each section heading | `Blocks/Sessions/UsagePanel` RunnerOffline |
| cost partial (Claude then Codex) | — | "$1.84+", "Cost unavailable for part of this session" | `Blocks/Sessions/UsagePanel` CostPartial |
| cost estimated (not fed today) | — | "$0.42 estimated" | `Blocks/Sessions/UsagePanel` CostEstimated |
| never compacted / compacted | — | "Not compacted in this session" / "Compacted 18m ago" | in Default and ContextNearFull |
| long names, big numbers (1.2M tokens, $1,240.18) | — | wraps, no overflow | `Blocks/Sessions/UsagePanel` LongContent |
| the meter alone, every state | — | — | `Blocks/Sessions/UsageMeter` one story per row above |

## Sample data (`ui/src/test/session-samples.ts`)

Reuses `sampleProjects` and `sampleMembers` (`ui/src/test/sample-data.ts:26,52`). Agents
**Claude Code** (models `opus-4.5`, `sonnet-4.5`; efforts low, medium, high; runner `laptop`) and
**Codex** (models `gpt-5`, `gpt-5-codex`; efforts low, medium, high; runner `ci-box-3`).

| Id | Title | Agent · model · effort | Status | Usage sample |
|---|---|---|---|---|
| session-1 | Login button does nothing on Safari (MOB-12) | Codex · gpt-5 · low | working | the long thread: 6 folded turns (Claude ones with tokens lines), a question and an approval answered, handoff Claude Code → Codex · gpt-5, options change gpt-5 high → gpt-5 low, a compaction 186k → 31k, running turn; context 84k of 272k; Claude quotas 5-hour 61 %, weekly 34 %; tokens 412k in, 38k out, 1.2M cached (+, Codex part unknown); cost "$1.84+" |
| session-2 | Fix the token refresh race in the API client (API-41) | Claude Code · opus-4.5 · high | needs_approval | context 172k of 200k (near full); 5-hour `allowed_warning` with no percent |
| session-3 | Summarize this week's payment failures | Codex · gpt-5 · medium | needs_answer | context only (Codex) |
| session-4 | Nightly dependency check | Claude Code · sonnet-4.5 · medium | runner_offline | last values 14m old, approval open |
| session-5 | Draft release notes for 2.4 (project MOB) | Codex · default | waiting | nothing reported |
| session-6 | Plan the offline sync epic | Claude Code · opus-4.5 · high | failed | 5-hour `rejected`, resets 14:00; usage-limit error row |
| session-7 | Add CSV export to the invoices table (PAY-7) | Claude Code · opus-4.5 · high | plan_ready | plan as an agent message; cost $0.66 |
| session-8 | Rename the onboarding checklist (MOB-9) | Codex · gpt-5-codex · medium | done | context 58k of 272k |
| session-9 | Try a faster image resizer (project API) | Claude Code · sonnet-4.5 · low | stopped | stopped by Sample User |
| session-10 | Webhook retries should back off exponentially (API-38) | Codex · gpt-5 · high | closed | final values |
| session-11 | Weekly flaky test sweep | Claude Code · sonnet-4.5 · medium | failed | runner error "clone failed" |
| session-12 | Refactor the invoice PDF renderer (PAY-9) | Codex · gpt-5 · high | failed | context-window-exceeded error; context 272k of 272k |

`longThread(count)` builds the 2000-item chat for the Perf story from session 1's turns.

## Files (only these)

| Action | File | Change |
|---|---|---|
| Modify | `GLOSSARY.md` | terms Session, Step, Context window, Quota (slice 0) |
| Modify | `FEATURES.md` | its 📋 Sessions line (done with this plan) |
| Create (registry) | `packages/kit/src/components/ui/trace.tsx`, `marker.tsx` | `just ui-add trace marker`; only import paths edited |
| Create | `packages/kit/src/components/ui/trace.stories.tsx`, `marker.stories.tsx` | primitive stories |
| Create | `packages/kit/src/components/app/composer.tsx` + `.stories.tsx` | `Composer` |
| Create | `packages/kit/src/components/app/answer-card.tsx` + `.stories.tsx` | `AnswerCard` |
| Modify | `packages/kit/src/components/app/progress-bar.tsx` + `.stories.tsx` | `tone` |
| Modify | `packages/kit/src/components/app/progress-ring.tsx` + `.stories.tsx` | `tone` |
| Modify | `ui/src/lib/dates.ts` | `duration(ms)` |
| Create | `ui/src/features/sessions/sessions-data.ts` | mockup types, constants, hooks |
| Create | `ui/src/features/sessions/usage-format.ts` + `usage-format.test.ts` | number, cost and level formatting |
| Create | `ui/src/features/sessions/session-status.tsx` + `SessionStatus.stories.tsx` | status icon and word |
| Create | `ui/src/features/sessions/UsageMeter.tsx` + `.stories.tsx` | header meter |
| Create | `ui/src/features/sessions/UsagePanel.tsx` + `.stories.tsx` | popover content |
| Create | `ui/src/features/sessions/timeline-items.tsx` + `TimelineItems.stories.tsx` | chat rows |
| Create | `ui/src/features/sessions/SessionChat.tsx` + `.stories.tsx` | timeline |
| Create | `ui/src/features/sessions/SessionChips.tsx` + `.stories.tsx` | agent, model, effort chips |
| Create | `ui/src/features/sessions/SessionDock.tsx` + `.stories.tsx` | composer dock |
| Create | `ui/src/features/sessions/SessionHeader.tsx` + `.stories.tsx` | session header, Stop, Force stop |
| Create | `ui/src/features/sessions/SessionPage.tsx`, `Session.page.stories.tsx` | page |
| Create | `ui/src/features/sessions/index.ts` | `SessionPage`, `parseSessionPageSearch` |
| Create | `ui/src/routes/$workspace/sessions.$session_id.tsx` | route |
| Modify | `ui/src/routeTree.gen.ts` | regenerated by the router plugin |
| Create | `ui/src/test/session-samples.ts` | sample data |
| Modify | `ui/src/docs/BlocksOverview.mdx`, `PagesOverview.mdx`, `ComponentsOverview.mdx`, `PrimitivesOverview.mdx` | Sessions area; new kit pieces |

**Do not modify:** `src/**`, `database/**`, `runner/**`, `client/**`;
`ui/src/layouts/sidebar-nav.tsx` and `ui/src/commands/registry.ts` (no list page to link);
`ui/src/features/issues/**`; `ui/.storybook/preview.tsx` (only the session page calls the new
endpoints, and its stories answer them).

## New

```tsx
// packages/kit/src/components/app/composer.tsx  (port: thread.tsx:449-503, assistant/Composer.tsx:94-153)
export type ComposerProps = {
    "aria-label": string
    placeholder: string
    onSubmit: (text: string) => void
    disabled?: boolean
    hint?: ReactNode
    chips?: ReactNode
    inputRef?: Ref<HTMLTextAreaElement>
}
export const Composer: MemoExoticComponent<(props: ComposerProps) => JSX.Element>
```

```tsx
// packages/kit/src/components/app/answer-card.tsx  (port: thread.tsx:397-444, issue/parts.tsx:21-63)
export type AnswerChoice = { id: string; label: string }
export type AnswerCardProps = {
    label: string
    title: ReactNode
    choices: readonly AnswerChoice[]
    onChoose: (choiceId: string) => void
    other?: { label: string; onSelect: () => void }
    note?: ReactNode
    ref?: Ref<HTMLElement>
}
export const AnswerCard: MemoExoticComponent<(props: AnswerCardProps) => JSX.Element>
```

```ts
// ui/src/lib/dates.ts
export function duration(ms: number): string   // "45s", "1m 3s", "2h 5m"
```

```ts
// ui/src/features/sessions/sessions-data.ts  (mockup contract; dn-381.2 and .3 confirm it)
export const SESSION_STATUSES = ["needs_approval", "needs_answer", "runner_offline", "working", "waiting", "failed", "plan_ready", "done", "stopped", "closed"] as const
export type SessionStatus = (typeof SESSION_STATUSES)[number]
export const STOP_CONFIRM_WAIT_MS = 10_000
export const NO_ANSWER_AFTER_MS = 10_000
export const CONTEXT_WARNING_PERCENT = 80
export const CONTEXT_FULL_PERCENT = 95
export const QUOTA_WARNING_PERCENT = 80

export type MemberRef = { user_id: string; name: string }
export type IssueRef = { issue_id: string; key: string; title: string }
export type ProjectRef = { project_id: string; key: string; name: string; hue: Hue }
export type Choice = { id: string; name: string }
export type AgentChoice = MemberRef & { state: AgentState; models: Choice[]; efforts: Choice[] }

export type ContextUsage = { used_tokens: number; window_tokens: number; compacted_at: string | null; reported_at: string }
export type QuotaWindow = { name: string; used_percent: number | null; resets_at: string | null; state: "ok" | "warning" | "hit" }
export type Quotas = { windows: QuotaWindow[]; reported_at: string }
export type TokenUsage = { input: number; output: number; cached_input: number; partial: boolean }
export type CostUsage = { usd: number; source: "reported" | "estimated"; partial: boolean; list_price: boolean }
export type SessionUsage = {
    context: ContextUsage | null
    quotas: Quotas | null
    tokens: TokenUsage | null
    working_ms: number
    cost: CostUsage | null
}

export type StepKind = "read" | "edit" | "search" | "run" | "fetch" | "tool"
export type Step = { step_id: string; kind: StepKind; text: string; state: "running" | "done" | "failed"; detail: string | null }
export type TurnTokens = { input: number; output: number; cached_input: number }
export type ErrorKind = "usage_limit" | "context_full" | "runner" | "agent"

export type TimelineItem =
    | { kind: "message"; item_id: string; author: MemberRef; is_agent: boolean; body: string; at: string }
    | { kind: "turn"; item_id: string; started_at: string; ended_at: string | null; steps: Step[]; tokens: TurnTokens | null }
    | { kind: "handoff"; item_id: string; from_agent: string; to_agent: string; model: string | null; failed: boolean; at: string }
    | { kind: "options"; item_id: string; before: string; after: string; at: string }
    | { kind: "compaction"; item_id: string; before_tokens: number | null; after_tokens: number | null; at: string }
    | { kind: "approval"; item_id: string; title: string; choices: Choice[]; answer: { choice: string; by: MemberRef } | null; at: string }
    | { kind: "question"; item_id: string; question: string; options: string[]; answer: { text: string; by: MemberRef } | null; at: string }
    | { kind: "error"; item_id: string; error: ErrorKind; quota: string | null; reason: string | null; resets_at: string | null; at: string }
    | { kind: "waiting"; item_id: string; at: string }
    | { kind: "stop"; item_id: string; by: MemberRef; at: string }

export type SessionDetail = {
    session_id: string
    title: string
    status: SessionStatus
    agent: MemberRef
    model: string | null
    effort: string | null
    issue: IssueRef | null
    project: ProjectRef | null
    branch: string | null
    started_by: MemberRef
    started_at: string
    runner_online: boolean
    stop_requested_at: string | null
    usage: SessionUsage
    items: TimelineItem[]
}

export type SendInput = { text: string; agent_id: string; model: string | null; effort: string | null }

export function useSession(slug: string, sessionId: string): { session?: SessionDetail; isLoading: boolean; notFound: boolean; error?: string; retry: () => void; onSend: (input: SendInput) => Promise<void>; onAnswer: (itemId: string, answer: string) => Promise<void>; onStop: () => Promise<void>; onForceStop: () => Promise<void>; onRetry: (itemId: string) => Promise<void> }
export function useAgentChoices(slug: string): AgentChoice[]
export type SessionPageSearch = Record<string, never>
export function parseSessionPageSearch(search: Record<string, unknown>): SessionPageSearch
```

Mockup endpoints (MSW only; the backend plan names the real ones):
`GET /api/workspaces/:slug/sessions/:session_id` (404 → not found),
`POST …/sessions/:session_id/messages`, `…/answers`, `…/stop`, `…/force-stop`, `…/retry`,
`GET /api/workspaces/:slug/agent-choices`.

```ts
// ui/src/features/sessions/usage-format.ts
export type UsageLevel = "normal" | "warning" | "full"
export function tokens(count: number): string                               // "840", "84k", "1.2M"
export function contextLevel(context: ContextUsage): UsageLevel
export function quotaLevel(window: QuotaWindow): UsageLevel
export function costText(cost: CostUsage | null): string                    // "–", "$1.84", "$1.84+"
export function meterFact(usage: SessionUsage): { level: UsageLevel; text: string; short: string; fraction: number | null } | null
```

```tsx
// ui/src/features/sessions/session-status.tsx  (port: parts.tsx:55-63, :369-410)
export const STATUS_LABEL: Record<SessionStatus, string>
export type SessionStatusIconProps = { status: SessionStatus; className?: string }
export const SessionStatusIcon
export type SessionStatusLabelProps = { status: SessionStatus }
export const SessionStatusLabel

// UsageMeter.tsx
export type UsageMeterProps = { usage: SessionUsage; agentName: string; runnerOnline: boolean; now: number }
export const UsageMeter            // Popover trigger + UsagePanel

// UsagePanel.tsx
export type UsagePanelProps = { usage: SessionUsage; agentName: string; runnerOnline: boolean; now: number }
export const UsagePanel

// timeline-items.tsx  (port: thread.tsx:54-70, :111-327)
export type TimelineItemViewProps = { item: TimelineItem; agentName: string; runnerOnline: boolean; open: boolean; onOpenChange: (itemId: string, open: boolean) => void; onAnswer: (itemId: string, answer: string) => void; onOtherAnswer: () => void; onRetry: (itemId: string) => void; now: number }
export const TimelineItemView
export type WorkingRowProps = { agentName: string; startedAt: string; hasSteps: boolean; now: number }
export const WorkingRow
export const OfflineNotice

// SessionChat.tsx  (port: SessionView.tsx:295-535)
export type SessionChatProps = { session: SessionDetail; onAnswer: (itemId: string, answer: string) => void; onOtherAnswer: () => void; onRetry: (itemId: string) => void }
export const SessionChat

// SessionChips.tsx  (port: assistant/ModelChooser.tsx:37-136 as three chips)
export type SessionChipsValue = { agent_id: string; model: string | null; effort: string | null }
export type SessionChipsProps = { agents: readonly AgentChoice[]; value: SessionChipsValue; onChange: (next: SessionChipsValue) => void }
export const SessionChips

// SessionDock.tsx  (port: SessionView.tsx:508-532)
export type SessionDockProps = { session: SessionDetail; agents: readonly AgentChoice[]; onSend: (input: SendInput) => void; inputRef: Ref<HTMLTextAreaElement> }
export const SessionDock

// SessionHeader.tsx  (port: SessionView.tsx:214-254, :441-467, :560-613; thread.tsx:508-533)
export type SessionHeaderProps = { workspace: string; session: SessionDetail; onStop: () => void; onForceStop: () => void; now: number }
export const SessionHeader       // renders the ShellHeader actions (meter, Stop) and the fixed session header

// SessionPage.tsx
export type SessionPageProps = { workspace: string; sessionId: string }
export function SessionPage(props: SessionPageProps): JSX.Element

// index.ts
export { SessionPage, parseSessionPageSearch }
```

```tsx
// ui/src/routes/$workspace/sessions.$session_id.tsx
export const Route = createFileRoute("/$workspace/sessions/$session_id")({ validateSearch: parseSessionPageSearch, component })
```

## Changed

```tsx
// packages/kit/src/components/app/progress-bar.tsx:3
export type ProgressBarProps = { value: number; max: number; label: string; valueText: string; tone?: "normal" | "warning" | "danger"; className?: string }
// packages/kit/src/components/app/progress-ring.tsx:7
export type ProgressRingProps = { value: number; max: number; label: string; tone?: "normal" | "warning" | "danger"; className?: string }
```

`tone` defaults to today's look, so `EpicProgress.tsx`, `EpicRow.tsx` and
`collapsible-section.tsx` do not change. Warning fills with the orange hue token, danger with
`error`. No other signature changes.

## Acceptance criteria

| # | Given / when | Then |
|---|---|---|
| 1 | `Pages/Sessions/Session` Default (session-1) | h1 "Login button does nothing on Safari"; status "Working"; meta "Codex", "gpt-5", "low"; link "MOB-12"; button "Stop"; no tablist on the page |
| 2 | session-1 chat | a row "Context handoff · Claude Code → Codex · gpt-5"; a row "gpt-5 high → gpt-5 low"; a row "Context compacted · 186k → 31k"; the last row starts with "Working for" |
| 3 | click, or Enter on, a "Worked for 1m 3s" row of a Claude turn | its step lines and "8.2k in · 1.1k out · 6k cached" show |
| 4 | session-2 chat | "Waiting for approval", buttons "Allow once", "Always allow", "Reject"; key 1 while the card has focus answers "Allow once" (`POST …/answers`) |
| 5 | session-3 chat | "Waiting for your answer", "This week", "Last 7 days"; "Other answer…" focuses the composer |
| 6 | session-4 chat | first row "The runner is offline. Step details show again when it is back."; under the approval "The runner is offline. Stop the session or wait for it to come back."; steps do not open |
| 7 | session-6 chat | "Usage limit reached: 5-hour. It resets at 14:00."; Retry is disabled before 14:00 |
| 8 | session-12 chat | "The context window is full. Send /compact or start a new session." with "Retry" |
| 9 | session-11 chat | "The runner failed the turn: clone failed." with "Retry" |
| 10 | session-5 | row "Waiting for Codex to come online"; Model and Effort chips disabled; hint "Codex is offline. The session starts when it comes online." |
| 11 | session-10 dock | composer disabled, placeholder "This session is closed." |
| 12 | Stop | `POST …/stop`; "Stopping…"; with `stop_requested_at` older than 10 s, "Force stop"; its dialog "Force stop the session?", confirm "Force stop" → `POST …/force-stop` |
| 13 | session-1 meter | ring and "Context 31%" (84k of 272k); opening it shows "Context window", "84k of 272k tokens", "Compacted 18m ago", "5-hour", "61% used", "Weekly", "This session", "$1.84+", "Cost unavailable for part of this session" |
| 14 | session-2 meter | orange, "5-hour" over context (quota first); popover row "Near the limit" with no percent; context bar orange "172k of 200k tokens" |
| 15 | session-6 meter | red, "Limit reached · 14:00" |
| 16 | session-12 meter | red, "Context full" |
| 17 | session-3 popover | "Codex does not report its quotas."; tokens "–"; cost "–"; never "$0.00" anywhere |
| 18 | session-4 popover | "As of 14m ago" under each section heading; meter text tertiary |
| 19 | session-5 meter | "Usage", no ring |
| 20 | session-7 popover | "$0.66", "reported", "At API list prices." |
| 21 | unit `usage-format.test.ts` | `tokens(840)` "840", `tokens(84_000)` "84k", `tokens(1_234_567)` "1.2M"; `costText(null)` "–"; `costText({usd: 1.84, source: "reported", partial: true, list_price: true})` "$1.84+"; `contextLevel` at 79/80/95 % → normal/warning/full; `quotaLevel` of `state: "hit"` → full; `meterFact` prefers a hit quota over context |
| 22 | Perf stories | composer keystroke and turn open p95 ≤ `INTERACTION_BUDGET_MS`; opening the Usage popover and the agent picker p95 ≤ `OVERLAY_BUDGET_MS` (`packages/kit/src/test/perf.ts:3-4`) |
| 23 | every new story | axe clean; play functions pass (`just ui-test`) |
| 24 | whole suite | `just fmt`, `just verify` clean, zero warnings; `stories-coverage.test.ts` and `feature-boundaries.test.ts` pass |
| 25 | every screenshot | no number beside a heading, label or button other than the context, quota, token, time and cost figures above |

## Traps

1. **The Storybook skill says "leave `title` out"; this repo requires it**
   (`ui/src/stories-coverage.test.ts:97-104`). Use the titles under Stories.
2. **A route with a page needs a page story** (`stories-coverage.test.ts:84-95`): the route and
   `Session.page.stories.tsx` land in the same slice.
3. **Kit code imports nothing from the app and carries no Denrei words**
   (`feature-boundaries.test.ts`). `Composer` and `AnswerCard` take their labels as props.
4. **Registry files are never edited** except their import paths (`docs/ui/components/README.md`
   rule 2). `trace` needs the kit's `collapsible`; check the CLI wrote lucide imports.
5. **Kit `Pill` has three tones** (`pills.tsx:5`); do not add one. Status colour rides on the
   icon, as `presence.tsx:8-14` does.
6. **The chat virtualizer re-measures growing rows**: `measureElement` and the stick-to-bottom
   logic of `SessionView.tsx:331-361`, not a fixed row height. The chat owns its own bounded
   scroller; do not put it in kit `SplitView`, whose stacked mode scrolls the whole column
   (`responsive.tsx:73`).
7. **`ago()` is past-only** (`ui/src/lib/dates.ts:19`). Reset times are clock times:
   `format(resets_at, "HH:mm")`, or `"EEE HH:mm"` when not today.
8. **Unknown is not zero.** A null `tokens` or `cost` renders "–"; a null `context` or `quotas`
   renders the agent-named sentence. `0` is a real value.
9. **Sample data never ships**: it lives in `ui/src/test/`; no file under `features/` imports
   `@/test/*`.
10. **`ShellHeader` must render inside `PanelLayout`**; the route component renders `SessionPage`
    the way `routes/$workspace/inbox.tsx` renders its page.
11. **The model and effort chips are disabled, not hidden, while the agent is offline**
    (`agent-features-round3`).

## Assumptions

| # | Assumption | Check | If false |
|---|---|---|---|
| 1 | `just ui-add trace marker` installs base-nova files needing only `collapsible` | slice 0, `git diff --stat packages/kit` | stop and report |
| 2 | `RichTextView` renders markdown without the editor loaded | slice 4 screenshot | stop and report |
| 3 | Codex compaction can be seen only as the agent text "Context compacted" (`thread.rs:1455-1457`) | backend plan, live run | the Codex compaction divider is struck |
| 4 | Claude's `utilization` is a 0-1 fraction | backend plan, live run (task 0.2) | the backend converts; the mockup shape stays |
| 5 | an agent question can be told apart from a permission request | backend plan, live run | the mockup keeps Needs answer; the backend decides how it is fed |
| 6 | the runner can tell a plan proposal (Claude plan mode, Codex plan mode) | backend plan | Plan ready is struck |
| 7 | the runner can tell stopped from done (ACP stop reason `cancelled`); the server stores nothing of it today | backend plan | Stopped is struck |
| 8 | context, compaction and quotas can reach Denrei | dn-381.3 proposes the protocol change; the user approves | those sections show only their unknown state |

Assumptions 3-8 do not block the mockup; the backend plan measures them.

## Reusability

| Need | Reused |
|---|---|
| empty, error, not found | `ErrorState`, `NotFoundState` (`packages/kit/src/components/app/route-states.tsx:56,75`) |
| chips and pickers | `Chip` (`pills.tsx:52`), `PersonPicker` (`pickers/PersonPicker.tsx:18`), `PickerPopover`, `PickerList` (`pickers/PickerList.tsx:67,153`) |
| avatars, presence | `Person` (`people.tsx:85`), `PresenceLabel` tokens (`presence.tsx:8-14`) |
| popover | `Popover`, `PopoverTrigger`, `PopoverContent` (`packages/kit/src/components/ui/popover.tsx:5-80`) |
| bars and rings | `ProgressBar` (`progress-bar.tsx:5`), `ProgressRing` (`progress-ring.tsx:9`), extended with `tone` |
| Force stop confirm | `ConfirmDialog` (`confirm-dialog.tsx:25`) |
| copy branch | `CopyButton` (`copy-button.tsx:16`) |
| markdown | `RichTextView` (`@denrei/editor`, `packages/denrei-editor/src/RichTextView.tsx`) |
| keys in cards | `Kbd` (`packages/kit/src/components/ui/kbd.tsx`) |
| step lines, dividers | shadcn `trace`, `marker` (catalog `docs/ui/components/pages.md:59,96`) |
| query hook | `useQuery` + `api` + `workspaceQueryKey` (`connections-data.ts:8-14`) |
| relative time | `ago` (`ui/src/lib/dates.ts:19`) |
| page mount, settle | `AppAt`, `settled`, `screen` (`ui/src/test/screen-story.tsx:15,27,74`) |
| perf | `p95ToFrameReady`, budgets (`packages/kit/src/test/perf.ts:3-4,24`), pattern `pickers/DatePicker.stories.tsx:113` |
| virtualizer | `@tanstack/react-virtual` 3.14.26 (`ui/package.json:25`), as `IssueList.tsx` |

| Prototype file | Our target | Verdict |
|---|---|---|
| `features/agents/SessionView.tsx:214-254, 441-467, 560-613` | `SessionHeader.tsx` | recompose: the aside's fields go into the header meta |
| `SessionView.tsx:295-535` stream, virtualizer, dock | `SessionChat.tsx`, `SessionDock.tsx` | port |
| `SessionView.tsx:67-83, 172-199` filter tabs | none | struck: no tabs |
| `SessionView.tsx:462` PlanChecklist in the stream header | none | struck with the Todo tab |
| `thread.tsx:54-70` RichText | `RichTextView` | reuse ours |
| `thread.tsx:111-298` ActivityItem | `timeline-items.tsx` | port; thought rows struck (thinking stays on the runner) |
| `thread.tsx:301-315` Message | `timeline-items.tsx` | port without a model label |
| `thread.tsx:318-327` SessionStartMarker | handoff, options and compaction dividers on `Marker` | extend |
| `thread.tsx:397-444`, `issue/parts.tsx:21-63` | kit `AnswerCard` | recompose |
| `thread.tsx:449-503`, `assistant/Composer.tsx:94-153` | kit `Composer` | recompose |
| `assistant/ModelChooser.tsx:37-136` | `SessionChips.tsx` | port as three chips |
| `thread.tsx:508-533` StopSessionButton | `SessionHeader.tsx` | extend with Force stop |
| `parts.tsx:55-63, 369-410` | `session-status.tsx` | port with ten statuses |
| `issue/agent-usage.tsx:20-35` tokens tooltip; `lib/format.ts:12-35` `formatSpend`, `formatTokens`, `formatDuration` | `UsagePanel.tsx`, `usage-format.ts`, `ui/src/lib/dates.ts` `duration` | port the token, money and duration formats |
| `AgentSession.page.stories.tsx` | `Session.page.stories.tsx` | port |

New code with no prototype source: the context meter, the Usage popover's context and quota
sections, the compaction divider, Force stop and the typed error rows (T3 Code inspiration,
built from kit pieces).

## Security

- **Untrusted input:** agent text (messages, step lines, approval titles, choice names, error
  reasons) and numbers from the runner. Markdown goes through `RichTextView` (no HTML, `SAFE_LINK`
  only, `packages/denrei-editor/src/syntax.ts:7`); approval titles and reasons are plain text.
  Numbers are formatted, never inserted as markup; a value out of range is the backend's to reject.
- **No new network surface:** the endpoints exist only in MSW. The route exists in the app and
  shows its error state; it is not linked anywhere and not deployed until the backend.
- **No secrets** in sample data.

## Performance

- **Chat:** virtualized; opening a turn re-renders that row only (`memo` rows keyed by `item_id`,
  the open set in the parent, as `SessionView.tsx:201-204`). Perf story PerfExpandTurn (AC 22).
- **Composer:** text in local state inside `Composer`; a keystroke re-renders the composer only.
- **Usage popover:** content mounts on open; the meter is one ring and one text. Perf story
  PerfOpenUsage.
- **Time rows** ("Working for", "Stopping…" then Force stop): one `now` value ticks once a second
  in `SessionPage`, passed to the rows that show time; no timer per row.
- **Route:** lazy-loaded like the others.

## Verification

| # | Kind | Command | Output | Passes when |
|---|---|---|---|---|
| 1 | gating | `just fmt` then `just verify` | console | zero warnings; `usage-format.test.ts`, stories coverage and feature boundaries pass (AC 21, 24) |
| 2 | gating | `just ui-test` | console | play functions, axe and Perf stories pass (AC 22, 23) |
| 3 | gating | `usage-format.test.ts` on the base commit | console | fails (module missing), for the right reason |
| 4 | gating | `brr` screenshots per `port-component` §4: every story in the matrices at 375 and 1280, light and dark | scratchpad PNGs described in the report | nothing clipped; the meter fits the 375 header; tokens right in both themes (AC 25) |
| 5 | gating (hidden from workers) | the orchestrator drives the page story by keyboard only: Tab to the meter, Enter opens Usage, Escape closes it; Enter opens a folded turn; digits answer the approval; Enter sends; Escape leaves the composer | notes in the bead | every step works without a mouse |
| 6 | gating | fidelity read of each ported file against its prototype lines | review notes | no prop, branch or helper that nothing calls |
| 7 | evidence | `ui-review` skill: a Storybook review of the Sessions stories | review link | the user has the link |

## Workers

Each worker gets its own brief plus the Contract. Sonnet builds; slice 0 is the lead's.

**Hard constraints (first and last in every brief):** port from the named prototype lines; library
first; no counters, tally badges or summaries beyond the asked-for usage figures; menus text only;
no comments unless the code cannot show the fact; a title on every story; typed `<Name>Props`;
container queries, not viewport variants; tokens only; touch only your files; stop on any
contradiction with this plan.

| Slice | Owner | Files owned | ACs | Depends on | Size |
|---|---|---|---|---|---|
| 0 | lead (haiku) | `GLOSSARY.md`; `just ui-add trace marker` + their stories; `PrimitivesOverview.mdx` | Assumption 1 | plan approved | ~60 + registry files |
| 1 | sonnet | kit `composer.tsx`, `answer-card.tsx` + stories; `progress-bar.tsx`, `progress-ring.tsx` + stories; `ComponentsOverview.mdx` | 4-5 (card keys), 22 (keystroke) | 0 | ~330 |
| 2 | sonnet | `sessions-data.ts`, `usage-format.ts` + test, `session-status.tsx` + `SessionStatus.stories.tsx`, `ui/src/lib/dates.ts` | 21 | 0 | ~280 |
| 3 | sonnet | `ui/src/test/session-samples.ts` | data for all | 2 | ~380 (data) |
| 4 | sonnet | `timeline-items.tsx`, `TimelineItems.stories.tsx`, `SessionChat.tsx` + stories | 2-9 | 0, 1, 2, 3 | ~400 |
| 5 | sonnet | `UsageMeter.tsx`, `UsagePanel.tsx` + stories | 13-20 | 1, 2, 3 | ~300 |
| 6 | sonnet | `SessionChips.tsx`, `SessionDock.tsx` + stories | 10-11 | 1, 2, 3 | ~220 |
| 7 | sonnet | `SessionHeader.tsx` + stories, `SessionPage.tsx`, `Session.page.stories.tsx`, `index.ts`, `routes/$workspace/sessions.$session_id.tsx`, `routeTree.gen.ts`, `BlocksOverview.mdx`, `PagesOverview.mdx` | 1, 12, 22 (popover open) | 4, 5, 6 | ~350 |

Waves: {0} → {1, 2} → {3} → {4, 5, 6} → {7}. Slices in one wave own disjoint files.

Each brief: **Objective** (its row's states), **Files owned**, **Steps** (read the cited prototype
lines and kit files; write the New signatures; write the stories named under Stories; check each
AC literal against the code), **Stop and report when** (a cited signature differs, a file is
missing, an assumption is false, the slice passes ~400 lines), **Report back** (files, each AC →
the code that answers it, deviations, the four screenshots per story with what each showed),
**Out of scope** (other slices' files, Not in this step).

**Orchestrator:** slice 0, all gates (Verification 1-6), a corrective worker for any gap, staging
of tests and stories after each report, the `ui-review` link. Hidden check: Verification 5.

**Contract between workers:** the types and constants of `sessions-data.ts` and the functions of
`usage-format.ts` (New); sample ids `session-1` … `session-12` as in the sample table, exports
`sampleSessionDetails`, `sampleAgentChoices`, `longThread(count)`; the copy strings of the AC
table and of Screen and regions; the endpoint paths above.

## Stories

- `Primitives/Trace`, `Primitives/Marker`
- `Components/Composer`: Default, WithChips, WithHint, Disabled, LongText, Dark, PerfKeystroke
- `Components/AnswerCard`: Approval, Question, WithNote, AnswerByKey, Dark
- `Components/ProgressBar`, `Components/ProgressRing`: add Warning, Danger
- `Blocks/Sessions/SessionStatus`: AllStatuses, Dark
- `Blocks/Sessions/TimelineItems`: Message, AgentMessage, TurnFolded, TurnOpen, TurnRunning, StepDetail, Handoff, HandoffFailed, OptionsChange, Compaction, CompactionNoSizes, Approval, ApprovalAnswered, Question, QuestionAnswered, UsageLimitClaude, UsageLimitCodex, ContextFull, RunnerError, AgentError, Waiting, Stop, OfflineNotice, Dark
- `Blocks/Sessions/SessionChat`: JustStarted, NoAnswerYet, Working, LongThread, StepDetail, NeedsApproval, NeedsAnswer, RunnerOffline, Waiting, UsageLimitClaude, UsageLimitCodex, ContextFull, RunnerError, AgentError, HandoffFailed, PlanReady, Stopped, Closed, Dark, Mobile, PerfExpandTurn
- `Blocks/Sessions/UsageMeter`: Unknown, Context, ContextNearFull, ContextFull, QuotaNearLimit, QuotaHit, RunnerOffline, Mobile, Dark
- `Blocks/Sessions/UsagePanel`: Default, Unknown, CodexPartial, ContextNearFull, ContextFull, QuotaNearLimit, QuotaWarningNoPercent, QuotaHit, RunnerOffline, CostPartial, CostEstimated, LongContent, Dark, Mobile
- `Blocks/Sessions/SessionChips`: Default, AgentPickerOpen, ModelPickerOpen, AgentOffline, Dark, PerfOpenAgentPicker
- `Blocks/Sessions/SessionDock`: Default, Working, Waiting, Stopping, Closed, LimitHit, LongText, Dark, Mobile
- `Blocks/Sessions/SessionHeader`: one per status, Stopping, ForceStop, Standalone, LongContent, Dark, Mobile
- `Pages/Sessions/Session`: Default, NeedsApproval, UsageLimit, Closed, NotFound, Loading, LoadError, Dark, Mobile, PerfOpenUsage

Overview MDX: `BlocksOverview.mdx` and `PagesOverview.mdx` add the Sessions area;
`ComponentsOverview.mdx` names Composer and AnswerCard; `PrimitivesOverview.mdx` names Trace and
Marker.

## Manual list

1. Do: open the `ui-review` link; walk `Pages/Sessions/Session` and `Blocks/Sessions/UsagePanel`
   in both themes at 375 and 1280. Expect: the user approves or lists changes. Fails if: any state
   reads unclear (states-first gate: no backend work on this screen before approval).

## Not in this step

Struck, user narrowed scope 2026-12-09:
- the Sessions list page, its filters and tabs, and the sidebar link and "Go to sessions" command;
- the issue page Sessions block;
- the Diff, Plan and Todo tabs (the page has no tabs);
- the New session dialog;
- the kit diff parser and `PatchView`, and the kit `Checklist`.

Struck for other reasons:
- Codex quota values, Codex tokens and cost, a Codex usage-limit reset time: codex-acp does not
  pass them (Phase 1); they need a codex-acp change or a runner that reads Codex itself.
- Per-agent breakdown of a session's usage after a handoff: the "+" and its note say a part is
  unknown; a split lands with its first request.
- A persistent usage side panel at wide widths: one meter and popover work at every width and
  keep the chat's scroller simple (Trap 6).
- Thinking text: it stays on the runner (`agent-features-round5`).
- T3 Code's settle, snooze and pin, split diff and per-turn diffs: out of this scope.

## Decisions

1. **One thread per session page** (T3 research, 2026-12-09): agent stints are internal; each
   message records its agent, model and effort; replies show no model label.
2. **Handoff and options dividers** as T3 shows them; a **compaction divider** too, since the user
   asked when the agent last compacted.
3. **Approvals and questions are timeline rows**, not a docked card.
4. **Status vocabulary:** Needs approval, Needs answer, Runner offline, Working, Waiting, Failed,
   Plan ready, Done, Stopped, plus **Closed** (a closed session cannot take a reply).
5. **Context info lives in a header meter that opens a Usage popover**, at every width. The meter
   shows the most pressing fact: a hit quota, then a near quota, then the context fill.
6. **Thresholds:** warning at 80 % (context and quota, or Claude's `allowed_warning`), full at
   95 % context or a hit quota (`rejected` or a usage-limit error).
7. **Unknown is "–" or a sentence naming the agent**, never zero; offline shows the last values
   with "As of …".
8. **Cost follows `docs/spec/agents-and-delegation.md:33-37`:** reported when the agent reports
   it, estimated when computed from prices (not fed today), "–" when unknown, "+" when partial.
9. **Stop is two steps**: Stop, then Force stop after 10 s with a confirm.
10. **Storybook only** (lead, 2026-12-09): the route exists for the page story; no sidebar link;
    no `just deploy-dev` of session pages until the first backend slice ships.
11. **Glossary:** Session, Step, Context window, Quota in slice 0.

Review passes (2026-12-09, by the planner, not a fresh reviewer): bloat (struck tabs, list,
dialog, diff and checklist per the user; struck the side panel and per-agent usage); integration
(cited kit files opened at `6daded5`; `ProgressBar` and `ProgressRing` callers checked so `tone`
defaults keep them; `SplitView` stacked scrolling became Trap 6); pre-mortem ("it shipped and
failed": Codex shows empty quota bars → struck and designed as unknown; "$0.00" shown for
unknown → Trap 8, AC 17; the meter crowds 375 → short text, AC 25; numbers the protocol cannot
carry → Assumption 8); self-consistency (every component in New has a Files row, a slice and
stories; every AC has one slice); tree sweep against `6daded5` (files marked Modify exist; files
marked Create do not).

## Open questions

- ~~**Q1. Claude Code's cost on a subscription.**~~ Decided by the user 2026-12-09: show it as
  reported with the line "At API list prices." Plan approved for build the same day.

## Deviations

(none yet)
