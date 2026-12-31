import type { ComposerCommand } from "@denrei/kit/components/app/composer"
import type {
    AgentChoice,
    Choice,
    IssueRef,
    MemberRef,
    RunnerChoice,
    RunnerRef,
    SessionDetail,
    SessionEntry,
    SessionStep,
    SessionSummary,
    ToolCall,
} from "@/features/sessions"
import { sampleMembers, sampleProjects } from "./sample-data"

const MS_PER_SECOND = 1000
const MS_PER_MINUTE = 60_000
const MS_PER_HOUR = 3_600_000
const FIVE_HOUR_RESET_HOURS = 2
const WEEKLY_RESET_HOURS = 72
const THOUGHT_SECONDS = 5
const STANDARD_WINDOW_TOKENS = 200_000
const LARGE_WINDOW_TOKENS = 272_000
const SESSION_LENGTH_MINUTES = 45
const NOW = Date.now()

export const sampleImageUrl =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="

const minutesAgo = (minutes: number) => new Date(NOW - minutes * MS_PER_MINUTE).toISOString()
const hoursFromNow = (hours: number) => new Date(NOW + hours * MS_PER_HOUR).toISOString()

const [user, reviewer] = sampleMembers.map(({ user_id, name }): MemberRef => ({ user_id, name })) as [
    MemberRef,
    MemberRef,
]
const claude: MemberRef = { user_id: "01900000-0000-7000-8000-0000000007a1", name: "Claude Code" }
const codex: MemberRef = { user_id: "01900000-0000-7000-8000-0000000007a2", name: "Codex" }
const builder: MemberRef = { user_id: "01900000-0000-7000-8000-0000000007a3", name: "Builder" }

const laptop: RunnerRef = { runner_id: "01900000-0000-7000-8000-0000000008a1", name: "laptop", is_online: true }
const ciBox: RunnerRef = { runner_id: "01900000-0000-7000-8000-0000000008a3", name: "ci-box-3", is_online: false }

const project = (key: string) => sampleProjects.find((candidate) => candidate.key === key) ?? null
const issueRef = (id: string, key: string, title: string): IssueRef => ({ issue_id: id, key, title })

const choices = (names: string[]): Choice[] => names.map((name) => ({ id: name, name }))
const efforts = choices(["low", "medium", "high"])
const claudeModels = choices(["opus-4.5", "sonnet-4.5"])
const codexModels = choices(["gpt-5", "gpt-5-codex"])

const testRunOptions = [
    { label: "Run only the client tests", hint: "About a minute. Covers the refresh code." },
    { label: "Run the whole suite", hint: "About ten minutes. Also covers the sign-out flow." },
    { label: "Skip the tests" },
]

const commands: ComposerCommand[] = [
    { name: "review", description: "Review the changes in the working folder" },
    { name: "compact", description: "Free context by summarizing the chat" },
    { name: "init", description: "Write project notes for the agent" },
]

const prompt = (
    entry_id: string,
    author: MemberRef,
    text: string,
    minutes: number,
    extra: Partial<Extract<SessionEntry, { kind: "prompt" }>> = {},
): SessionEntry => ({
    kind: "prompt",
    entry_id,
    author,
    text,
    attachments: [],
    is_queued: false,
    queue_position: 0,
    steer: null,
    at: minutesAgo(minutes),
    sent_at: minutesAgo(minutes),
    ...extra,
})

const reply = (entry_id: string, text: string, minutes: number): SessionEntry => ({
    kind: "reply",
    entry_id,
    text,
    at: minutesAgo(minutes),
    sent_at: minutesAgo(minutes),
})

const thought = (entry_id: string, text: string, minutes: number): SessionEntry => ({
    kind: "thought",
    entry_id,
    text,
    started_at: minutesAgo(minutes),
    sent_at: minutesAgo(minutes),
    ended_at: new Date(NOW - minutes * MS_PER_MINUTE + THOUGHT_SECONDS * MS_PER_SECOND).toISOString(),
})

const tool = (
    entry_id: string,
    minutes: number,
    call: Partial<ToolCall> & Pick<ToolCall, "title" | "kind">,
): SessionEntry => ({
    kind: "tool",
    entry_id,
    at: minutesAgo(minutes),
    sent_at: minutesAgo(minutes),
    tool: { status: "completed", content: [], locations: [], is_truncated: false, ...call },
})

