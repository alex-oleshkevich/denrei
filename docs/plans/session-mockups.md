# Sessions: list, new session, session chat with sidebar (epic dn-381, task dn-381.4)

Status: approved for Phase A on 2026-12-09. The user made the decisions D1-D19 on that day and
D20-D22 on 2026-12-10 (see Decisions). This plan does not open them again.

A session is a chat between the members of a workspace and one agent, such as Claude Code or
Codex. The agent works on a runner: a machine where `denrei-runner` runs and starts the agent.
The runner talks to the agent through ACP (Agent Client Protocol), the open protocol that both
agents use.

The work has two phases. A hard gate is between them.

```mermaid
flowchart LR
  A[Phase A: mockup in Storybook] --> B{Gate: user review}
  B -- changes --> A
  B -- approved --> C[Phase B: backend]
```

- **Phase A, mockup:** Storybook only. Sample data and MSW (Mock Service Worker, which answers
  API requests inside the browser) feed every screen. Each state has a story at 375 and 1280 px,
  in light and dark. Phase A adds no route and no sidebar link to the app (D17). It reuses and
  reworks the uncommitted mockup that is already in the tree (see the tables under Files).
  Issues: DEN-1 to DEN-11 (epic "Sessions mockup in Storybook").
- **Gate:** the user reviews the screens in Storybook (Manual list 1). The user also approves
  the table proposal and the runner protocol changes (Phase B outline). Nobody writes server
  code before that.
- **Phase B, backend:** the outline is under "Not in this step". It gets its own sliced plan
  after the gate. It changes `docs/plans/runner-protocol.md`, which is not built yet (the
  contradictions are listed there). Issues: DEN-12 to DEN-18 (epic "Sessions backend").

Sweep commit: `301ba88`. The working tree also has the uncommitted session mockup files.

## Header

