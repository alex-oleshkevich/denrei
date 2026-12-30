import { PullRequestsGroup } from "@denrei/kit/components/app/pull-requests"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { sampleIssueEnvironments } from "../environments/environments-sample"
import { IssueEnvironments } from "../environments/IssueEnvironments"
import { IssueSessions } from "./IssueSessions"
import type { IssueSessionData } from "./issue-sessions-data"

const MS_PER_MINUTE = 60_000
const laptop = { runner_id: "runner-1", name: "laptop", is_online: true }
const offline = { ...laptop, is_online: false }

const session = (session_id: string, minutes: number, changes: Partial<IssueSessionData>): IssueSessionData => ({
    session_id,
    title: "Retry a failed card payment once",
    status: "idle",
    agent: { user_id: "claude", name: "Claude Code" },
    runner: laptop,
    project: null,
    issue: null,
    started_by: null,
    loop_id: null,
    model: null,
    effort: null,
    context: null,
    tokens: null,
    cost_usd: null,
    started_at: new Date(Date.now() - minutes * MS_PER_MINUTE).toISOString(),
    last_activity_at: new Date(Date.now() - minutes * MS_PER_MINUTE).toISOString(),
    since: new Date(Date.now() - minutes * MS_PER_MINUTE).toISOString(),
    question: null,
    is_waiting: false,
    can_run_again: false,
    ...changes,
})

const idle = session("idle", 20, {})
const question = session("question", 5, { question: "Should the retry also cover saved cards, or only new ones?" })
const failed = session("failed", 12, { status: "error", can_run_again: true })
const codex = { user_id: "codex", name: "Codex" }
const second = session("second", 0, { agent: codex, status: "running" })
const pullRequest = {
    id: "pull-request-1",
    state: "open" as const,
    checks: "passing" as const,
    number: 88,
    title: "Retry a failed card payment once",
    href: "https://github.com/acme/mobile/pull/88",
    isLastKnown: false,
}

const meta = preview.meta({
    title: "Blocks/Issues/Issue sessions",
    component: IssueSessions,
    args: {
        workspace: "acme",
        sessions: [],
        delegateId: "claude",
        isLoading: false,
        hasError: false,
        onRetry: fn(),
        onRunAgain: fn(),
    },
    decorators: [
        (Story) => (
            <div className="w-64 max-md:w-full">
                <Story />
            </div>
        ),
    ],
})

export const Running = meta.story({ args: { sessions: [session("running", 4, { status: "running" })] } })
export const IdleWithAQuestion = meta.story({ args: { sessions: [question] } })
export const Idle = meta.story({ args: { sessions: [idle] } })
export const NotStarted = meta.story({ args: { sessions: [session("waiting", 1, { is_waiting: true })] } })
export const NotStartedRunnerOffline = meta.story({
    args: { sessions: [session("waiting-offline", 6, { is_waiting: true, runner: offline })] },
})
export const NotStartedNoRunner = meta.story({
    args: { sessions: [session("no-runner", 3, { is_waiting: true, runner: null })] },
})
export const RunnerOfflineWhileRunning = meta.story({
    args: { sessions: [session("offline", 40, { status: "running", runner: offline })] },
})
export const OfflineWithAQuestion = meta.story({
    args: { sessions: [session("offline-question", 8, { question: question.question, runner: offline })] },
})
export const ErrorWithRunAgain = meta.story({ args: { sessions: [failed] } })
export const ErrorAfterSomeWork = meta.story({ args: { sessions: [session("stopped", 12, { status: "error" })] } })
export const Closed = meta.story({ args: { sessions: [session("closed", 10_080, { status: "closed" })] } })
export const ClosedWithRunAgain = meta.story({
    args: { sessions: [session("closed-failed", 30, { status: "closed", can_run_again: true })] },
})
export const TwoAgents = meta.story({ args: { sessions: [question, second] } })
export const TwoAgentsOneFailed = meta.story({
    args: { sessions: [idle, session("second-failed", 9, { agent: codex, status: "error", can_run_again: true })] },
})
export const NotTheDelegate = meta.story({ args: { sessions: [second] } })
export const LongText = meta.story({
    args: {
        delegateId: null,
        sessions: [
            session("long", 5, {
                agent: { user_id: "claude", name: "Claude Code for the regional payments rollout" },
                question:
                    "The provider answers with a different error code in the sandbox, so which of the two codes must the checkout treat as final before I change the mapping?",
            }),
        ],
    },
})
export const Loading = meta.story({ args: { isLoading: true } })
export const LoadError = meta.story({ args: { hasError: true } })

export const BesideTheOtherGroups = meta.story({
    args: { sessions: [failed] },
    render: (args) => (
        <>
            <IssueSessions {...args} />
            <PullRequestsGroup pullRequests={[pullRequest]} isLoading={false} hasError={false} onRetry={fn()} />
            <IssueEnvironments
                environments={sampleIssueEnvironments.slice(0, 2)}
                isLoading={false}
                hasError={false}
                onRetry={fn()}
                // biome-ignore lint/a11y/useAnchorContent: the block renders the anchor's text
                environmentLink={({ environment_id }) => <a href={`#${environment_id}`} />}
            />
        </>
    ),
})