const error = (
    entry_id: string,
    reason: Extract<SessionEntry, { kind: "error" }>["reason"],
    minutes: number,
    resets_at: string | null = null,
): SessionEntry => ({
    kind: "error",
    entry_id,
    reason,
    resets_at,
    at: minutesAgo(minutes),
    sent_at: minutesAgo(minutes),
})

const runningTool = tool("s1-e30", 1.2, {
    title: "Run pnpm vitest run src/auth",
    kind: "execute",
    status: "in_progress",
    content: [{ type: "text", text: "RUN  v3.2.4 /work/mobile\n" }],
})

export const epicLookup: SessionEntry[] = [
    prompt("question", user, "What epic should I start working on?", 10),
    tool("list", 9, { kind: "execute", title: "ls -la && find . -maxdepth 3" }),
    tool("cli", 8, { kind: "execute", title: "which denrei jira gh linear" }),
    tool("epics", 7, { kind: "execute", title: "timeout 20 jira epic list --plain --table" }),
    tool("help", 6, { kind: "execute", title: "timeout 20 jira --help" }),
    tool("skill", 5, { kind: "other", title: "Load skill: jira" }),
    tool("prime", 4, { kind: "execute", title: "timeout 20 jira prime" }),
    reply("progress", "Checking Jira for open epics now.", 3),
    tool("issues", 2, { kind: "execute", title: "jira issue list --my --json" }),
    tool("parents", 1.5, { kind: "execute", title: "jira issue list --type Epic --json" }),
    tool("show", 1, {
        kind: "execute",
        title: "jira issue show MOB-12 --json",
        content: [{ type: "text", text: "MOB-12 · Fix the login screen" }],
    }),
    reply("answer", "I’d start with MOB-12. It blocks the mobile release.", 0),
]

export const activeTools: SessionEntry[] = [
    tool("failed", 2, { kind: "execute", title: "jira epic list", status: "failed" }),
    runningTool,
]

const longThreadEntries: SessionEntry[] = [
    prompt(
        "s1-e1",
        user,
        "Login button does nothing on Safari 15. It works in Chrome and Firefox. Can you find out why?",
        45,
    ),
    thought("s1-e2", "The button handler probably uses an API Safari 15 lacks. I will read the form first.", 44.8),
    tool("s1-e3", 44.5, {
        title: "Read src/auth/LoginForm.tsx",
        kind: "read",
        locations: [{ path: "src/auth/LoginForm.tsx", line: 1 }],
        content: [
            {
                type: "text",
                text: "export function LoginForm() {\n    const ref = useRef<HTMLFormElement>(null)\n    const onClick = () => ref.current?.requestSubmit()\n    return <form ref={ref}><button onClick={onClick}>Sign in</button></form>\n}\n",
            },
        ],
    }),
    tool("s1-e4", 44.2, {
        title: "Search for requestSubmit in src",
        kind: "search",
        locations: [{ path: "src/auth/LoginForm.tsx", line: 3 }],
        content: [
            { type: "text", text: "src/auth/LoginForm.tsx:3: const onClick = () => ref.current?.requestSubmit()" },
        ],
    }),
    tool("s1-e5", 44, {
        title: "Fetch caniuse requestSubmit",
        kind: "fetch",
        content: [{ type: "text", text: "HTMLFormElement.requestSubmit: Safari 16 and up." }],
    }),
    reply(
        "s1-e6",
        "The Sign in button calls `form.requestSubmit()`, and Safari 15 does not have it. I can fall back to `form.submit()` and keep the validation in the `onSubmit` handler.",
        42.5,
    ),
    tool("s1-e7", 40, {
        title: "Edit src/auth/LoginForm.tsx",
        kind: "edit",
        locations: [{ path: "src/auth/LoginForm.tsx", line: 3 }],
        content: [
            {
                type: "diff",
                path: "src/auth/LoginForm.tsx",
                old_text: "const onClick = () => ref.current?.requestSubmit()",
                new_text:
                    "const onClick = () => (ref.current?.requestSubmit ? ref.current.requestSubmit() : ref.current?.submit())",
            },
        ],
    }),
    tool("s1-e8", 38, {
        title: "Run pnpm vitest run src/auth",
        kind: "execute",
        status: "failed",
        content: [
            {
                type: "text",
                text: "FAIL src/auth/LoginForm.test.tsx > submits on Enter\nAssertionError: expected 0 calls, got 1\n",
            },
        ],
    }),
    prompt("s1-e9", reviewer, "Keep Safari 15 working, and keep the check on Enter.", 36),
    thought("s1-e10", "Enter already submits the form natively, so the click handler should not submit twice.", 35.5),
    tool("s1-e11", 34, {
        title: "Move src/auth/useLogin.ts to src/auth/login/useLogin.ts",
        kind: "move",
        locations: [{ path: "src/auth/login/useLogin.ts", line: null }],
    }),
    tool("s1-e12", 33, {
        title: "Delete src/auth/legacy-login.ts",
        kind: "delete",
        locations: [{ path: "src/auth/legacy-login.ts", line: null }],
    }),
    {
        kind: "question",
        entry_id: "s1-e13",
        question: "The lockfile is out of date. Should I refresh it?",
        options: [{ label: "Refresh it" }, { label: "Keep it" }],
        recommended: 0,
        answer: { text: "Refresh it", by: reviewer },
        at: minutesAgo(31),
        sent_at: minutesAgo(31),
    },
    tool("s1-e14", 30, {
        title: "Run pnpm install --force",
        kind: "execute",
        is_truncated: true,
        content: [{ type: "text", text: "Packages: +1204\nProgress: resolved 1204, reused 1190, downloaded 14\n" }],
    }),
    tool("s1-e15", 28, { title: "Switch to the plan mode", kind: "switch_mode" }),
    tool("s1-e16", 27, { title: "Ask the issue tracker for MOB-12", kind: "other" }),
    tool("s1-e17", 26, {
        title: "Think about the fallback",
        kind: "think",
        content: [{ type: "text", text: "A shim keeps one code path." }],
    }),
    {
        kind: "options",
        entry_id: "s1-e18",
        by: reviewer,
        before: "opus-4.5 high",
        after: "sonnet-4.5 medium",
        at: minutesAgo(16),
        sent_at: minutesAgo(16),
    },
    prompt("s1-e19", user, "Thanks. Can you add a test for the Safari 15 fallback too?", 15, {
        attachments: [
            { file_id: "file-1", name: "safari-15.png", mime: "image/png", size_bytes: 248_000 },
            { file_id: "file-2", name: "console.log", mime: "text/plain", size_bytes: 3_400 },
        ],
    }),
    reply(
        "s1-e20",
        "I added a test that removes `requestSubmit` from the form and checks that Sign in still submits.",
        12.5,
    ),
    prompt("s1-e21", reviewer, "Run the whole suite once more before I merge.", 11),
    reply("s1-e22", "Suite and lint pass. The fallback is in `LoginForm.tsx`.", 7),
    prompt("s1-e23", user, "Great. Please check the iOS 15 webview as well.", 3),
]