- **Goal:** in Storybook, the user sees the Sessions feature from start to end with sample data:
  - the **Sessions list**, with the tabs Open, Asking and Closed, and filters for project, agent
    and the member who started the session;
  - the **empty state**: a prompt composer that starts a session and opens its page. Chips set
    the agent, model, effort and project (D22: the agent's one runner runs the session);
  - the **session page**: a chat and a composer. The chat shows prompts from any member with
    their names, agent replies, thoughts, one view for each ACP tool kind, approvals and errors.
    The composer has model and effort chips, slash commands, dictation and file attachments
    (images and text files, D20);
  - the **sidebar**, which reuses the Pages sidebar (`SplitView`). It shows the status, runner,
    linked issue, agent, model, effort, context window, quotas, this session's usage and cost, and
    Steps.
    A member can hide it and show it again at every width (D21).
  - Five statuses: Idle, Running, Asking (yellow), Error and Closed.
- **Architecture:** library first. The kit (`packages/kit`, our reusable component library)
  gets four shadcn base-nova AI pieces: `message`, `bubble`, `attachment` and `code-block`. It
  also gets a reworked `Composer` (the shadcn Prompt Input pattern on kit `InputGroup`, with
  attachments, a slash menu and dictation) and one new `SplitView` option, `fillHeight`. With
  `fillHeight`, the main column keeps its own scroller when the sidebar stacks above it. We
  build shadcn's Tool, Reasoning and Plan patterns from kit `Trace` (and `CodeBlock`).
  Confirmation is kit `AnswerCard`. The sidebar replaces Context. `ui/src/features/sessions`
  composes these pieces into pages. Page stories mount the pages with `ScreenAt`
  (`ui/src/test/screen-story.tsx`), not through routes. MSW answers every request.
- **Closest existing patterns:** the list page `ui/src/features/pages/HomePages.tsx` +
  `PageFilters.tsx` + `pages-search.ts` (skill `list-filters`); the sidebar
  `PageScreen.tsx:311-356` (`SplitView` + `PageAside.tsx`); the status glyph
  `ui/src/features/issues/issue-icons.tsx:25-76`; the prototype
  `../tasktracker/ui/src/features/agents/SessionView.tsx`, `thread.tsx`, `rows.tsx:217-263`
  (`SessionRow`), `thread.tsx:360-394` (`PlanChecklist`), `parts.tsx:369-393`
  (`SessionStateIcon`) and `features/assistant/Composer.tsx`.
- **Reference class** (earlier work like this one):
  - The first version of this plan (same epic, 2026-12-09): 8 slices built, 11 deviations
    recorded. Slice 3's data file was twice its planned size. Perf stories were not stable on the
    loaded machine.
  - The Pages wiki UI (dn-bpa): a new feature folder, routes, and a list page with filters. The
    surprises were in story settling and MSW defaults.
  - Expect 13 slices and two review rounds. The most likely findings are in the composer (slash
    menu focus, paste), the chat virtualizer with tool rows that open, and the stacked height of
    `SplitView`.

If this plan contradicts the tree, stop and report it. The plan is more likely wrong than you
are.

**Do not:**
- add server routes, models, migrations, runner messages or MCP tools (Phase B);
- add an app route under `ui/src/routes` or a link in `ui/src/layouts/sidebar-nav.tsx` (D17);
- add a dependency (`@shadcn/react`, `streamdown`, assistant-ui, AI SDK, Vercel AI Elements);
- add counters ("Open 3"), tally badges, summaries ("Ran 3 commands"), quota figures on list
  rows, or icons in menus and selects;
- keep any piece of the struck design: handoff, compaction, waiting and question rows, Force
  stop, Retry, the header Usage meter and popover, turn folding ("Worked for"), the ten statuses.

### What the agents feed (phase 1 research; it controls what the design shows)

"Read" means we read the package source; we did not run it. Claude Code is claude-agent-acp
0.115.0 in the pnpm cache (`…/@agentclientprotocol/claude-agent-acp/dist/`). Codex is codex-acp
(`zed-industries/codex-acp` main, `src/thread.rs` and `src/codex_agent.rs`, fetched 2026-12-09).

| Fact | Claude Code | Codex | Design |
|---|---|---|---|
| Session title | `session_info_update {title}` after a model titles the session (`session-titles.js:252-255`) | none; a title only through `session/list` (thread name or first-message preview, `codex_agent.rs:768-772`) | the agent calls the `rename_session` MCP tool (D19, Phase B); until then, the first line of the first prompt |
| Context used and size | `usage_update {used, size}` (`v1/acp-agent.js:4435`) | `usage_update` from `TokenCount` (`thread.rs:1132`) | sidebar Context window, list ring |
| Cost | `usage_update.cost` USD, SDK list-price estimate (`acp-agent.js:4428-4445`) | none | "$1.84" + "At API list prices."; Codex "–" |
| Tokens | per-turn `usage` on the prompt result (runner-protocol D8) | none (`codex_agent.rs:808`, runner-protocol Phase 1) | Claude tokens; Codex "–" |
| Quotas | `usage_update._meta["_claude/rateLimit"]` per window, `utilization` optional (`acp-agent.js:5461-5478`) | none through ACP | one row per window; a status only when there is no percent; a sentence for Codex |
| Plan (Steps) | ACP `plan` | `SessionUpdate::Plan` (`thread.rs:2709`) | sidebar Steps, read-only |
| Slash commands | `available_commands_update` (`acp-agent.js:3775`, `:7541`) | `AvailableCommandsUpdate` (`thread.rs:2830`) | "/" menu in a session's composer |
| Images in prompts | `promptCapabilities.image: true` (`acp-agent.js:607-610`) | `.image(true)` (`codex_agent.rs:453`) | image attachments |
| Text files in prompts | `promptCapabilities.embeddedContext: true` (`acp-agent.js:609`, read 2026-12-10) | not checked (Assumption 7) | text file attachments, sent as ACP `resource` blocks (Phase B) |
| Audio in prompts | not advertised | not advertised | dictation in the browser, text only |
| Tool kinds | read, edit, search, execute, fetch, think, switch_mode, other | Read, Edit, Search, Execute, Fetch, Think, Other (`thread.rs:1404-3624`) | one view per kind; delete, move, switch_mode → Other |
| Command output | without the `terminal_output` meta flag, a text content block (`tool-calls/renderer.js:266-300`) | without the flag, collected as content (`thread.rs:2050`) | the Execute view shows text content as a terminal block; no `_meta` needed |
| Agent questions | AskUserQuestion becomes an ACP form only when the client has `elicitation.form`; else it is a normal permission request (`acp-agent.js:7265-7273`) | n/a | approvals only; question cards struck |
| Resume | `loadSession`, `resume` (runner-protocol D6) | `load_session`, `resume` (`codex_agent.rs:455-461`) | the runner stops and resumes idle agents and the user does not see it (Phase B) |

We struck these because no agent sends the data: Codex quotas, tokens and cost; agent questions
with free answers; a compaction line (Claude needs a client capability, and Codex sends only
text); a cost split by source (the agent is fixed, so the cost of a session comes from one agent).

## Files (only these)

### Phase A file table

| Action | File | Change |
|---|---|---|
| Modify | `GLOSSARY.md` | terms below (slice 0) |
| Modify | `FEATURES.md` | the Sessions line (slice 0) |
| Modify | `docs/spec/agents-and-delegation.md` | lines 12, 15, 16 (slice 0, literal text under Decisions D-spec) |
| Modify | `docs/ui/design/color-and-theming.md` | line 84, session status colors (slice 0) |
| Create (registry) | `packages/kit/src/components/ui/{message,bubble,attachment,code-block}.tsx`, `packages/kit/src/hooks/use-highlighted-code.ts`, `packages/kit/src/lib/highlighter.tsx` | `just ui-add message bubble attachment code-block`; edit only the import paths |
| Modify | `packages/kit/package.json`, `pnpm-lock.yaml` | `shiki` `4.6.0` (already locked through `@denrei/editor`; no new package) |
| Create | `packages/kit/src/components/ui/{message,bubble,attachment,code-block}.stories.tsx` | primitive stories |
| Modify | `packages/kit/src/components/app/composer.tsx` + `composer.stories.tsx` | rework (New) |
| Create | `packages/kit/src/lib/use-dictation.ts` | Web Speech API hook |
| Modify | `packages/kit/src/components/app/answer-card.tsx` + `answer-card.stories.tsx` | remove `other` (questions struck) |
| Modify | `packages/kit/src/components/app/responsive.tsx` + `responsive.stories.tsx` | `SplitView` `fillHeight`; the hide and show button of D21 comes from a separate kit task, not from this plan |
| Modify | `ui/src/test/screen-story.tsx` | add `ScreenAt` (New), which mounts a page without an app route |
| Delete | `ui/src/routes/$workspace/sessions.$session_id.tsx` | no route in Phase A (D17); DEN-18 adds it back |
| Modify | `ui/src/routeTree.gen.ts` | the router plugin removes the session lines when the orchestrator runs `just ui-dev` |
| Modify | `ui/src/docs/{Primitives,Components,Blocks,Pages}Overview.mdx` | new pieces and the Sessions area |

The built files are uncommitted and in the tree at `301ba88`. Each one has a verdict (the kit
`composer.tsx`, `answer-card.tsx` and the route are in the table above):

| File | Verdict | How |
|---|---|---|
| `ui/src/features/sessions/sessions-data.ts` | change | rewrite the types to the contract under New (5 statuses, summaries, entries, steps, commands, runners); hooks `useSessions`, `useSession`, `useStartSession`, `useAgentChoices`; delete `STOP_CONFIRM_WAIT_MS`, `SessionPageSearch`, `parseSessionPageSearch`, the handoff, compaction, question and waiting types, and the force-stop and retry actions |
| `ui/src/features/sessions/usage-format.ts` + `usage-format.test.ts` | change | keep `tokens`, `percentOf`, `contextLevel`, `quotaLevel`, `resetTime`, `asOfText`; `costText(number \| null)`; add `rowUsageText`; delete `meterFact` and `MeterFact` |
| `ui/src/features/sessions/session-status.tsx` + `SessionStatus.stories.tsx` | change | 5 statuses drawn as round SVG glyphs, ported from `issue-icons.tsx:25-76`; `runnerOffline` marker; the lucide status icons go |
| `ui/src/features/sessions/timeline-items.tsx` + `TimelineItems.stories.tsx` | change | entry views (prompt bubble, reply message, thought, approval, error, options, stop, working row); delete turn folding, handoff, compaction, question, waiting, Retry and `OfflineNotice` |
| `ui/src/features/sessions/SessionChat.tsx` + `SessionChat.stories.tsx` | change | keep the virtualizer and stick-to-bottom; rows come from entries; `has_earlier` note |
| `ui/src/features/sessions/SessionChips.tsx` + `SessionChips.stories.tsx` | change | export `ChoiceChip`, `ProjectChip`, `AgentChip`; the old three-chip `SessionChips` and `RunnerChip` go (D22) |
| `ui/src/features/sessions/SessionDock.tsx` + `SessionDock.stories.tsx` | change | model and effort chips only; commands; file attachments; new hints; closed → "This session is closed." + New session |
| `ui/src/features/sessions/SessionHeader.tsx` + `SessionHeader.stories.tsx` | change | shell header only: crumbs ("Sessions" links to the list through `session-paths.ts`) and Stop → "Stopping…"; delete the session header block, Force stop and the meter |
| `ui/src/features/sessions/UsagePanel.tsx` + `UsagePanel.stories.tsx` | delete | its context, quota, usage and cost sections move into `SessionAside.tsx` (`git mv`, then rework) |
| `ui/src/features/sessions/UsageMeter.tsx` + `UsageMeter.stories.tsx` | delete | header meter struck (D-meter) |
| `ui/src/features/sessions/SessionPage.tsx` + `Session.page.stories.tsx` | change | `SplitView` with the chat and `SessionAside` (`storageKey` `session-aside`, which also keeps the hidden or shown choice of D21); remove the clock tick and the Force stop wiring; the story mounts with `ScreenAt`, not with the route |
| `ui/src/features/sessions/index.ts` | change | exports below |
| `ui/src/test/session-samples.ts` | change | rewrite to the new contract (sample table below) |
| `packages/kit/src/components/app/progress-bar.tsx`, `progress-ring.tsx` + stories (`tone`) | keep | sidebar bars, list ring |
| `packages/kit/src/components/app/pills.tsx` (`Chip` disabled) | keep | chips while the runner is offline |
| `packages/kit/src/components/ui/trace.tsx`, `marker.tsx` + stories | keep | Tool, Reasoning and Plan patterns; dividers |
| `ui/src/lib/dates.ts` (`duration`) | keep | working time, "Thought for 5s" |
| `ui/.storybook/preview.tsx`, `ui/vite.config.ts` (reduced motion) | keep | |

New feature files: `sessions-search.ts` + `sessions-search.test.ts`, `session-paths.ts`,
`use-attachments.ts` + `attachments.test.ts`, `tool-views.tsx` +
`ToolViews.stories.tsx`, `SessionAside.tsx` + `SessionAside.stories.tsx`,
`NewSessionComposer.tsx` + stories, `SessionRow.tsx` + stories, `SessionFilters.tsx` + stories,
`SessionList.tsx` + stories, `SessionsPage.tsx` + `Sessions.page.stories.tsx`,
`NewSessionPage.tsx` + `NewSession.page.stories.tsx`. New test helper:
`ui/src/test/session-handlers.ts`. It holds the MSW handlers that the three page stories share.
Today each page story declares its own handlers, as in `Session.page.stories.tsx:22`.

**Do not modify:** `src/**`, `database/**`, `runner/**`, `client/**`; `ui/src/routes/**` except
the delete above; `ui/src/layouts/**`; `docs/plans/runner-protocol.md` (Phase B edits it after
the gate); `ui/src/features/issues/**`; `ui/src/features/pages/**` (we extend `SplitView` in the
kit and do not copy it); `packages/denrei-editor/**`; `ui/src/commands/registry.ts` (nobody
asked for a command).

### Glossary changes (slice 0)

DEN-1 applied these in `GLOSSARY.md`: Session (line 178), Session status (186), Session entry
(192), Session step (196), Tool call (202), Approval (206) and Quota (211). The old term "Step" is
deleted, and Tool call no longer lists "step" under _Avoid_. "Context window" (174) stays.

DEN-9 adds this term (D20):

```text
**Attachment**
: A file that a member adds to a prompt: an image (PNG, JPEG, GIF or WebP, up to 20 MiB) or a
  text file (up to 1 MiB). A prompt has at most 10. The agent gets each one with the prompt.
  _Avoid_: upload, image (for both kinds)
```

### FEATURES.md (slice 0)

Replace the "Sessions" line (line 73 at the sweep) with:
`- 🚧 Sessions: a Sessions list, a composer that starts a session, and a session page with the chat and a sidebar for status, context, quotas, usage and the agent's steps; Storybook mockup first, backend after approval (plan docs/plans/session-mockups.md, dn-381)`

## New

This section has signatures only. It holds every TS type that a worker writes.

```ts
// ui/src/features/sessions/sessions-data.ts  (mockup contract; Phase B serves it)
export const SESSION_STATUSES = ["idle", "running", "asking", "error", "closed"] as const
export type SessionStatus = (typeof SESSION_STATUSES)[number]
export const OPEN_STATUSES: readonly SessionStatus[]          // idle, running, asking, error
export const NO_ANSWER_AFTER_MS = 10_000
export const CONTEXT_WARNING_PERCENT = 80
export const CONTEXT_FULL_PERCENT = 95
export const QUOTA_WARNING_PERCENT = 80
export const MAX_ATTACHMENTS_PER_MESSAGE = 10
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024
export const MAX_TEXT_FILE_BYTES = 1024 * 1024
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const
export const TEXT_FILE_EXTENSIONS = [
    "md", "txt", "json", "csv", "log", "yaml", "yml", "toml", "xml", "html", "css", "sql", "sh",
    "ts", "tsx", "js", "jsx", "py", "rs", "go", "java", "kt", "rb", "php", "c", "h", "cpp", "hpp", "cs", "swift",
] as const

export type MemberRef = { user_id: string; name: string }
export type IssueRef = { issue_id: string; key: string; title: string }
import type { ProjectData } from "@/features/projects"   // projects-data.ts:12, as IssuePage.tsx:13
export type RunnerRef = { runner_id: string; name: string; is_online: boolean }
export type Choice = { id: string; name: string }
export type RunnerChoice = RunnerRef & { models: Choice[]; efforts: Choice[] }   // empty while offline (Phase B)
export type AgentChoice = MemberRef & { runner: RunnerChoice | null }   // the agent's one runner (D22); null = none

export type ContextUsage = { used_tokens: number; window_tokens: number }
export type TokenUsage = { input: number; output: number; cached_input: number }
export type QuotaWindow = { name: string; used_percent: number | null; resets_at: string | null; state: "ok" | "warning" | "hit" }
export type Quotas = { windows: QuotaWindow[]; reported_at: string }
export type SessionStep = { content: string; status: "pending" | "in_progress" | "completed" }
export type SlashCommand = { name: string; description: string }

export type SessionSummary = {
    session_id: string
    title: string
    status: SessionStatus
    agent: MemberRef
    runner: RunnerRef | null       // the agent's runner; null only on a closed session whose runner was deleted (D22)
    project: ProjectData | null
    issue: IssueRef | null
    started_by: MemberRef
    model: string | null
    effort: string | null
    context: ContextUsage | null
    tokens: TokenUsage | null
    cost_usd: number | null
    last_activity_at: string
}

export type AttachmentRef = { file_id: string; name: string; mime: string; size_bytes: number }
export type ToolKind = "read" | "edit" | "delete" | "move" | "search" | "execute" | "think" | "fetch" | "switch_mode" | "other"
export type ToolStatus = "pending" | "in_progress" | "completed" | "failed"
export type ToolContent = { type: "text"; text: string } | { type: "diff"; path: string; old_text: string | null; new_text: string }
export type ToolCall = {
    title: string
    kind: ToolKind
    status: ToolStatus
    content: ToolContent[]
    locations: { path: string; line: number | null }[]
    is_truncated: boolean
}
export type PermissionOption = { option_id: string; name: string; kind: "allow_once" | "allow_always" | "reject_once" | "reject_always" }
export type ErrorReason = "turn_failed" | "agent_crashed" | "usage_limit" | "context_full"

export type SessionEntry =
    | { kind: "prompt"; entry_id: string; author: MemberRef; text: string; attachments: AttachmentRef[]; is_queued: boolean; at: string }
    | { kind: "reply"; entry_id: string; text: string; at: string }
    | { kind: "thought"; entry_id: string; text: string; started_at: string; ended_at: string | null }
    | { kind: "tool"; entry_id: string; tool: ToolCall; at: string }
    | { kind: "approval"; entry_id: string; title: string; options: PermissionOption[]; answer: { option_id: string; by: MemberRef } | null; at: string }
    | { kind: "error"; entry_id: string; reason: ErrorReason; resets_at: string | null; at: string }
    | { kind: "options"; entry_id: string; by: MemberRef; before: string; after: string; at: string }
    | { kind: "stop"; entry_id: string; by: MemberRef; at: string }

export type SessionDetail = SessionSummary & {
    working_ms: number
    quotas: Quotas | null          // the runner's account
    steps: SessionStep[]           // live from the runner; [] while it is offline (D22)
    commands: SlashCommand[]       // live from the runner; [] while it is offline (D22)
    has_earlier: boolean           // entries were capped to the newest ones
    entries: SessionEntry[]
}

export type SendInput = { text: string; file_ids: string[] }
export type SessionOptions = { model: string | null; effort: string | null }
export type NewSessionInput = SendInput & SessionOptions & { project_id: string | null; agent_id: string }   // no runner_id (D22)

export function useSessions(slug: string): { sessions: SessionSummary[]; isLoading: boolean; error?: string; retry: () => void }
export function useSession(slug: string, sessionId: string): {
    session?: SessionDetail; isLoading: boolean; notFound: boolean; error?: string; retry: () => void
    onSend: (input: SendInput) => Promise<void>
    onAnswer: (entryId: string, optionId: string) => Promise<void>
    onStop: () => Promise<void>
    onSetOptions: (options: SessionOptions) => Promise<void>
}
export function useStartSession(slug: string): (input: NewSessionInput) => Promise<{ session_id: string }>
export function useAgentChoices(slug: string): { agents: AgentChoice[]; isLoading: boolean }
```

**Change to the built contract (DEN-9, D20).** DEN-1 built `sessions-data.ts` in `045bacc` with
image-only attachments. DEN-9 makes exactly these changes there, and nothing else:

1. Rename `MAX_IMAGES_PER_MESSAGE` to `MAX_ATTACHMENTS_PER_MESSAGE`. The value stays 10.
2. Add `MAX_TEXT_FILE_BYTES` and `TEXT_FILE_EXTENSIONS` as above. `MAX_IMAGE_BYTES` and
   `IMAGE_TYPES` stay as they are.
3. Replace `ImageRef = { file_id, name }` with `AttachmentRef = { file_id, name, mime, size_bytes }`.
4. In the `prompt` entry, rename `images: ImageRef[]` to `attachments: AttachmentRef[]`.

`SendInput.file_ids` does not change. Two other files compile against the old names, so DEN-9
also changes them: `ui/src/test/session-samples.ts` (the `prompt()` helper default at line 78,
`attachments: []`, and the `s1-e19` prompt at line 228, which gets the two attachments of the
sample table) and `ui/src/features/sessions/timeline-items.tsx` (`entry.images` →
`entry.attachments` in `PromptRow`, lines 127-129, with no change to the markup; DEN-4 changes
the markup).

Mockup endpoints (MSW only; the API table of Phase B names the real ones):
`GET /api/workspaces/:slug/sessions` → `SessionSummary[]`; `POST /api/workspaces/:slug/sessions`
(`NewSessionInput`) → `201 {session_id}`; `GET …/sessions/:session_id` → `SessionDetail` (404 →
not found); `POST …/sessions/:session_id/messages` (`SendInput`) → 202; `PATCH
…/sessions/:session_id` (`SessionOptions`) → 200; `POST …/sessions/:session_id/approvals/:entry_id`
`{option_id}` → 200; `POST …/sessions/:session_id/stop` → 202; `GET
/api/workspaces/:slug/agent-choices` → `AgentChoice[]`. Uploads reuse `POST …/uploads`, the signed
`PUT`, `POST …/files` and `GET …/files/:file_id` (`ui/src/lib/uploads.ts:15-45`).

```ts
// ui/src/features/sessions/sessions-search.ts  (pattern: ui/src/features/pages/pages-search.ts)
export type SessionTab = "open" | "asking" | "closed"
export const SESSION_TAB_ITEMS: readonly TabItem<SessionTab>[]   // Open, Asking, Closed
export const NO_PROJECT = "none"
export type SessionsSearch = { status?: "asking" | "closed"; project?: string; agent?: string; started_by?: string }
export function parseSessionsSearch(search: Record<string, unknown>): SessionsSearch
export function filterSessions(sessions: readonly SessionSummary[], search: SessionsSearch, query: string): SessionSummary[]
```

`project` is a project key or `NO_PROJECT`. `agent` and `started_by` are user ids. When `status`
is not there, the tab is Open. `filterSessions` keeps the statuses of the tab, applies the three
filters, and keeps the titles that contain `query` (the caller trims it and makes it lower case).
The order stays newest activity first. `parseSessionsSearch` has no caller in Phase A except its
test; DEN-18 gives it to the list route as `validateSearch`.

```ts
// ui/src/features/sessions/session-paths.ts  (plain hrefs until DEN-18 adds the routes)
export function sessionsPath(workspace: string): string                     // "/acme/sessions"
export function newSessionPath(workspace: string): string                   // "/acme/sessions/new"
export function sessionPath(workspace: string, sessionId: string): string   // "/acme/sessions/session-1"
```

Session screens link with router `Link href={…}` and move with `navigate({ href })`. Both take a
plain string, so no route has to exist (`router-core` `NavigateOptionProps.href`). DEN-18 replaces
these with typed `to` links and deletes `session-paths.ts`.

```ts
// ui/src/features/sessions/usage-format.ts (changed exports only)
export function costText(costUsd: number | null): string        // "–", "$1.84", "$1,240.18"
export function rowUsageText(session: SessionSummary): string   // "$1.84", "412k tokens", ""
```

```ts
// ui/src/features/sessions/use-attachments.ts
export type AttachmentKind = "image" | "text"
export const ATTACHMENT_ACCEPT: string   // IMAGE_TYPES, "text/*" and ".<ext>" for each TEXT_FILE_EXTENSIONS entry, comma-joined
export function attachmentKind(file: { name: string; type: string }): AttachmentKind | null
export type PromptAttachment = { key: string; file: File; kind: AttachmentKind; status: "uploading" | "ready" | "failed"; file_id: string | null; problem: string | null }
export function attachmentProblem(file: File, count: number): string | null   // copy in AC 34
export function useAttachments(workspace: string): {
    attachments: PromptAttachment[]
    add: (files: File[]) => void
    remove: (key: string) => void
    clear: () => void
    fileIds: string[]          // ready ones
    isUploading: boolean
}
```

`attachmentKind` returns `"image"` when `file.type` is in `IMAGE_TYPES`. It returns `"text"` when
`file.type` starts with `text/`, or when the lower-case extension of `file.name` is in
`TEXT_FILE_EXTENSIONS`. Else it returns `null`. The extension check is necessary because
browsers report many source files with an empty or wrong type (Trap 17). `attachmentProblem`
checks, in this order: the count (`count >= MAX_ATTACHMENTS_PER_MESSAGE`), the kind, then the size
(`MAX_IMAGE_BYTES` for an image, `MAX_TEXT_FILE_BYTES` for a text file). `useAttachments` uploads
an image with its own type and a text file as `text/plain`. It keeps the file name. A failed
upload sets `status: "failed"` and the problem "Could not upload this file. Remove it and try
again." The kit `Composer` gets `accept={ATTACHMENT_ACCEPT}`.

```tsx
// packages/kit/src/components/app/composer.tsx  (shadcn Prompt Input pattern on kit InputGroup;
// port: thread.tsx:449-503, assistant/Composer.tsx:94-153)
export type ComposerCommand = { name: string; description: string }
export type ComposerProps = {
    "aria-label": string
    placeholder: string
    onSubmit: (text: string) => void
    disabled?: boolean
    canSubmit?: boolean                    // false while files upload
    hint?: ReactNode
    chips?: ReactNode
    attachments?: ReactNode                // rendered above the field
    onAddFiles?: (files: File[]) => void   // paste and the attach button; no button without it
    accept?: string
    commands?: readonly ComposerCommand[]  // "/" at the start opens the menu; none → no menu
    inputRef?: Ref<HTMLTextAreaElement>
}
export const Composer: MemoExoticComponent<(props: ComposerProps) => JSX.Element>

// packages/kit/src/lib/use-dictation.ts
export function useDictation(onText: (text: string) => void): { isSupported: boolean; isListening: boolean; start: () => void; stop: () => void; error: "blocked" | null }
```

```tsx
// ui/src/test/screen-story.tsx  (added beside AppAt; pattern: StoryRouter in ui/.storybook/preview.tsx)
export type ScreenAtProps = { path: string; historyRef?: { current?: RouterHistory }; children: ReactNode }
export function ScreenAt(props: ScreenAtProps): JSX.Element
// a QueryClient and a memory router at `path` whose only route is a root route that renders
// <PanelFrame>{children}</PanelFrame>; every path renders the same children, so a story checks
// navigation through historyRef.current.location
```

```tsx
// ui/src/features/sessions/session-status.tsx  (port: issue-icons.tsx:25-76 glyph shapes, prototype parts.tsx:369-393)
export const STATUS_LABEL: Record<SessionStatus, string>   // Idle, Running, Asking, Error, Closed
export type SessionStatusIconProps = { status: SessionStatus; className?: string }
export const SessionStatusIcon
export type SessionStatusLabelProps = { status: SessionStatus; offlineRunner?: string }   // "laptop offline" marker
export const SessionStatusLabel

// tool-views.tsx  (shadcn Tool pattern: Trace + CodeBlock)
export type ToolRowProps = { tool: ToolCall; open: boolean; onOpenChange: (open: boolean) => void }
export const ToolRow

// timeline-items.tsx  (port: thread.tsx:111-327; shadcn Message, Bubble, Reasoning)
export type EntryViewProps = { entry: SessionEntry; agentName: string; runner: RunnerRef | null; open: boolean; onOpenChange: (entryId: string, open: boolean) => void; onAnswer: (entryId: string, optionId: string) => void; now: number }
export const EntryView
export type WorkingRowProps = { agentName: string; startedAt: string; hasActivity: boolean; now: number }
export const WorkingRow

// SessionChat.tsx  (port: SessionView.tsx:295-535)
export type SessionChatProps = { session: SessionDetail; onAnswer: (entryId: string, optionId: string) => void }
export const SessionChat

// SessionAside.tsx  (from UsagePanel.tsx; PageAside.tsx groups; shadcn Plan pattern; port thread.tsx:360-394)
export type SessionAsideProps = { session: SessionDetail; workspace: string; now: number }
export const SessionAside
export type SessionAsideSummaryProps = { session: SessionSummary }
export const SessionAsideSummary          // stacked band: status + context ring and percent

// SessionChips.tsx  (port: assistant/ModelChooser.tsx:37-136)
export type ChoiceChipProps = { title: string; defaultLabel: string | null; choices: readonly Choice[]; value: string | null; disabled?: boolean; onChange: (next: string | null) => void }
export const ChoiceChip                   // model, effort
export type ProjectChipProps = { projects: readonly ProjectData[]; value: string | null; onChange: (projectId: string | null) => void }
export const ProjectChip
export type AgentChipProps = { agents: readonly AgentChoice[]; value: string; onChange: (agentId: string) => void }
export const AgentChip

// SessionDock.tsx  (port: SessionView.tsx:508-532)
export type SessionDockProps = { session: SessionDetail; workspace: string; runnerChoice: RunnerChoice | undefined; onSend: (input: SendInput) => Promise<void>; onSetOptions: (options: SessionOptions) => void }
export const SessionDock

// NewSessionComposer.tsx
export type NewSessionComposerProps = { workspace: string; agents: readonly AgentChoice[]; projects: readonly ProjectData[]; onStart: (input: NewSessionInput) => Promise<void> }
export const NewSessionComposer

// SessionHeader.tsx  (port: thread.tsx:508-533)
export type SessionHeaderProps = { workspace: string; session: SessionSummary; onStop: () => Promise<void> }
export const SessionHeader                // ShellHeader: crumbs and Stop

// SessionPage.tsx
export type SessionPageProps = { workspace: string; sessionId: string }
export function SessionPage(props: SessionPageProps): JSX.Element

// SessionRow.tsx  (port: prototype rows.tsx:217-263 SessionRow on kit ListRow + RowColumn)
export type SessionRowProps = { session: SessionSummary; workspace: string; style?: CSSProperties; "data-index"?: number }
export const SessionRow

// SessionFilters.tsx  (pattern: PageFilters.tsx)
export type SessionFiltersProps = { sessions: readonly SessionSummary[]; search: SessionsSearch; onSearchChange: (next: SessionsSearch) => void }
export const SessionFilters

// SessionList.tsx  (pattern: PageList.tsx virtualizer)
export type SessionListProps = { sessions: readonly SessionSummary[]; isLoading: boolean; error?: string; onRetry: () => void; workspace: string; search: SessionsSearch; query: string; onClearFilters: () => void }
export const SessionList

// SessionsPage.tsx  (pattern: HomePages.tsx; the story owns `search` until DEN-18 adds the route)
export type SessionsPageProps = { workspace: string; search: SessionsSearch; onSearchChange: (next: SessionsSearch) => void }
export function SessionsPage(props: SessionsPageProps): JSX.Element

// NewSessionPage.tsx
export type NewSessionPageProps = { workspace: string }
export function NewSessionPage(props: NewSessionPageProps): JSX.Element

// index.ts
export { NewSessionPage, parseSessionsSearch, SessionPage, SessionsPage }
```

## Changed

```tsx
// packages/kit/src/components/app/responsive.tsx
export type SplitViewProps = {
    main: ReactNode
    aside: ReactNode
    asideLabel: string
    asideFirstWhenStacked?: boolean
    asideSummary?: ReactNode
    storageKey: string
    asideForcedOpen?: boolean
    fillHeight?: boolean    // main keeps its own height and scroller at every width; stacked, the open aside scrolls above it
}

// packages/kit/src/components/app/answer-card.tsx
export type AnswerCardProps = { label: string; title: ReactNode; choices: readonly AnswerChoice[]; onChoose: (choiceId: string) => void; note?: ReactNode; disabled?: boolean; ref?: Ref<HTMLElement> }
```

When `fillHeight` is off, `SplitView` behaves as today, so `PageScreen.tsx`, `IssuePage.tsx` and
`EpicPage.tsx` do not change. When `fillHeight` is on (`responsive.tsx:76-78`):

- the outer element is `overflow-hidden` at every width, not `overflow-auto`;
- main is `flex min-h-0 flex-1 flex-col` at every width and has no `overflow-auto` (its child,
  the chat, scrolls);
- the stacked aside body is `max-h-[50cqh] overflow-auto`.

The Pages screen stories look the same before and after (Verification 4).

Stories and tests that pin the old behavior: `answer-card.stories.tsx:43-58` asserts `other`
("Other answer…"), so those stories go with the prop. `SessionHeader.stories.tsx`,
`UsagePanel.stories.tsx`, `UsageMeter.stories.tsx`, `Session.page.stories.tsx` and
`usage-format.test.ts` assert the struck design. Rewrite or delete them as the built-files table
says. No other signature changes.

## Acceptance criteria

### Screens and their states

Each state has a story. "Story" names the story that proves it.

**Status glyphs** (round 14 px SVG like `StatusIcon`, with the word beside it; `role="img"` with
the word):

| Status | From ACP (Phase B) | Glyph | Token |
|---|---|---|---|
| Idle | no prompt in flight | empty circle | `text-fg-secondary` |
| Running | `session/prompt` in flight | half-filled circle, pulse | `text-brand` + `motion-safe:animate-pulse` |
| Asking | `session/request_permission` open | filled circle with "?" | `text-status-started` (yellow) |
| Error | the prompt failed | filled circle with "!" | `text-error` |
| Closed | closed by the inactivity rule | filled circle with a bar | `text-status-canceled` |

A runner that is offline shows `Unplug` in `text-hue-orange-solid` and "laptop offline" after the
word.

This diagram shows what moves a session from one status to the next:

```mermaid
stateDiagram-v2
  state Open {
    [*] --> Running: first prompt
    Running --> Asking: agent asks approval
    Asking --> Running: member answers
    Running --> Idle: reply done or Stop
    Asking --> Idle: Stop
    Running --> Error: prompt fails
    Idle --> Running: new prompt
    Error --> Running: new prompt
  }
  Open --> Closed: N days without activity
```

**Sessions list** (`Blocks/Sessions/SessionList`, `Pages/Sessions/Sessions`):

| State | Shows | Story |
|---|---|---|
| loading | skeleton rows | SessionList Loading; page Loading |
| error | `ErrorState` "Could not load sessions. Try again." with Reload | SessionList LoadError; page LoadError |
| no sessions at all | `NewSessionComposer` under the heading "Start a session" | page Empty |
| Open (default) | rows of idle, running, asking and error sessions | SessionList Default; page Default |
| Asking tab | asking rows only | SessionList AskingTab |
| Closed tab | closed rows | SessionList ClosedTab |
| filter by project, agent, started by (popover) | matching rows | SessionList ByProject, ByAgent, ByStartedBy |
| no match | `EmptyState` "No sessions match" + "Clear filters" | SessionList NoMatch |
| row usage: cost / tokens / unknown | "$1.84" / "412k tokens" / nothing | SessionRow CostReported, TokensOnly, NothingKnown |
| row context: normal / ≥ 80 % / ≥ 95 % / unknown | ring + "31%" / orange / red / nothing | SessionRow ContextNormal, ContextWarning, ContextFull, NothingKnown |
| long title and names | truncated, no overflow | SessionList LongContent |
| dark, 375 | at 375, only the status, the title and the agent avatar | SessionList Dark, Mobile; page Dark, Mobile |
| filters popover closed / open / applied | | SessionFilters Closed, Open, Applied, Dark |

Row (`ListRow`, 40 px): status glyph · title · agent avatar · agent name (p2) · model and effort
(p3) · context ring + percent (p1) · usage text (p2). The p1-p3 marks are the priority at which a
column hides on narrow widths (`RowColumn`). No quotas, no counts.

**New session composer** (`Blocks/Sessions/NewSessionComposer`, `Pages/Sessions/NewSession`; it is
also the empty state of the list):

| State | Shows | Story |
|---|---|---|
| default | chips in this order: agent (the first with a runner), "Default model", "Default effort", "No project"; no runner chip (D22); hint "Runs in a temporary folder that is deleted when the session closes." | Default |
| project chosen | project chip with its mark; no temporary-folder hint | WithProject |
| pickers open | project and agent options, text only (agent names) | ProjectPickerOpen, AgentPickerOpen (SessionChips) |
| agent whose runner is offline | hint "<runner> is offline. The session starts when it is back."; model and effort chips disabled (the runner's options are known only while it is connected) | RunnerOffline |
| agent without runners | send disabled; hint "Codex has no runner. Start one with denrei-runner run." | NoRunner |
| no agents | composer disabled; hint "No agents yet. Add one in Settings → Agents." | NoAgents |
| attachments | image thumbnails and text file chips (name and size), each uploading, ready or failed (`Attachment`) | WithAttachments, AttachmentProblems |
| sending, failed | send disabled while sending; failure toast "Could not start the session. Try again."; the text stays | Sending, SendFailed |
| dark, 375 | | Dark, Mobile |

**Session page** (`Pages/Sessions/Session`): crumbs "Sessions" (a link to the list) › title;
the action Stop; `SplitView fillHeight` with `asideLabel` "Details", the aside first when stacked,
and a band summary of the status + context ring and percent.

| State | Story |
|---|---|
| loading, error, not found | Loading, LoadError, NotFound |
| running (Claude, full sidebar) | Default |
| asking | Asking |
| Codex (unknown tokens, cost and quotas) | Codex |
| inactive: the agent's runner is offline (D22; status kept, "Offline" marker on the Runner row, queued prompt, approval disabled, no Steps, no slash commands) | RunnerOffline |
| closed (no composer, "This session is closed.", New session) | Closed |
| dark, 375 (stacked band with summary) | Dark, Mobile |
| Stop, then "Stopping…" | Stop |
| 1280 with the details hidden (D21) | DetailsHidden |

**Chat** (`Blocks/Sessions/SessionChat`, `Blocks/Sessions/TimelineItems`, `Blocks/Sessions/ToolViews`):

| State | Shows | Story |
|---|---|---|
| just started, before the first event | prompt bubble, working row "Working for 3s" | SessionChat JustStarted |
| no event after 10 s | "No answer from Claude Code yet" | SessionChat NoAnswerYet |
| running | tool rows arriving, thinking, working row | SessionChat Running |
| idle | the last entry is a reply | SessionChat Idle |
| asking | the approval card is last | SessionChat Asking |
| error | the error row is last | SessionChat Error |
| closed | no working row | SessionChat Closed |
| runner offline | queued prompt "Not sent yet. <runner> is offline."; approval disabled with "<runner> is offline. Answer when it is back." | SessionChat RunnerOffline |
| prompts by several members | each bubble with its author | SessionChat ManyPeople |
| history capped | first row "Earlier activity is not shown." | SessionChat EarlierNotShown |
| 2000 entries | virtualized, stays at the bottom | SessionChat LongThread, PerfOpenTool |
| prompt / with attachments / queued | the bubble; image thumbnails beside text file chips with name and size ("console.log · 3.3 KB"); the note "Not sent yet. <runner> is offline." | TimelineItems Prompt, PromptWithAttachments, PromptQueued |
| reply (markdown, code) | | TimelineItems Reply |
| thinking (streaming) / thought | "Thinking…" / "Thought for 5s", opens to the text | TimelineItems Thinking, Thought |
| approval open / allowed / rejected / offline | | TimelineItems Approval, ApprovalAllowed, ApprovalRejected, ApprovalOffline |
| errors | four reasons | TimelineItems ErrorTurnFailed, ErrorAgentCrashed, ErrorUsageLimit, ErrorContextFull |
| model or effort change, stop | dividers | TimelineItems OptionsChange, Stop |
| tool kinds | read (code block with path), edit (diff), search, execute (terminal block), fetch, think, other | ToolViews Read, Edit, Search, Execute, Fetch, Think, Other |
| tool states | pending, running (spinner), failed (error color), truncated, no output, long output | ToolViews Pending, Running, Failed, Truncated, NoOutput, LongOutput |
| dark | | TimelineItems Dark, ToolViews Dark, SessionChat Dark, Mobile |

**Sidebar** (`Blocks/Sessions/SessionAside`; the groups are kit `PropGroup`, as in `PageAside.tsx`):

| State | Shows | Story |
|---|---|---|
| Claude, all reported | Properties (status, runner, issue, agent, model, effort), Context window, Quotas, This session, Cost, Steps | Claude |
| Codex | quotas "Codex has not reported its quotas."; tokens "–"; cost "–" | Codex |
| nothing reported yet | "Claude Code has not reported its context window yet."; quota sentence; tokens "–"; cost "–" | NothingReported |
| context ≥ 80 % / ≥ 95 % | orange bar / red bar + "Send /compact or start a new session." | ContextNearFull, ContextFull |
| quota near / status only / hit | orange "92% used" / "Near the limit" / red "Limit reached" + "Resets at 14:00" | QuotaNearLimit, QuotaStatusOnly, QuotaHit |
| runner offline (inactive, D22) | Runner row "ci-box-3" with the "Offline" marker; "As of 12m ago" under Quotas; no Steps group | RunnerOffline |
| closed, runner deleted (session-8, `runner: null`, D22) | no Runner row | ClosedRunnerDeleted |
| linked issue / none | issue row link "MOB-12 Login button…" / no row | WithIssue, Claude |
| Steps in progress / all done / none | entries with pending, in-progress and done glyphs / all done / no Steps group | StepsInProgress, StepsDone, Claude (no steps) |
| closed | status Closed, final values | Closed |
| long content | wraps, no overflow | LongContent |
| dark, 375 stacked band | band "Details", summary status + "31%" | Dark, Mobile |

**Composer** (`Components/Composer` in the kit; `Blocks/Sessions/SessionDock`):

| State | Shows | Story |
|---|---|---|
| default, chips, hint, disabled, long text | | Composer Default, WithChips, WithHint, Disabled, LongText |
| "/" with commands | text-only menu of `/name` + description; Enter or Tab inserts `/name ` | Composer SlashMenu |
| "/" with no match | "No matching command" | Composer SlashNoMatch |
| no commands | "/" types a slash, no menu | Composer Default |
| attachments | attach button, paste, image thumbnails and file chips | Composer WithAttachments |
| dictation listening / unsupported | mic pressed "Stop dictation" / no mic | Composer Dictating, NoDictation |
| dock idle / running / asking / inactive (runner offline, D22) | hints per AC 30-32; inactive has no Switch control and no slash menu | SessionDock Idle, Running, Asking, RunnerOffline |
| dock attachments too many, too large, type not allowed, upload failed | problems per AC 34 | SessionDock AttachmentProblems |
| dock closed | "This session is closed." + "New session" | SessionDock Closed |
| dark, 375, keystroke and slash menu budgets | | Composer Dark, Mobile, PerfKeystroke, PerfOpenSlashMenu; SessionDock Dark, Mobile |

### Sample data (`ui/src/test/session-samples.ts`)

It reuses `sampleProjects` and `sampleMembers` (`ui/src/test/sample-data.ts:26,52`). The agents
are **Claude Code** (its one runner `laptop`, online; models `opus-4.5` and `sonnet-4.5`; efforts
low, medium and high) and **Codex** (its one runner `ci-box-3`, offline, so its `RunnerChoice` has
empty `models` and `efforts`; its sessions use `gpt-5`). `sampleAgentChoices` also has an agent
**Builder** with no runner (`runner: null`).

| Id | Title | Agent · runner · model · effort | Status | Sample |
|---|---|---|---|---|
| session-1 | Login button does nothing on Safari | Claude Code · laptop · opus-4.5 · high | running | MOB-12 linked; long thread (prompts by two members, replies, thoughts, every tool kind, an approval allowed, a model change); context 84k of 272k; quotas 5-hour 61 %, Weekly 34 %; tokens 412k in, 38k out, 1.2M cached; $1.84; Steps 2 done, 1 in progress, 2 pending; prompt `s1-e19` has the attachments `{file_id: "file-1", name: "safari-15.png", mime: "image/png", size_bytes: 248_000}` and `{file_id: "file-2", name: "console.log", mime: "text/plain", size_bytes: 3_400}` |
| session-2 | Fix the token refresh race in the API client | Claude Code · laptop · opus-4.5 · high | asking | approval open "Run `just test` in the project folder?"; context 172k of 200k; 5-hour status only (warning) |
| session-3 | Summarize this week's payment failures | Codex · ci-box-3 · gpt-5 · medium | idle | no project; runner offline (inactive); a queued prompt; context only; `steps: []`, `commands: []` |
| session-4 | Plan the offline sync epic | Claude Code · laptop · opus-4.5 · high | error | usage-limit error, 5-hour hit, resets in 2 h |
| session-5 | Refactor the invoice PDF renderer | Codex · ci-box-3 · gpt-5 · high | error | context-full error, 272k of 272k |
| session-6 | Rename the onboarding checklist | Claude Code · laptop · sonnet-4.5 · medium | idle | started by the second member; $0.66 |
| session-7 | Webhook retries should back off exponentially | Codex · ci-box-3 · gpt-5 · high | closed | final values |
| session-8 | Try a faster image resizer for the avatar upload pipeline in the API service | Claude Code · no runner · sonnet-4.5 · low | closed | long title; nothing reported; `runner: null` (its runner was deleted) |

Exports: `sampleSessionSummaries`, `sampleSessionDetails`, `sampleAgentChoices`,
`longThread(count)` (2000 entries made from session-1's entries with suffixed ids), and
`sampleImageUrl`, a 1x1 PNG data URL for file links.

### Criteria

| # | Given / when | Then |
|---|---|---|
| 1 | the tree after Phase A | no file under `ui/src/routes` contains "sessions"; `ui/src/layouts/sidebar-nav.tsx` has no change; `ui/src/routeTree.gen.ts` has no `sessions` line |
| 2 | `Pages/Sessions/Sessions` Default | crumb "Sessions"; ghost button "New session" with `href` `/acme/sessions/new`; tablist "Session views" with the tabs "Open" (selected), "Asking" and "Closed", and no digits in any tab; sessions 1-6 listed, 7-8 not |
| 3 | click the tab "Asking" | `onSearchChange` gets `{status: "asking"}`; the story feeds it back; only session-2 is listed; the popover's Status select reads "Asking" |
| 4 | Filters → Project "MOB"; Agent "Codex"; Started by the second member | each time, only the matching rows; `onSearchChange` gets `{project: "MOB"}`, `{agent: <id>}`, `{started_by: <id>}` |
| 5 | search "safari" | only session-1; `onSearchChange` is not called |
| 6 | a filter with no match | "No sessions match"; "Clear filters" calls `onSearchChange({})` and empties the search field |
| 7 | session-1 row | glyph "Running", title, "Claude Code", "opus-4.5 · high", ring + "31%", "$1.84"; no "61%" or "5-hour" on any row |
| 8 | session-3 row | "Idle", no cost, no tokens text (Codex reports none), ring + percent of its context |
| 9 | session-8 row | no ring, no usage text |
| 10 | the list GET answers `[]` | heading "Start a session" and the composer with the placeholder "Describe a task for Claude Code…" |
| 11 | the list GET answers 500 | "Could not load sessions. Try again." and "Reload" |
| 12 | new-session composer default | chips in this order: "Agent: Claude Code", "Model: Default model", "Effort: Default effort", "Project: No project"; no button whose name starts with "Runner"; hint "Runs in a temporary folder that is deleted when the session closes." |
| 13 | open the agent chip | options "Claude Code", "Codex" and "Builder", text only; no icon in any option |
| 14 | choose Codex | hint "ci-box-3 is offline. The session starts when it is back."; the Model and Effort chips are disabled |
| 15 | choose Builder | send disabled; hint "Builder has no runner. Start one with denrei-runner run." |
| 16 | type "Fix the Safari login" and press Enter | `POST /api/workspaces/acme/sessions` with `{text: "Fix the Safari login", file_ids: [], project_id: null, agent_id, model: null, effort: null}` and no `runner_id`; then `historyRef.current.location.pathname` of `ScreenAt` is `/acme/sessions/<session_id>` |
| 17 | that POST answers 500 | toast "Could not start the session. Try again."; the text stays; the location does not change |
| 18 | `Pages/Sessions/Session` Default (session-1) | crumbs "Sessions" (link `href` `/acme/sessions`) › "Login button does nothing on Safari"; button "Stop"; aside "Details" with "Running", "laptop", "MOB-12", "Claude Code", "opus-4.5", "high" |
| 19 | session-1 sidebar | "Context window", "84k of 272k tokens"; "Quotas", "5-hour", "61% used", "Weekly", "34% used", a "Resets" line per window; "This session": "Tokens in" "412k", "Tokens out" "38k", "Cached in" "1.2M", "Working time" "14m 20s"; "Cost" "$1.84", "At API list prices."; "Steps" with 5 entries |
| 20 | session-2 | status "Asking" with the yellow glyph; the chat ends with "Waiting for approval", "Run `just test` in the project folder?", buttons "Allow once", "Always allow", "Reject"; key 1 while the card has focus → `POST …/approvals/<entry_id>` `{option_id: "allow_once"}` |
| 21 | session-2 sidebar | quota row "Near the limit", no percent; context bar orange, "172k of 200k tokens" |
| 22 | session-3 (inactive, D22) | status "Idle"; Runner row "ci-box-3" with "Offline"; prompt note "Not sent yet. ci-box-3 is offline."; no Steps group; typing "/" opens no menu; no "Switch agent" control anywhere; sidebar "Codex has not reported its quotas.", tokens "–", cost "–"; never "$0.00" |
| 23 | session-4 chat | "Usage limit reached. It resets at <resetTime>."; sidebar 5-hour "Limit reached", red |
| 24 | session-5 chat | "The context window is full. Send /compact or start a new session."; sidebar bar red |
| 25 | session-7 | no composer; "This session is closed." and a "New session" link with `href` `/acme/sessions/new`; no Stop |
| 26 | click Stop on session-1 | `POST …/stop`; the button changes to "Stopping…" until the status is no longer running |
| 27 | session-1 chat | bubbles show their author names (both members); an options divider "opus-4.5 high → sonnet-4.5 medium · <member>"; a thought row "Thought for 5s" |
| 28 | open a read, edit or execute tool row (click or Enter) | read: a code block titled with the path; edit: a diff with removed and added lines and the path; execute: a terminal block with the output; a truncated tool ends with "Output cut at 1 MiB." |
| 29 | a running chat with no event 10 s after its prompt | "No answer from Claude Code yet" |
| 30 | dock, session running | hint "Claude Code is working. Your message waits until it finishes." |
| 31 | dock, session asking | hint "Claude Code is waiting for approval above." |
| 32 | dock, session inactive (runner offline, D22) | hint "ci-box-3 is offline. Your message waits until it is back."; model and effort chips disabled; send stays enabled and `POST …/messages` is sent (the server queues the prompt) |
| 33 | dock: change the model chip to "sonnet-4.5" | `PATCH …/sessions/session-1` `{model: "sonnet-4.5", effort: "high"}` |
| 34 | attach a 21 MiB PNG; a 2 MiB `server.log`; a PDF; an 11th file; a file whose upload answers 500 | chip errors "Images up to 20 MiB." / "Text files up to 1 MiB." / "Only PNG, JPEG, GIF, WebP and text files." / "Up to 10 files per message." / "Could not upload this file. Remove it and try again."; send stays enabled for the text; failed chips are not sent |
| 35 | paste an image and attach `notes.md`, wait for the uploads, send | for each file `POST …/uploads`, the signed `PUT` and `POST …/files` (the image as `image/png`, `notes.md` as `text/plain`); then `POST …/messages` `{text, file_ids: [<image id>, <notes id>]}`; the chips show "notes.md" with its size |
| 36 | composer with commands, type "/" | the menu lists `/review` and the others, text only; "/rev" filters; Enter inserts "/review " and closes the menu; Escape closes it and keeps "/rev" |
| 37 | composer, dictation supported (stubbed) | button "Dictate" with the title "Dictate. Your browser may send the audio to its speech service."; when pressed, it reads "Stop dictation" and the recognized text is appended |
| 38 | dictation unsupported | no mic button |
| 39 | dictation blocked (stub error `not-allowed`) | toast "Microphone access is blocked." |
| 40 | 375 px session page | the aside collapses to the band "Details" with "Running" and "31%"; opening it shows the groups above the chat; the chat keeps its own scroller and the composer stays at the bottom |
| 41 | unit `usage-format.test.ts` | `tokens(840)` "840", `tokens(84_000)` "84k", `tokens(1_234_567)` "1.2M"; `costText(null)` "–", `costText(1.84)` "$1.84"; `rowUsageText` cost → "$1.84", tokens only → "412k tokens" (input + output), neither → ""; `contextLevel` 79/80/95 % → normal/warning/full; `quotaLevel({state: "hit"})` full |
| 42 | unit `sessions-search.test.ts` | `parseSessionsSearch({status: "bogus", project: 1})` → `{}`; `{status: "asking"}` kept; `filterSessions` Open keeps idle, running, asking, error; Asking keeps asking; Closed keeps closed; `project: "none"` keeps sessions without a project; the query matches titles without regard to case |
| 43 | unit `attachments.test.ts` | `attachmentProblem` for a 6 MiB PNG, a 2 MiB `server.log`, `application/pdf`, and count 10 → the first four strings of AC 34; a 1 MiB JPEG at count 3 → null; a 900 KiB `main.rs` with type `""` → null; `attachmentKind` of `main.ts` with type `video/mp2t` → `"text"`, of `a.pdf` → `null` |
| 44 | Perf stories | composer keystroke p95 ≤ `INTERACTION_BUDGET_MS`; slash menu and model picker open p95 ≤ `OVERLAY_BUDGET_MS`; opening a tool row in LongThread ≤ `INTERACTION_BUDGET_MS` (`packages/kit/src/test/perf.ts:3-4`) |
| 45 | every new or changed story | axe clean; play functions pass |
| 46 | whole suite | `just fmt`, `just verify` with zero warnings; `stories-coverage.test.ts` and `feature-boundaries.test.ts` pass |
| 47 | every screenshot (375, 1280, light, dark) | no number beside a heading, tab, filter, group or button, except the context, quota, token, time and cost figures above; menus text only |
| 48 | 1280 px session page, click "Hide Details" (D21) | the aside goes and the chat takes the width; the button reads "Show Details"; clicking it brings the aside back; the choice is stored under `storageKey` `session-aside` |
| 49 | session-1 chat, prompt `s1-e19` | an image thumbnail "safari-15.png" and a file chip "console.log" with "3.3 KB" beside it; the chip is not a link to the file contents |
| 50 | session-8 sidebar (closed, `runner: null`, D22) | no Runner row; status "Closed"; no "Offline" marker |

## Traps

These are mistakes that are easy to make in this plan.

1. **Story titles are necessary here** (`ui/src/stories-coverage.test.ts:97-102`), although the
   Storybook skill says to leave them out. Use the titles of the state tables.
2. **Page stories without a route.** Phase A adds no route (D17). `stories-coverage.test.ts:84-94`
   checks only that each route file under `ui/src/routes` has a page story that imports its
   `Route`. A page story with no route passes it. The test at `:67-82` still applies: a story in
   `ui/src/features/sessions` must import each exported page (`SessionsPage`, `NewSessionPage`,
   `SessionPage`). So each page story imports its page and renders it inside `ScreenAt`. Do not
   use `AppAt` for session pages: it needs a route in `routeTree.gen.ts`.
3. **Kit code has no Denrei words and imports nothing from the app** (`feature-boundaries.test.ts`).
   `Composer`, `AnswerCard` and `SplitView` take all copy as props. The dictation tooltip is kit
   copy with no product word.
4. **Registry files keep their generated code.** Change only the import paths. Trace's
   description and pending title fail the axe contrast check, so callers pass the className
   overrides that `timeline-items.tsx` already uses (`lineClass`, `detailClass`). Do the same
   for any registry piece that fails.
5. **`SplitView` stacked mode scrolls the whole column** (`responsive.tsx:76-78`). A chat inside
   it loses its scroller, and the virtualizer then renders every row. Use `fillHeight`. Never
   copy `SplitView` into the feature.
6. **The chat virtualizer measures rows again when they grow.** Keep `measureElement`, `onChange`
   and the at-bottom ref of `SessionChat.tsx:47-72`. An opened tool row grows, so the set of open
   rows lives in `SessionChat`, keyed by `entry_id`, and rows are `memo`.
7. **Tool output is hostile text.** Show it as text in `CodeBlock` or a `<pre>`. Never send it
   through `RichTextView` or HTML. Only agent replies are markdown. Highlight only up to
   `HIGHLIGHT_MAX_BYTES` (64 KiB); longer output shows as plain text inside a `max-h-80` scroller.
8. **`ago()` is for past times only** (`ui/src/lib/dates.ts:19`). Reset times use `resetTime`
   (`usage-format.ts`).
9. **Unknown is not zero.** Null tokens or cost show "–". Null context or quotas show the sentence
   that names the agent. `0` is a real value.
10. **Sample data never ships.** It lives in `ui/src/test/`. No file under `features/` imports
    `@/test/*`.
11. **The Open tab is the default.** When `status` is not there, the tab is Open, so the tab array
    has no "All" entry, by D1. The skill `list-filters` asks for "All", but the user's decision
    wins.
12. **No typed links to session paths.** A typed `to="/$workspace/sessions"` does not compile,
    because the route does not exist. Use `href` from `session-paths.ts` (New). Links to routes
    that exist, such as `/$workspace/issue/$key`, stay typed.
13. **`webkitSpeechRecognition` has a prefix in Chrome and does not exist in Firefox.**
    `useDictation` checks for it once. Stories stub the constructor on `window` in `beforeEach`.
14. **Paste takes only `clipboardData.files`.** Each pasted file goes through `attachmentKind` like
    an attached one. A text paste keeps the default behavior.
15. **"Stopping…" is local state** in `SessionHeader`. It clears when `session.status` changes.
    There is no timer and no Force stop.
16. **Kit `Pill` has three tones** (`pills.tsx:5`). The glyph carries the status color.
17. **The browser type of a source file is not reliable.** Chrome reports `.ts` as `video/mp2t`,
    and `.rs` or `.toml` as an empty type. `attachmentKind` checks the extension too. Never trust
    `file.type` alone.
18. **Text file contents are hostile.** Phase A never reads them: the chat shows only the name and
    size. Phase B passes them to the agent as text and never renders them as HTML.

## Assumptions

| # | Assumption | Check | If false |
|---|---|---|---|
| 1 | `just ui-add message bubble attachment code-block` writes base-nova files into `packages/kit/src/{components/ui,hooks,lib}` that need only import-path edits, and `shiki` resolves from the kit | slice 0: `git diff --stat packages/kit`, `just ui-typecheck` | stop and report |
| 2 | Base UI `Collapsible` unmounts a closed panel (no `keepMounted`), so closed tool rows cost nothing | slice 4a: read `packages/kit/src/components/ui/collapsible.tsx`, LongThread DOM count | mount the body only when open in `ToolRow` |
| 3 | `RichTextView` renders markdown without the editor loaded | already used by `timeline-items.tsx:118`; slice 4b screenshot | stop and report |
| 4 | the issue `StatusIcon` shapes are easy to read at 14 px for five session statuses | slice 2 screenshots | stop and report with screenshots |
| 5 | Claude's `utilization` is a 0-1 fraction; codex-acp sends no title | Phase B task DEN-13 live run | Phase B converts; D19 covers titles |
| 7 | codex-acp advertises `promptCapabilities.embeddedContext`, so it takes ACP `resource` blocks for text files (Claude Code: `acp-agent.js:609`, read) | DEN-13: read `codex_agent.rs` near `.image(true)` (`:453`), then a live run | stop and report; the user decides how Codex gets text files |
| 6 | router `Link href` and `navigate({ href })` move inside the memory router of `ScreenAt` without a full page load | slice 3: a `ScreenAt` smoke story clicks a `Link href` and reads `historyRef.current.location` | stop and report |

## Reusability

| Need | Reused |
|---|---|
| list page shell | `ProjectHeader` (`ui/src/features/projects/ProjectHeader.tsx:9`), kit `Toolbar` (`chrome.tsx`), `ResponsiveTabs`, `CollapsibleLabel` (`responsive.tsx:107-143`), `SearchField`, `OptionsPopover` + `OptionRow`, `OptionSelect` (`settings/select.tsx:13-23`), as in `HomePages.tsx:57-96` and `PageFilters.tsx` |
| list rows | kit `ListRow`, `List` (`list.tsx:80-155`), `RowColumn` (`responsive.tsx:11-35`), the virtualizer as in `PageList.tsx:176` |
| empty, error, not found | `EmptyState` (`chrome.tsx:10`), `ErrorState`, `NotFoundState` (`route-states.tsx:56,75`) |
| sidebar | `SplitView` (`responsive.tsx:55-105`, extended), `PropGroup`, `PropRow` (`properties.tsx`, as in `PageAside.tsx:19-71`) |
| status glyph shapes | `StatusIcon` (`issue-icons.tsx:25-76`), ported, not imported (it is internal to another feature) |
| bars and rings | `ProgressBar`, `ProgressRing` with `tone` (built) |
| chips and pickers | `Chip` (`pills.tsx:52`), `PersonPicker`, `PickerPopover`, `PickerList` (kit pickers), as in `SessionChips.tsx` today |
| approval | `AnswerCard` (built) |
| tool lines, reasoning, steps, dividers | `Trace`, `Marker` (built) + `CodeBlock` (registry) |
| messages | `Message`, `Bubble`, `Attachment` (registry), `RichTextView` (`@denrei/editor`) |
| composer field | kit `InputGroup`, `InputGroupTextarea`, `InputGroupAddon`, `InputGroupButton` (`packages/kit/src/components/ui/input-group.tsx`), `Command` (`command.tsx`) for the slash menu |
| uploads and thumbnails | `useFileTransfer` → `upload`, `resolveFile` (`ui/src/lib/uploads.ts:15-50`); image types from `UPLOAD_TYPES` (`src/actions/files.rs:27-31`) |
| file sizes on chips | `formatBytes` (`packages/kit/src/lib/format.ts:4`) |
| query hooks | `useQuery`, `api`, `workspaceQueryKey` (as in `sessions-data.ts` today) |
| times | `ago`, `duration` (`ui/src/lib/dates.ts`) |
| page mount, settle, perf | `PanelFrame`, `settled`, `screen` (`ui/src/test/screen-story.tsx:15-86`) and the new `ScreenAt`; `StoryRouter` (`ui/.storybook/preview.tsx:25-35`) as its pattern; `p95ToFrameReady`, budgets (`packages/kit/src/test/perf.ts`) |

| Prototype file | Our target | Verdict |
|---|---|---|
| `features/agents/rows.tsx:217-263` `SessionRow` | `SessionRow.tsx` | port on kit `ListRow`; trigger, duration and the "Needs input" pill struck (D1 row spec) |
| `features/agents/parts.tsx:369-393` `SessionStateIcon` | `session-status.tsx` | compose again with the issue glyph shapes |
| `features/agents/SessionView.tsx:295-535` | `SessionChat.tsx`, `SessionDock.tsx` | port (done; rework) |
| `features/agents/thread.tsx:111-327` | `timeline-items.tsx`, `tool-views.tsx` | port by entry kind |
| `features/agents/thread.tsx:360-394` `PlanChecklist` | `SessionAside.tsx` Steps | port as the shadcn Plan pattern (Trace), no "2/5" tally, no click-to-jump |
| `features/agents/thread.tsx:449-503`, `assistant/Composer.tsx:94-153` | kit `Composer` | port (done; rework) |
| `features/assistant/ModelChooser.tsx:37-136` | `SessionChips.tsx` | port as single chips |

New code with no prototype source: the file attachment flow, the slash menu,
dictation, the tool views for each kind, the context and quota groups of the sidebar (shadcn
patterns built from kit pieces), `session-paths.ts` and `ScreenAt`.

## Security

- **Untrusted input (all from agents, through Phase B):** replies are markdown through
  `RichTextView` (no HTML, `SAFE_LINK` only, `packages/denrei-editor/src/syntax.ts:7`). Tool
  titles, outputs, diffs and paths, approval titles and option names, session steps, command
  names and descriptions, and session titles are plain text only (Trap 7). Numbers are
  formatted. They are never put into markup.
- **Attachments:** images only of `IMAGE_TYPES` up to `MAX_IMAGE_BYTES`; text files only by
  `attachmentKind` up to `MAX_TEXT_FILE_BYTES`; at most `MAX_ATTACHMENTS_PER_MESSAGE`. The browser
  checks them (AC 34), and the server checks them again in Phase B. Thumbnails are `<img>`
  elements from signed file links, never inline HTML. File names show as plain text (Trap 18).
- **Dictation:** Chrome sends the audio to its vendor's speech service. The tooltip of the mic
  says so (AC 37). The hook never runs without a click.
- **No new network surface in Phase A:** MSW answers every endpoint, and no route or link reaches
  the app (D17, AC 1).
- **No secrets** in sample data.

## Performance

- **List:** virtualized as in `PageList`. The filters run in one `useMemo` over at most
  `MAX_LISTED_SESSIONS` rows (500, Phase B). Search goes through `useDeferredValue`.
- **Chat:** virtualized. Tool bodies mount when they open (Assumption 2). Highlighting has a
  limit (Trap 7). Rows are `memo` and keyed by `entry_id`. The clock of the working row ticks
  once a second, and only while the session runs.
- **Composer:** the text is in local state. A keystroke renders the composer again and nothing
  else. The slash menu filters a memoized list (PerfKeystroke, PerfOpenSlashMenu).
- **Sidebar:** the groups are `memo`. A change to the steps or the usage renders only the aside
  again.
- The Perf stories (AC 44) are evidence on this machine only: overlay Perf stories of existing
  kit pieces fail here too (Decisions D-perf).

## Verification

| # | Kind | Command | Output | Passes when |
|---|---|---|---|---|
| 1 | gating | `just fmt` then `just verify` | console | zero warnings; AC 41-43 and 46 are in the run |
| 2 | gating | `just ui-test` | console | play functions and axe pass (AC 45) |
| 3 | gating | `sessions-search.test.ts` on `301ba88`, and `attachments.test.ts` on `045bacc` | console | they fail because the modules are missing (the right reason) |
| 4 | gating | `brr` screenshots per `port-component` §4: every story in the state tables at 375 and 1280, light and dark | scratchpad PNGs, described in the report | nothing is clipped; the stacked band fits 375; the Pages screen stories look as on `301ba88`; AC 40, 47 |
| 5 | gating (hidden from workers) | the orchestrator uses only the keyboard on `Pages/Sessions/Sessions` and `Pages/Sessions/Session`: tabs with arrows, the Filters popover, a row by Enter; in the chat, Enter opens a tool row, digit 1 answers the approval, "/" + Enter inserts a command, Enter sends | bead notes | every step works without a mouse |
| 6 | gating | fidelity read of each ported file against its prototype lines, and of the four shadcn patterns against their docs | review notes | no prop, branch or helper that nothing calls |
| 7 | gating | `git status ui/src/routes ui/src/layouts` and `rg -n sessions ui/src/routeTree.gen.ts` | console | AC 1: only the deleted `sessions.$session_id.tsx`; no `sessions` line |
| 8 | evidence | Perf stories (AC 44) beside the kit `DatePicker` Perf story in the same run | console | recorded |
| 9 | evidence | skill `ui-review`: a Storybook review of every Sessions story | review link | the user has the link (gate, DEN-11) |

## Workers

Each worker gets its own row, the brief headings below and the Contract. A worker does not get the
whole plan. Sonnet builds every slice. Slice 0 belongs to the lead (haiku).

A slice is one worker's share of the work. A wave is a set of slices that run at the same time.
The Issue column names the DEN issue that each slice delivers; the first key is the one to cite.

**Hard constraints (first and last in every brief):** port from the named prototype lines and
shadcn patterns; library first; no counters, tally badges or summaries; menus and selects text
only; no comments unless the code cannot show the fact; a title on every story; typed
`<Name>Props`; container queries, not viewport variants; tokens only; no route and no sidebar link
(D17); edit only and run no gate commands; touch only your files; stop on any contradiction with
this plan.

| Slice | Issue | Owner | Files owned | ACs | Depends on | Size |
|---|---|---|---|---|---|---|
| 0 | DEN-1 | lead (haiku) | `GLOSSARY.md`, `FEATURES.md`, `docs/spec/agents-and-delegation.md`, `docs/ui/design/color-and-theming.md`; `just ui-add message bubble attachment code-block` and their four stories; `packages/kit/package.json`, `pnpm-lock.yaml`; `PrimitivesOverview.mdx` | Assumption 1 | plan approved | ~120 + registry files |
| 1 | DEN-9, DEN-6, DEN-8 | sonnet | kit `composer.tsx` + stories (incl. PerfKeystroke, PerfOpenSlashMenu), `lib/use-dictation.ts`, `answer-card.tsx` + stories, `responsive.tsx` + `responsive.stories.tsx` (a `FillHeight` story at 375 and 1280), `ComponentsOverview.mdx` | 36-39 | 0 | ~380 |
| 2 | DEN-1, DEN-2, DEN-7 | sonnet | `sessions-data.ts`, `sessions-search.ts` + test, `session-paths.ts`, `usage-format.ts` + test, `session-status.tsx` + `SessionStatus.stories.tsx` | 41, 42 | 0 | ~330 |
| 2b | DEN-9 | sonnet | the contract change in `sessions-data.ts` (New, "Change to the built contract"), its follow-ups in `ui/src/test/session-samples.ts` and `timeline-items.tsx`, `use-attachments.ts` + `attachments.test.ts` | 34 (problem strings), 43 | 2, 3 | ~220 |
| 3 | DEN-2 | sonnet | `ui/src/test/session-samples.ts`, `ui/src/test/session-handlers.ts` (MSW handlers for every endpoint under New: `mockSessions(list)`, `mockSession(detail)`, `mockAgentChoices()`, `mockUploads()`), `ScreenAt` in `ui/src/test/screen-story.tsx` | data for all; Assumption 6 | 2 | ~470, data exempt from the cap (D-size) |
| 4a | DEN-5 | sonnet | `tool-views.tsx` + `ToolViews.stories.tsx` | 28 | 2, 3 | ~300 |
| 5 | DEN-7 | sonnet | `SessionAside.tsx` (`git mv UsagePanel.tsx`) + `SessionAside.stories.tsx`; delete `UsagePanel.stories.tsx`, `UsageMeter.tsx`, `UsageMeter.stories.tsx` | 19, 21 | 2, 3 | ~330 |
| 6a | DEN-3 | sonnet | `SessionChips.tsx` + stories (incl. PerfOpenModelPicker), `NewSessionComposer.tsx` + stories | 12-15, 17 | 1, 2b | ~300 |
| 8a | DEN-2, DEN-10 | sonnet | `SessionRow.tsx` + stories, `SessionFilters.tsx` + stories, `SessionList.tsx` + stories | 3-9, 11 | 2, 3 | ~380 |
| 4b | DEN-4, DEN-6 | sonnet | `timeline-items.tsx` + `TimelineItems.stories.tsx` | 20, 27, 49 | 2b, 4a | ~340 |
| 6b | DEN-9, DEN-10 | sonnet | `SessionDock.tsx` + stories | 25, 30-35 | 1, 6a | ~200 |
| 4c | DEN-4 | sonnet | `SessionChat.tsx` + stories (incl. PerfOpenTool) | 29 | 4b | ~200 |
| 7 | DEN-8, DEN-7, DEN-10 | sonnet | `SessionHeader.tsx` + stories, `SessionPage.tsx`, `Session.page.stories.tsx` (on `ScreenAt`); `git rm ui/src/routes/$workspace/sessions.$session_id.tsx` | 18, 22-24, 26, 40, 48 | 4c, 5, 6b | ~300 |
| 8b | DEN-2, DEN-3 | sonnet | `SessionsPage.tsx`, `Sessions.page.stories.tsx`, `NewSessionPage.tsx`, `NewSession.page.stories.tsx` (both on `ScreenAt`), `index.ts`, `BlocksOverview.mdx`, `PagesOverview.mdx` | 2, 10, 16 | 6a, 7, 8a | ~300 |
| gates | DEN-11 | orchestrator | `routeTree.gen.ts` (regenerated by `just ui-dev` after slice 7 deletes the route) | 1, 44-47 | 8b | n/a |

The DEN issues the other way round: DEN-1 status glyph (slices 0, 2; built in `045bacc`); DEN-2 Sessions list (2, 3,
8a, 8b); DEN-3 new-session composer (6a, 8b); DEN-4 prompts with their attachments, replies and thoughts (4b, 4c); DEN-5
tool calls (4a); DEN-6 approvals and errors (1, 4b); DEN-7 sidebar, with the hide and show button of D21 (2, 5); DEN-8 session page and
Stop (1, 7); DEN-9 composer with slash commands, dictation and file attachments (1, 2b, 6b); DEN-10 closed
sessions (6b, 7, 8a); DEN-11 user review (gates, Manual list 1).

D22 rework (one runner per agent, inactive sessions): DEN-3 takes AC 12-14 and 16 (chips, no
runner chip, `NewSessionInput` without `runner_id`); DEN-2 takes the sample changes (no `studio`,
session-8 `runner: null`, session-3 `steps` and `commands` empty); DEN-7 takes the Runner row and
AC 22 and 50; DEN-9 takes AC 32. No new issue: each state belongs to a screen that already has
one. The slice files and owners do not change.

Waves: {0} → {1, 2} → {3} → {2b, 4a, 5, 8a} → {4b, 6a} → {4c, 6b} → {7} → {8b} → gates. The slices in
a wave own different files. The gates run after the last wave: from slice 2 to slice 7, the old
session files do not compile against the new contract (accepted, D-size). Between waves, the
orchestrator reads each report and its screenshots.

Each brief has these headings:

- **Objective:** its rows of the state tables and its DEN issue.
- **Files owned.**
- **Steps:** read the cited prototype lines, kit files and shadcn doc; write the New and Changed
  signatures; write the stories that the state tables name; check each AC literal against the
  code.
- **ACs delivered.**
- **Stop and report when:** a cited signature is different, a file is missing, an assumption is
  false, or the slice goes past ~400 lines.
- **Report back:** the files, each AC → the code that answers it, the deviations, and the four
  screenshots per story with what each one showed.
- **Out of scope:** the files of other slices, and "Not in this step".
- **Size:** the row.

**Orchestrator:** slice 0; all gates (Verification 1-7); a corrective worker for any gap; staging
of tests and stories after each report; the `ui-review` link (Verification 9). Hidden check:
Verification 5.

**Contract between workers:** the types, constants and hooks of `sessions-data.ts`,
`sessions-search.ts`, `session-paths.ts`, `usage-format.ts` and `use-attachments.ts` (New);
the sample ids and exports of the sample table; every copy string in the state tables and the AC
table; the MSW endpoint paths under New; `ScreenAt`; `SplitView.fillHeight` and the `Composer`
props.

## Manual list

1. Do: open the `ui-review` link. Walk through Pages/Sessions/Sessions, NewSession and Session,
   and Blocks/Sessions/SessionAside and ToolViews, in both themes at 375 and 1280. Expect: the
   user approves the screens, the Phase B tables and the protocol changes, or lists changes. Fails
   if: any state is not clear (the states-first gate: no Phase B work before approval).

## Not in this step

Phase A ends at the gate. D14 puts these out of scope: MCP tools for the agent other than
`rename_session` (D19, Phase B), git, worktrees, commits, Diff/Plan/Preview tabs, agent switching
and handoff (D22 keeps both out), and deleting sessions. D17 keeps these out of Phase A: the app routes, the "Sessions" sidebar
link and a dev deploy of session pages (all in DEN-18).

This rewrite struck what D-struck and D-meter list, handoff dividers, and three things nobody
asked for: a "New session" prefilled from a closed session, the "Go to sessions" command, and the
sessions block on the issue page.

### Phase B outline (after the gate; its own sliced plan)

Issues: DEN-12 tables, DEN-13 runner forwarding, DEN-14 storage and the close sweep, DEN-15 API,
live updates and `rename_session`, DEN-16 file attachments, DEN-17 delegation, DEN-18 routes, the
sidebar link and the live test with real agents.

#### Tables (DEN-12; approved 2026-12-10 with the D22 rows; this replaces the approved `agent_sessions` of `runner-protocol.md`)

```text
agent_sessions                                    -- replaces runner-protocol.md's approved shape
  id uuid pk                                      -- v7; the session_id on the wire
  workspace_id uuid not null → workspaces on delete cascade
  agent_id uuid not null → users on delete cascade           -- its one runner runs the session (D22)
  project_id uuid null → projects on delete cascade          -- null = temporary folder (D7)
  issue_id uuid null → issues on delete set null             -- delegation only (D3)
  started_by_id uuid not null → users                        -- "Started by" filter (D1)
  title text not null check (char_length(title) between 1 and 256)
  status text not null check (status in ('idle','running','asking','error','closed'))
  error_reason text null check (error_reason in ('turn_failed','agent_crashed','usage_limit','context_full'))
  model text null check (char_length(model) between 1 and 100)
  effort text null check (char_length(effort) between 1 and 100)
  context_used_tokens bigint null, context_window_tokens bigint null
  input_tokens bigint null, output_tokens bigint null, cache_read_tokens bigint null   -- null = not reported
  active_ms bigint not null default 0
  cost_micro_usd bigint null
  last_activity_at timestamptz not null
  started_at timestamptz not null
  closed_at timestamptz null
  check ((status = 'closed') = (closed_at is not null))
  index (workspace_id, last_activity_at desc)               -- the list
  index (last_activity_at) where closed_at is null          -- the close sweep
  index (agent_id) where closed_at is null                  -- D22: hello reply, queued prompts, delete_runner
  index (issue_id) where issue_id is not null
  -- D22: no runner_id (the runner is the agent's one runner); no steps, no commands (live from the runner)

session_entries                                   -- new; the chat, stored in full (D11)
  id uuid pk                                      -- v7; orders the chat
  workspace_id uuid not null → workspaces on delete cascade
  session_id uuid not null → agent_sessions on delete cascade
  kind text not null check (kind in ('prompt','reply','thought','tool','approval','error','options','stop'))
  author_id uuid null → users                     -- prompt, approval answer, options, stop
  acp_id text null check (char_length(acp_id) <= 200)       -- tool call id; finds the row on tool_call_update
  body jsonb not null check (pg_column_size(body) <= 1100000)   -- the SessionEntry body; 1 MiB output cap + marker
  is_queued boolean not null default false        -- a prompt not yet sent to an offline runner
  created_at timestamptz not null
  updated_at timestamptz not null
  unique (session_id, acp_id) where acp_id is not null
  index (session_id, id)
  index (session_id) where is_queued

files
  + session_entry_id uuid null → session_entries on delete set null   -- prompt attachments, as files.page_id
  + index (session_entry_id) where session_entry_id is not null

runners
  + quotas jsonb null check (pg_column_size(quotas) <= 8192)   -- the agent's account on that runner (D3)
  + quotas_reported_at timestamptz null
  - unique (workspace_id, user_id, name)                       -- D22: runner-protocol N2, applied
  + unique (workspace_id, user_id)                             -- D22: one runner per agent; the name may repeat across agents

workspaces
  + session_close_days smallint not null default 3 check (session_close_days between 1 and 90)   -- D5, D16; any member sets 1, 3, 7, 14 or 30
```

Not stored: transcripts on the runner (the database holds the chat), diffs, worktrees, branches,
`asking_comment_id` (approvals live in the chat), a cost source (only Claude reports cost,
always at list prices), the session's runner (D22: it is the agent's one runner), and the steps
and slash commands (D22: the server keeps the latest in memory, see P-3). The `runners` key swap
is runner-protocol's N2 as approved on 2026-12-08, with its migration (keep each agent's newest
row, then swap the key; migration 000023 has the old key at line 15).

#### Runner forwarding (DEN-13; P-1 to P-8, the resend after hello and the D22 parts approved 2026-12-10)

- **Runner and agent, 1:1 (D22).** No message changes. The runner stays as runner-protocol
  approved it: one process, one OAuth token of client `denrei-runner` bound to one agent, one
  socket, one supervisor. A runner serves only its agent, and each agent has exactly one runner;
  a second agent needs a second runner process. The approved one-runner-per-agent rules hold: the
  consent and device screens refuse an agent that already has a runner, `issue_connection` checks
  again, `RunnerKey` has no `name`, N2 holds the key in the database. A `session/*` message on a
  socket is accepted only for a session whose `agent_id` is that socket's agent. GLOSSARY
  "Runner" takes the text of runner-protocol's task 1.1 as it is.

- **P-1 `session/open`** `{session_id, project_key?, text, files: [{url, mime, name}], model?, effort?}`:
  `issue_key` and `repo_url` go. Without `project_key`, the runner uses
  `<workspace>/.denrei/tmp/<session_id>/`. With it, the runner uses `<workspace>/<PROJECT_KEY>/` as
  it is. It creates the folder empty when it is missing. No clone, no worktree.
- **P-2 `session/send`** `{session_id, text, files: [{url, mime, name}]}` (D20): the server sends
  signed file URLs that are valid for 10 minutes, at most `MAX_ATTACHMENTS_PER_MESSAGE`. The runner
  downloads each one. An `IMAGE_TYPES` mime up to `MAX_IMAGE_BYTES` becomes an ACP image block.
  `text/plain` up to `MAX_TEXT_FILE_BYTES` and valid UTF-8 becomes an ACP `resource` block
  `{uri: "file:///<name>", mimeType: "text/plain", text}`. Anything else gets `-32602`. The runner
  sends a `resource` block only to an agent that advertises `promptCapabilities.embeddedContext`
  (Assumption 7).
- **P-3 `session/progress`** `{session_id, seq, update}`: the runner always sends it (there is no
  subscribe). Kinds: `agent_message_chunk`, `agent_thought_chunk`, `tool_call`, `tool_call_update`,
  `plan`, `available_commands_update`, `session_info_update` (title only). The runner still drops
  `_meta`. It advertises no `terminal_output`, so command output arrives as text (see the Phase 1
  table). For each tool call, the runner keeps at most 1 MiB of content and then appends "Output
  cut at 1 MiB.". `MAX_UPDATE_BYTES` becomes 1.1 MiB and `MAX_MESSAGE_BYTES` 2 MiB. The server
  does not store `plan` and `available_commands_update` (decision of 2026-12-10). It keeps the
  latest of each per open session in memory, on the connection's `RunnerRegistry` handle, at most
  64 KiB each (a larger one is dropped and logged). The memory goes when the connection
  unregisters, so a session of an offline runner shows no Steps and no slash commands.
- **P-4 delivery after a dropped connection:** the runner journals the updates of each session on
  disk until the server acknowledges them. The reply to `runner/hello` becomes
  `{sessions: [{session_id, last_seq}]}` (the open sessions of the socket's agent), and the runner
  sends again everything after `last_seq`. The server ignores a repeated `(session_id, seq)`.
  - **Resend after hello (approved 2026-12-10):** after the journal, for each listed session the
    runner sends two new `session/progress` updates with the next `seq`: the current `plan` and the
    current `available_commands_update` (an empty list when it has none).
  - **D22, native session gone:** the session closes when the agent's own session cannot come
    back. This covers a listed session that the runner does not hold (a new machine or a lost
    journal), and a resume where ACP `session/resume` and `session/load` both fail or the agent
    advertises neither. The runner then sends `session/state closed` (P-7), and the server closes
    the session as the sweep does (status `closed`, `closed_at`, queued prompts stay unsent). The
    transcript is not sent to the agent again. This is runner-protocol flow 17 ("ended runner
    restarted") with the new state names; it applies after a hello and after an idle stop (flow 6).
- **P-5 `runner/quota`** `{limits: [{name, used_percent: number | null, state: ok|warning|hit, resets_at}]}`:
  no longer postponed. The runner reads Claude's `_claude/rateLimit` meta. It sends one snapshot
  for each change and one after hello.
- **P-6 `session/set_options`** `{session_id, model?, effort?}` → `{}` (ACP `session/set_config_option`).
- **P-7 `session/state`** states `idle | running | asking | error | closed`. `error` carries one of
  the four reasons. `usage` gets `context: {used, size}` from `usage_update`, and its tokens become
  optional (Codex reports none).
- **P-8 struck methods:** `session/subscribe`, `session/unsubscribe`, `session/diff`.
- Kept: `runner/hello`, `runner/state`, `session/ask` (members now answer it in the chat),
  `session/stop`, `session/end` (the close sweep sends it; the runner deletes a temporary folder).

#### Attachments (DEN-16; D20)

- `UPLOAD_TYPES` (`src/actions/files.rs:27-33`) allows only images and video today. DEN-16 adds
  one row, `("text/plain", "txt", TEXT_LIMIT_BYTES)` with `TEXT_LIMIT_BYTES` = 1 MiB. The
  browser uploads every text file as `text/plain` (`useAttachments`), and `files` keeps the
  original name.
- `POST …/sessions` and `POST …/sessions/{session_id}/messages` check the rules again: at most
  `MAX_ATTACHMENTS_PER_MESSAGE` file ids, each a file of this workspace, an image up to
  `MAX_IMAGE_BYTES` or `text/plain` up to `MAX_TEXT_FILE_BYTES`. Else `422`.
- `files.session_entry_id` links each file to its prompt entry. The detail view returns each one
  as an `AttachmentRef`.
- The runner gets the files through P-1 and P-2 (DEN-13). The protocol change needs the user's
  approval first.

#### Session naming (DEN-15; D19)

The server gives the agent one MCP tool, `rename_session {session_id, title}` (title 1-256
characters, plain text). The session prompt tells the agent to call it at the start and when the
topic changes. Until the first call, the title is the first line of the first prompt. This works
the same for Claude Code and Codex. A `session_info_update` title from Claude also renames the
session.

#### Live updates (DEN-15)

Every write records hub changes, as today (`src/hub.rs:195` `load` returns the view for each
model). The models are `agent_sessions` (a `SessionSummary` view, for the list and the sidebar)
and `session_entries` (one `SessionEntry`). The browser registers both in `ui/src/lib/live`. Entry
deltas patch the detail query, and summary deltas patch the list. Steps and slash commands are
not rows (D22): a `plan` or `available_commands_update` records a change of the model
`session_live` with the session id, and `load` in `src/hub.rs` answers it from the registry
memory as `{steps, commands}`, which patches the detail query. A running session writes at
most 4 entry updates per second (the runner merges updates for 250 ms). Limit: a delta carries
the whole entry, so a long reply goes out again on each chunk. If measurements show this, the
watch frames under "Later" in runner-protocol are the upgrade.

#### API (DEN-15; what the MSW handlers stand in for)

| Method and path | Who | Result |
|---|---|---|
| `GET /api/workspaces/{slug}/sessions` | active member | `SessionSummary[]`, newest activity first, at most `MAX_LISTED_SESSIONS` (500) |
| `POST /api/workspaces/{slug}/sessions` | active member, write | `NewSessionInput` → `201 {session_id}`; `422` unknown agent, agent without a runner, bad model or effort, bad attachments |
| `GET …/sessions/{session_id}` | active member | `SessionDetail` with the newest `MAX_LOADED_ENTRIES` (2000) entries and `has_earlier`; `404` other workspace |
| `POST …/sessions/{session_id}/messages` | active member, write | `SendInput` → `202`; queued when the runner is offline; `409` closed |
| `PATCH …/sessions/{session_id}` | active member, write | `SessionOptions` → `200`, writes an options entry; `409` closed |
| `POST …/sessions/{session_id}/approvals/{entry_id}` | active member, write | `{option_id}` → `200`; `409` answered or runner offline; `422` unknown option |
| `POST …/sessions/{session_id}/stop` | active member, write | `202`; `409` not running or asking |
| `GET /api/workspaces/{slug}/agent-choices` | active member | `AgentChoice[]`: each agent with its one runner or `null` (D22); `models` and `efforts` from that runner's `runner/options` while it is connected, else empty |
| `PATCH /api/workspaces/{slug}` | active member, write (D16) | `session_close_days` (Settings → Workspace: "Close inactive sessions after" 1, 3, 7, 14 or 30 days; default 3) |

Handlers go in `src/http/handlers/agent_sessions.rs`. `src/http/handlers/sessions.rs` is for login
sessions, and the framework owns the `sessions` table.

#### Flows

```mermaid
flowchart LR
  A[Member sends a prompt] --> B[Server stores the session]
  B --> C[Runner gets session/open]
  C --> D[Runner starts the agent]
  D --> E[Updates come back to the chat]
```

1. **Start (DEN-14):** the composer posts. The server inserts the session (`title` = the first
   line of the prompt, cut at 256) and the prompt entry, and records the changes. After the
   commit, it sends `session/open` to the agent's runner. If that runner is offline, the prompt
   entry is `is_queued` and `session/open` goes with the first dispatch after hello. The browser
   goes to the session page (D2).
2. **Prompt (DEN-14):** the server inserts an entry. If the agent's runner is online, it sends
   `session/send`. If not, the session is inactive (D22) and the entry is `is_queued`: the prompt
   is queued, not refused. After hello, the first healthy `runner/state` of the runner sends every
   queued prompt of the agent's open sessions in order.
3. **Updates (DEN-13, DEN-14):** `session/progress` becomes entries. Reply and thought chunks
   append to the open entry. `tool_call_update` finds its row by `acp_id`. `plan` and
   `available_commands_update` update the registry memory (P-3, D22). `session_info_update`
   (title) and the usage in `session/state` update the session row. Every update moves
   `last_activity_at`.
4. **Approval (DEN-13, DEN-15):** `session/ask` becomes an approval entry with status `asking`.
   The first member's answer wins (the send-then-commit rule of runner-protocol). The server stores
   the answer with its author.
5. **Close (DEN-14; D5, D16):** a scheduled job runs every `CLOSE_SWEEP_EVERY` (10 min). It closes
   open sessions whose `last_activity_at` is older than the `session_close_days` of the
   workspace. Then it sends `session/stop` and `session/end`.
6. **Idle agent process (DEN-13):** the runner keeps `AGENT_IDLE_STOP`. It resumes the agent
   without a visible change: with ACP `session/resume` where the agent advertises it, else with
   `session/load` (D5). If both fail, or the agent has neither, the session closes (P-4, D22).
7. **Delegation (DEN-17; D14):** delegating an issue opens a session with `issue_id`, the issue's
   project, the issue prompt of runner-protocol and `title` = "DEN-12: <issue title>". If the
   agent's runner is offline, the server creates the session idle with the prompt queued. A mention continues the
   latest open session of the agent on the issue (runner-protocol flow 8; nothing else changes).
8. **Screens (DEN-18):** add `ui/src/routes/$workspace/sessions.index.tsx` (`validateSearch:
   parseSessionsSearch`), `sessions.new.tsx` and `sessions.$session_id.tsx`; the "Sessions" link
   between "Inbox" and "Wiki" in `ui/src/layouts/sidebar-nav.tsx` (`MessagesSquare`); typed `to`
   links in place of `session-paths.ts`; page stories on `AppAt` with `Route.to`. Check in
   `routeTree.gen.ts` that the static `/sessions/new` wins over `$session_id`. Then run
   `just deploy-dev` and test with real agents.
9. **Inactive (DEN-13, DEN-14; D22):** a session is inactive while its agent's runner does not
   accept work (`RunnerRegistry::accepts_work` false: disconnected or failed). The status does not
   change; the view sets `runner.is_online` false. Prompts queue (flow 2), approvals answer `409`,
   model and effort cannot change. When the runner says hello again, P-4 resends, flow 2 sends
   the queued prompts, and the session is active. There is no switch to another agent.
   `delete_runner` closes the open sessions of its agent in the same transaction (the runner
   never comes back, so they would stay inactive until the sweep); their `runner` is `null` after
   that.

Phase B criteria from D22 (DEN-13 and DEN-14 own them; their sliced plan copies them):

| # | Given / when | Then |
|---|---|---|
| B1 | an open session; the runner says hello and does not hold it, or ACP `session/resume` and `session/load` both fail for it | the runner sends `session/state closed`; the session is `closed` with `closed_at` set; no `session/send` goes out; no transcript is sent; queued prompts stay unsent. Verify by: `runner/tests` with a fake ACP agent that fails both calls, and `tests/agent_sessions.rs` for the server side |
| B2 | a member deletes the agent's runner while the agent has open sessions | in the same transaction those sessions become `closed`; their views have `runner: null`. Verify by: `tests/runner_api.rs` |
| B3 | a socket of agent A sends `session/progress` for a session of agent B | the server drops it and changes nothing. Verify by: `tests/runner_socket.rs` |
| B4 | the agent's runner is offline; a member sends a prompt | `202`; the entry is `is_queued`; after the runner's hello and first healthy `runner/state`, it goes out as `session/send`. Verify by: `tests/agent_sessions.rs` |

#### Contradictions with `docs/plans/runner-protocol.md` (the user's 2026-12-09 decisions win)

| # | runner-protocol.md says | Decision that wins | What changes there |
|---|---|---|---|
| 1 | one runner per agent (`runner-one-per-agent`, N2, `RunnerKey` without name, consent refusal, AC-4) | D22 (replaces this row's D2 answer) | nothing: one runner per agent and one agent per runner stand as written, N2 included; the server checks inbound session ids against the session's `agent_id`; the hello reply lists the agent's open sessions, and the runner closes the ones whose native session is gone (P-4) |
| 2 | a git worktree and branch per session, clone from `repo_url`, `session/diff` (Decided "Project folders and worktrees", N3, flows 7 and 11, AC-11, AC-19) | D7, D14 | `Workspace` keeps folders only; clone, worktrees, branches and `session/diff` struck; the temporary folder is removed on `session/end` |
| 3 | sessions belong to issues only (`issue_id not null`, `session/open.issue_key` required) | D2, D3 | `issue_id` nullable; `project_key` optional |
| 4 | states `waiting, working, asking, idle, ended` + reason | D4 | `waiting` folds into `idle` with queued prompts; `working` → `running`; failures → `error` with a fixed reason; `ended` → `closed` |
| 5 | close on issue done, canceled, duplicate, delete, un-delegation, a member's Close, 30 days inactive (flows 12, 13, 19; AC-20, AC-21, AC-26) | D5, D16 | the close endpoint, issue hooks and the runner's 30-day GC struck; a server sweep closes and sends `session/end` |
| 6 | transcript on the runner only; subscribe returns its tail; 10 MiB trim; 30-day retention | D11 | P-3, P-4; subscribe and unsubscribe struck; the transcript file becomes a send journal, cut on acknowledgement |
| 7 | five forwarded kinds, 256 KiB update cap, over-cap updates dropped | D10, D11, D12 | P-3 kinds and caps; `usage_update` folded into `session/state` (P-7) |
| 8 | approvals are issue comments by the agent (`asking_comment_id`, 30 per hour, "Chose …" comments) | D9 | approval entries; `asking_comment_id` and the comment cap struck |
| 9 | `runner/quota` postponed, types `{name, used_percent, resets_at}` | D3 | P-5 with `state` added and `used_percent` nullable (Claude may send only a status) |
| 10 | ACP `session/resume` struck as unstable; `session/load` only | D5 | the runner prefers `session/resume`, else `session/load` |
| 11 | no model or effort picker; only `session/open` carries them | D2, D6 | P-6 `session/set_options` |
| 12 | `session/send {session_id, text}`, prompts ≤ 256 KiB of text | D10, D20 | P-1, P-2 |
| 13 | its Glossary changes (Session, Transcript) and the spec line 12 edit | this plan | those items struck from its task 1.1 |
| 14 | no MCP tool for the agent in the session layer | D19 | add the tool and its prompt line |

## Decisions

User decisions, 2026-12-09 (binding; this plan does not open them again):

- **D1** The sidebar item "Sessions" → the list. Tabs Open (idle, running, asking, error), Asking
  and Closed are presets of the status filter. Filters: project, agent, started by. Row: status,
  name, agent avatar and name, model and effort, context ring and percent, the cost when reported
  else the tokens, nothing when unknown. No quotas on rows. No counters.
- **D2** The empty state is a prompt composer. Chips: project (optional; none = temporary folder),
  agent, model, effort, ~~runner (least busy, changeable, fixed once started)~~ (runner picking
  replaced by D22). Sending opens the page of the new session.
- **D3** Session page: the chat + the Pages sidebar component with status, linked issue
  (delegation only), agent, model, effort, context window, quotas (the runner's account), this
  session's usage and cost ("At API list prices." for Claude Code), and Steps (ACP plan,
  read-only, live).
- **D4** Statuses idle, running, asking (yellow), error and closed, drawn like the issue status
  icons, with the word. An offline runner is a marker. The ten old statuses go.
- **D5** One close rule: N days without activity (a workspace setting, default 3). A closed
  session is read-only and has a "New session" button. The runner may stop and resume an idle
  agent where nobody sees it.
- **D6** The agent is fixed. The model and effort may change.
- **D7** Project sessions run in the project folder. Others run in a temporary folder that is
  deleted at close.
- **D8** Shadcn AI patterns go in the kit. Our virtualized chat and composer stay. No assistant-ui,
  AI SDK or Vercel AI Elements. `@shadcn/react` or streamdown only with approval.
- **D9** Approvals show in the chat. The list shows Asking.
- **D10** Slash commands come from `available_commands_update`. Dictation uses the Web Speech API.
  Image attachments are in.
- **D11** Tool views by ACP kind. The database keeps the full tool output, 1 MiB per tool call,
  with a marker.
- **D12** The agent names the session. Until then, the name is the first line of the first prompt.
- **D13** Every member sees, prompts, answers and stops every session. Messages show their author.
- **D14** Out of scope as listed under "Not in this step". Delegation starts a session.
- **D15** The agent's task list is called "Steps" in the sidebar, and "Session step" in the
  glossary. Not "Todo" (that is an issue's step record) and not "Plan".
- **D16** Any member can change "Close inactive sessions after" (Settings → Workspace). The values
  are 1, 3, 7, 14 and 30 days. The default is 3. This follows the rule that any member may change
  any setting for now.
- **D17** Phase A is Storybook only. No "Sessions" sidebar link and no session route reaches the
  app or dev before Phase B. The screens are feature components. Their page stories mount them
  with `ScreenAt` (`ui/src/test/screen-story.tsx`). The uncommitted route
  `ui/src/routes/$workspace/sessions.$session_id.tsx` and its `routeTree.gen.ts` lines go until
  DEN-18.
- **D18** The session sidebar works like the Pages side panel: it stacks as a collapsible band on
  narrow widths. D21 adds the hide and show button at wide widths.
- **D19** The agent names the session through the `rename_session` MCP tool. The agent is told to
  call it at the start and when the topic changes. It is the one MCP tool in scope (Phase B). The
  first line of the first prompt is the name until then.

User decisions, 2026-12-10:

- **D20** The composer takes file attachments, not only images (`sessions-file-attachments`).
  Images (PNG, JPEG, GIF, WebP) up to 20 MiB show as thumbnails. Text and code files (`text/*`, md,
  txt, json, csv, log, yaml, toml and common source extensions) up to 1 MiB show as chips with
  the name and size. A message has at most 10 attachments. The prompt entry shows the file chips
  beside the thumbnails. The errors are: too many files, too large, type not allowed, upload
  failed. Phase B adds text types on the server and forwards text files as ACP text resources,
  which is a protocol change that needs approval.
- **D21** Every right sidebar (Page, Issue, Epic and the session details) can be hidden on wide
  screens too, like the left app sidebar (`right-sidebars-collapsible`). Kit `SplitView` gets the
  button once, in a separate kit task: "Hide Details" and "Show Details" (from `asideLabel`),
  remembered per screen through `storageKey`. The session page passes `asideLabel` "Details" and
  `storageKey` `session-aside` and adds no code of its own.
- **D22** (2026-12-10) One agent has exactly one runner, and one runner serves exactly one agent:
  each agent gets its own runner process, which no other agent can use. A session runs on its
  agent's runner; nobody picks a runner. The new-session chips are Agent, Model, Effort and
  Project. The model and effort options come from the agent's runner (its hello `agent_info` and
  `runner/options`), and the two chips are disabled while that runner is offline. When the runner is
  offline, the session is inactive: the status stays, the dock reads "<runner> is offline. Your
  message waits until it is back.", and a prompt is queued until the runner comes back. There is
  no agent switching and no handoff. Deleting a runner closes its agent's open sessions at once.
  When the agent's own session cannot come back (resume and load fail, or the runner does not
  hold it), the session closes; the transcript is not sent again. `agent_sessions` has no `plan`
  (steps), no `commands` and no `runner_id`; the runner sends steps and commands live and again
  after each hello. `runners` is unique per agent (N2). P-1 to P-8 and the resend after hello are
  approved.

The planner decided these while planning (2026-12-09):

- **D-meter** No header meter. At a panel width of 64 rem or more, the sidebar shows unless the
  member hides it (D21).
  When it stacks, the band summary of `SplitView` shows the status and context ("Running · 31%").
  That is the compact meter that the header would have repeated.
- **D-shadcn** Install `message`, `bubble`, `attachment` and `code-block`. Do not install
  `questionnaire` and `message-scroller` (both need `@shadcn/react`; `AnswerCard` and our
  virtualizer cover them), `item` for Confirmation (`AnswerCard` covers it), or `hover-card` and
  `progress` for Context (the sidebar covers it). No dependency is proposed. `shiki` 4.6.0 goes
  into the kit's `package.json` at the version already locked for `@denrei/editor` (the user
  approved it). Accepted: the registry's highlighter loads its own shiki themes beside the
  editor's (the generated code stays).
- **D-queue** A prompt to an offline runner waits. The server sends it when the runner is back
  (shown as "Not sent yet."). This also carries the waiting delegation of runner-protocol.
  Mentions keep the offline refusal of runner-protocol.
- **D-struck** Agent questions with free answers (Claude asks through a permission request unless
  the client takes elicitation forms, `acp-agent.js:7265-7273`), Force stop, Retry (sending again
  is the retry), turn folding, the compaction line, the cost source and partial cost.
- **D-cost** "At API list prices." shows whenever a cost shows (only Claude reports one). List
  rows show input + output tokens when there is no cost.
- **D-new** "New session" opens `/sessions/new` (the same composer block as the empty state). In
  Phase A it is an `href` from `session-paths.ts`.
- **D-paths** Session screens link with plain `href` strings from `session-paths.ts` through router
  `Link` and `navigate`, because no session route exists in Phase A (D17). DEN-18 changes them to
  typed `to` links.
- **D-hint** The running hint reads "Your message waits until it finishes." and not "…for the
  current step.", because "step" now means a session step (D15).
- **D-perf** Perf stories are evidence on this machine. Overlay Perf stories of existing kit pieces
  fail here too.
- **D-spec** The new status text is in `docs/spec/agents-and-delegation.md` lines 12, 15 and 16
  and in `color-and-theming.md:84` (applied with DEN-1).

Review passes (2026-12-09, against `301ba88` and the working tree):

1. **Bloat and architecture:** struck the header meter, Force stop, Retry, turn folding,
   questions, compaction, partial cost, prefill and a hover-card Context. Reused `SplitView`
   (extended), `useFileTransfer` and the issue glyph shapes. No dependency.
2. **Integration:** opened every cited file, the registry JSONs, and the claude-agent-acp and
   codex-acp sources for every Phase 1 row. After approval: `screen-story.tsx`,
   `ui/.storybook/preview.tsx` (`StoryRouter`) and `router-core` `link.d.ts` (`href?: string`).
3. **Pre-mortem** (a sonnet reviewer with fresh context). Ten findings, all closed: typed links
   (D-paths), `routeTree.gen.ts` (orchestrator row), MSW owner (slice 3), slice sizes (4b/4c,
   6a/6b, D-size), the `<runner>` placeholder, `fillHeight` (Changed), AnswerCard digit keys
   (already handled, `answer-card.tsx:30`), shared ACs (one owner each), `ProjectRef` (dropped
   for `ProjectData`).
4. **Self-consistency:** every type in New is used by a component, a story or an AC. Each AC has
   one owner in the Workers table. Slices in a wave own different files.
5. **Tree sweep:** every citation checked with `sed -n` and `grep -n` against `301ba88`; the line
   numbers in this plan are the corrected ones.

- **D-size** Slice 3 holds sample data and handlers over the ~400-line cap (data, not logic). The
  gates run once, after the last wave, because slice 2 rewrites the contract that the old session
  files compile against. The orchestrator reviews the report and screenshots of each wave instead.

D22 pass (2026-12-10, against `46ad617` and the working tree): read migration 000023 (old key at
line 15), `src/runner.rs` (`RunnerKey` with `name`, `RunnerHello` with `agent`), `connect` in
`src/actions/runners.rs` (today a member's API key names the agent and creates it),
`src/hub.rs` `load`, and runner-protocol's approved auth, N2 and flow 17. The user rejected one
runner process for several agents (2026-12-10). The working tree already drops the runner
chip (uncommitted edits in `ui/src/features/sessions`); it enables the model and effort chips for
an offline runner, which AC 14 does not allow.

## Open questions

None. D15-D19 settled the earlier questions on the name of the task list, the close setting, the
link before the backend, session naming and the collapse at wide widths.

## Deviations

(none yet)
