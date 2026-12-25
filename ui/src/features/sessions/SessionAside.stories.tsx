import { SplitView } from "@denrei/kit/components/app/responsive"
import { sampleRunnerDeletedSession, sampleSessionDetails } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionAside, SessionAsideSummary } from "./SessionAside"
import type { SessionDetail, SessionStep } from "./sessions-data"

const MS_PER_MINUTE = 60_000
const OFFLINE_REPORT_AGE_MS = 12.5 * MS_PER_MINUTE
const MOBILE = { viewport: { value: "mobile1", isRotated: false } }

const sessionNamed = (id: string) => sampleSessionDetails.find((session) => session.session_id === id) as SessionDetail
const session1 = sessionNamed("session-1")
const steps = session1.steps

const meta = preview.meta({
    title: "Blocks/Sessions/SessionAside",
    component: SessionAside,
    tags: ["autodocs"],
    args: { session: session1, workspace: "acme", now: Date.now() },
    decorators: [
        (Story, { parameters }) =>
            parameters.fullWidth ? (
                <Story />
            ) : (
                <div className="w-70 p-4">
                    <Story />
                </div>
            ),
    ],
})

export const Claude = meta.story({})

export const WithIssue = meta.story({})

export const RunOfALoop = meta.story({
    args: { session: { ...session1, loop_id: "loop-triage" } },
})

export const NoIssueNoSteps = meta.story({
    args: { session: sessionNamed("session-6") },
})

export const Codex = meta.story({
    args: { session: sessionNamed("session-3") },
})

export const NothingReported = meta.story({
    args: { session: sessionNamed("session-8") },
})

export const NoRunnerDefaultModel = meta.story({
    args: { session: { ...sampleRunnerDeletedSession, model: null, effort: null } },
})

export const ContextNearFull = meta.story({
    args: { session: sessionNamed("session-2") },
})

export const ContextFull = meta.story({
    args: { session: sessionNamed("session-5") },
})

export const QuotaNearLimit = meta.story({
    args: {
        session: {
            ...session1,
            quotas: {
                reported_at: session1.quotas?.reported_at ?? "",
                windows: [{ name: "5-hour", used_percent: 92, resets_at: "2999-01-01T14:00:00Z", state: "warning" }],
            },
        },
    },
})

export const QuotaStatusOnly = meta.story({
    args: { session: sessionNamed("session-2") },
})

export const QuotaHit = meta.story({
    args: { session: sessionNamed("session-4") },
})

export const RunnerOffline = meta.story({
    args: {
        session: {
            ...session1,
            runner: sessionNamed("session-3").runner,
            quotas: session1.quotas && {
                ...session1.quotas,
                reported_at: new Date(Date.now() - OFFLINE_REPORT_AGE_MS).toISOString(),
            },
        },
    },
})

export const StepsInProgress = meta.story({})

export const StepsDone = meta.story({
    args: { session: { ...session1, steps: steps.map((step): SessionStep => ({ ...step, status: "completed" })) } },
})

export const Closed = meta.story({
    args: { session: { ...sessionNamed("session-7"), runner: sessionNamed("session-3").runner } },
})

export const LongContent = meta.story({
    args: {
        session: {
            ...sessionNamed("session-8"),
            issue: {
                issue_id: "issue-long",
                key: "API-4821",
                title: "Replace the avatar upload pipeline resizer with a faster implementation across every service",
            },
            model: "claude-opus-4-5-20251101-with-a-very-long-model-name",
            quotas: {
                reported_at: session1.quotas?.reported_at ?? "",
                windows: [
                    {
                        name: "Weekly limit for the largest model on the team plan",
                        used_percent: 34,
                        resets_at: "2999-01-01T14:00:00Z",
                        state: "ok",
                    },
                ],
            },
            steps: [
                {
                    content:
                        "Benchmark the current resizer against the three candidate libraries on the full avatar corpus and record the timings for each image size",
                    status: "in_progress",
                },
                {
                    content: "Superlongunbrokenstepwordthatkeepsgoingandgoingandgoingandgoingandgoing",
                    status: "pending",
                },
            ],
        },
    },
})

export const Dark = meta.story({ ...Claude.input, globals: { theme: "dark" } })

export const Mobile = meta.story({
    globals: MOBILE,
    parameters: { fullWidth: true },
    beforeEach: () => localStorage.removeItem("session-aside-story"),
    render: ({ session, workspace, now }) => (
        <div className="flex h-[640px] flex-col">
            <SplitView
                asideLabel="Details"
                asideFirstWhenStacked
                storageKey="session-aside-story"
                fillHeight
                asideSummary={<SessionAsideSummary session={session} />}
                aside={<SessionAside session={session} workspace={workspace} now={now} />}
                main={<p className="p-4 text-fg-secondary text-ui">The chat is here.</p>}
            />
        </div>
    ),
})

export const AgentLogos = meta.story({
    args: { session: sessionNamed("session-3") },
})

export const UnknownAgent = meta.story({
    args: { session: { ...session1, agent: { user_id: "agent-x", name: "Review Bot" } } },
})