const noReport = { context: null, tokens: null, cost_usd: null, quotas: null, steps: [], has_earlier: false }

type Base = Pick<
    SessionSummary,
    "session_id" | "title" | "status" | "agent" | "runner" | "started_by" | "model" | "effort"
> &
    Partial<SessionDetail>

const detail = (base: Base, entries: SessionEntry[], last_activity_minutes: number): SessionDetail => ({
    project: null,
    issue: null,
    loop_id: null,
    working_ms: 0,
    commands,
    ...noReport,
    started_at: minutesAgo(last_activity_minutes + SESSION_LENGTH_MINUTES),
    last_activity_at: minutesAgo(last_activity_minutes),
    entries,
    ...base,
})

const session1 = detail(
    {
        session_id: "session-1",
        title: "Login button does nothing on Safari",
        status: "running",
        agent: claude,
        runner: laptop,
        started_by: user,
        model: "opus-4.5",
        effort: "high",
        project: project("MOB"),
        issue: issueRef("01900000-0000-7000-8000-000000000601", "MOB-12", "Login button does nothing on Safari"),
        context: { used_tokens: 84_000, window_tokens: LARGE_WINDOW_TOKENS },
        tokens: { input: 412_000, output: 38_000, cached_input: 1_200_000 },
        cost_usd: 1.84,
        working_ms: 860_000,
        quotas: {
            windows: [
                { name: "5-hour", used_percent: 61, resets_at: hoursFromNow(FIVE_HOUR_RESET_HOURS), state: "ok" },
                { name: "Weekly", used_percent: 34, resets_at: hoursFromNow(WEEKLY_RESET_HOURS), state: "ok" },
            ],
            reported_at: minutesAgo(1),
        },
        steps: [
            { content: "Find the Safari failure", status: "completed" },
            { content: "Add the submit fallback", status: "completed" },
            { content: "Test the fallback", status: "in_progress" },
            { content: "Check the iOS 15 webview", status: "pending" },
            { content: "Update the changelog", status: "pending" },
        ] satisfies SessionStep[],
    },
    [...longThreadEntries, runningTool],
    0.5,
)

const session2 = detail(
    {
        session_id: "session-2",
        title: "Fix the token refresh race in the API client",
        status: "asking",
        agent: claude,
        runner: laptop,
        started_by: reviewer,
        model: "opus-4.5",
        effort: "high",
        context: { used_tokens: 172_000, window_tokens: STANDARD_WINDOW_TOKENS },
        tokens: { input: 286_000, output: 24_000, cached_input: 940_000 },
        cost_usd: 2.31,
        working_ms: 1_260_000,
        quotas: {
            windows: [{ name: "5-hour", used_percent: null, resets_at: hoursFromNow(1.5), state: "warning" }],
            reported_at: minutesAgo(2),
        },
    },
    [
        prompt(
            "s2-e1",
            reviewer,
            "Two requests can refresh the token at the same time and the second one signs the user out. Please fix it.",
            30,
        ),
        tool("s2-e2", 28, {
            title: "Read src/client/auth.ts",
            kind: "read",
            locations: [{ path: "src/client/auth.ts", line: 1 }],
        }),
        {
            kind: "question",
            entry_id: "s2-e3",
            question: "The fix changes the shared client. Which tests should I run?",
            options: testRunOptions,
            recommended: 0,
            answer: null,
            at: minutesAgo(1),
            sent_at: minutesAgo(1),
        },
    ],
    1,
)

const session3 = detail(
    {
        session_id: "session-3",
        title: "Summarize this week's payment failures and group them by cause.",
        status: "idle",
        agent: codex,
        runner: ciBox,
        started_by: user,
        model: "gpt-5",
        effort: "medium",
        context: { used_tokens: 41_000, window_tokens: LARGE_WINDOW_TOKENS },
        working_ms: 190_000,
    },
    [
        prompt("s3-e1", user, "Summarize this week's payment failures and group them by cause.", 12),
        reply("s3-e2", "Card declines are 62% of failures, then expired cards and network timeouts.", 10),
        prompt("s3-e3", user, "Now compare it with last week.", 2, { is_queued: true, sent_at: null }),
    ],
    2,
)

const session4 = detail(
    {
        session_id: "session-4",
        title: "Plan the offline sync epic",
        status: "error",
        agent: claude,
        runner: laptop,
        started_by: user,
        model: "opus-4.5",
        effort: "high",
        project: project("MOB"),
        context: { used_tokens: 96_000, window_tokens: STANDARD_WINDOW_TOKENS },
        tokens: { input: 520_000, output: 61_000, cached_input: 1_800_000 },
        cost_usd: 3.12,
        working_ms: 2_400_000,
        quotas: {
            windows: [
                { name: "5-hour", used_percent: 100, resets_at: hoursFromNow(FIVE_HOUR_RESET_HOURS), state: "hit" },
            ],
            reported_at: minutesAgo(3),
        },
    },
    [
        prompt("s4-e1", user, "Plan the offline sync epic. List the issues we need and the order to build them.", 50),
        tool("s4-e2", 49, { title: "Search for sync in src", kind: "search" }),
        error("s4-e3", "usage_limit", 3, hoursFromNow(FIVE_HOUR_RESET_HOURS)),
    ],
    3,
)

const session5 = detail(
    {
        session_id: "session-5",
        title: "Split the invoice PDF renderer into layout and drawing, and keep the output identical.",
        status: "error",
        agent: codex,
        runner: ciBox,
        started_by: reviewer,
        model: "gpt-5",
        effort: "high",
        context: { used_tokens: LARGE_WINDOW_TOKENS, window_tokens: LARGE_WINDOW_TOKENS },
        working_ms: 5_400_000,
    },
    [
        prompt(
            "s5-e1",
            reviewer,
            "Split the invoice PDF renderer into layout and drawing, and keep the output identical.",
            120,
        ),
        tool("s5-e2", 119, { title: "Read src/invoices/pdf.ts", kind: "read" }),
        error("s5-e3", "context_full", 4),
    ],
    4,
)

const session6 = detail(
    {
        session_id: "session-6",
        title: "Rename the onboarding checklist",
        status: "idle",
        agent: claude,
        runner: laptop,
        started_by: reviewer,
        model: "sonnet-4.5",
        effort: "medium",
        context: { used_tokens: 52_000, window_tokens: STANDARD_WINDOW_TOKENS },
        tokens: { input: 44_000, output: 5200, cached_input: 130_000 },
        cost_usd: 0.66,
        working_ms: 300_000,
    },
    [
        prompt("s6-e1", reviewer, 'Rename the onboarding checklist to "Getting started" everywhere in the app.', 25),
        reply(
            "s6-e2",
            'Done. The checklist is now called "Getting started" in the sidebar, the page title and the tests.',
            19,
        ),
    ],
    19,
)

const session7 = detail(
    {
        session_id: "session-7",
        title: "Webhook retries should back off exponentially instead of retrying every 30 seconds.",
        status: "closed",
        agent: codex,
        runner: ciBox,
        started_by: reviewer,
        model: "gpt-5",
        effort: "high",
        context: { used_tokens: 143_000, window_tokens: LARGE_WINDOW_TOKENS },
        working_ms: 2_700_000,
    },
    [
        prompt(
            "s7-e1",
            reviewer,
            "Webhook retries should back off exponentially instead of retrying every 30 seconds.",
            5000,
        ),
        reply(
            "s7-e2",
            "Retries now wait 30s, 1m, 2m, 4m and so on, up to one hour. The tests cover the schedule.",
            4990,
        ),
    ],
    4990,
)

const session8 = detail(
    {
        session_id: "session-8",
        title: "Try a faster image resizer for the avatar upload pipeline in the API service",
        status: "closed",
        agent: claude,
        runner: laptop,
        started_by: user,
        model: "sonnet-4.5",
        effort: "low",
        project: project("API"),
    },
    [prompt("s8-e1", user, "Try swapping the image resizer for something faster and compare the timings.", 6000)],
    6000,
)

export const sampleRunnerDeletedSession = detail(
    {
        session_id: "session-9",
        title: "Profile the nightly import and list the three slowest queries",
        status: "closed",
        agent: codex,
        runner: null,
        started_by: user,
        model: "gpt-5",
        effort: "medium",
    },
    [prompt("s9-e1", user, "Profile the nightly import and list the three slowest queries.", 9000)],
    9000,
)

export const sampleDeletedMembersSession = detail(
    {
        session_id: "session-10",
        title: "Check why the weekly digest skips archived projects",
        status: "closed",
        agent: null,
        runner: laptop,
        started_by: null,
        model: "sonnet-4.5",
        effort: "low",
    },
    [prompt("s10-e1", user, "Check why the weekly digest skips archived projects.", 10000)],
    10000,
)

export const sampleSessionDetails: SessionDetail[] = [
    session1,
    session2,
    session3,
    session4,
    session5,
    session6,
    session7,
    session8,
]

export const sessionNamed = (id: string) =>
    sampleSessionDetails.find((session) => session.session_id === id) as SessionDetail

export const sampleSessionSummaries: SessionSummary[] = sampleSessionDetails.map(
    ({
        working_ms: _working,
        quotas: _quotas,
        steps: _steps,
        commands: _commands,
        has_earlier: _earlier,
        entries: _entries,
        ...summary
    }) => summary,
)

const assistant: MemberRef = { user_id: "01900000-0000-7000-8000-0000000007a4", name: "Assistant" }

export const sampleAssistantChoice: AgentChoice = { ...assistant, is_assistant: true, runner: null }

export const sampleAssistantSession = detail(
    {
        session_id: "session-assistant",
        title: "Make this shorter and clearer",
        status: "idle",
        is_assistant: true,
        agent: assistant,
        runner: null,
        started_by: user,
        model: null,
        effort: null,
        commands: [],
    },
    [
        prompt("assistant-e1", user, "Make this shorter and clearer. Fix the last step too.", 2),
        reply("assistant-e2", "I made the merge rule two short sentences and said where to tell people.", 1),
    ],
    1,
)

const runnerChoice = (runner: RunnerRef, models: Choice[]): RunnerChoice => ({ ...runner, models, efforts })

export const sampleAgentChoices: AgentChoice[] = [
    { ...claude, runner: runnerChoice(laptop, claudeModels) },
    { ...codex, runner: runnerChoice(ciBox, codexModels) },
    { ...builder, runner: null },
]

export function longThread(count: number): SessionEntry[] {
    const repeated = Array.from({ length: Math.max(0, count - 1) }, (_, index) => {
        const source = longThreadEntries[index % longThreadEntries.length] as SessionEntry
        return { ...source, entry_id: `${source.entry_id}-${index}` }
    })

    return [...repeated, runningTool]
}
