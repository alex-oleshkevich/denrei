import { SplitView } from "@denrei/kit/components/app/responsive"
import { expect } from "storybook/test"
import { sampleSessionDetails } from "@/test/session-samples"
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

export const Claude = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Running")).toBeVisible()
        await expect(canvas.getByText("84k of 272k tokens", { selector: "p" })).toBeVisible()
        for (const text of ["5-hour", "61% used", "Weekly", "34% used"])
            await expect(canvas.getByText(text)).toBeVisible()
        await expect(canvas.getAllByText(/^Resets /)).toHaveLength(2)
        const totals: [string, string][] = [
            ["Tokens in", "412k"],
            ["Tokens out", "38k"],
            ["Cached in", "1.2M"],
            ["Working time", "14m 20s"],
        ]
        for (const [term, value] of totals)
            await expect(canvas.getByText(term).nextElementSibling).toHaveTextContent(value)
        await expect(canvas.getByText("$1.84")).toBeVisible()
        await expect(canvas.getByText("At API list prices.")).toBeVisible()
        await expect(canvas.getAllByText(/^(To do|In progress|Done):$/)).toHaveLength(5)
    },
})

export const WithIssue = meta.story({
    play: async ({ canvas }) => {
        const issue = canvas.getByRole("link", { name: /MOB-12 Login button does nothing on Safari/ })
        await expect(issue).toBeVisible()
        for (const text of ["Claude Code", "opus-4.5", "high"]) await expect(canvas.getByText(text)).toBeVisible()
    },
})

export const NoIssueNoSteps = meta.story({
    args: { session: sessionNamed("session-6") },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("link")).toBeNull()
        await expect(canvas.queryByText("Steps")).toBeNull()
    },
})

export const Codex = meta.story({
    args: { session: sessionNamed("session-3") },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Codex has not reported its quotas.")).toBeVisible()
        await expect(canvas.getByText("Tokens in").nextElementSibling).toHaveTextContent("–")
        await expect(canvas.getByText("–", { selector: "p" })).toBeVisible()
        await expect(canvas.queryByText("$0.00")).toBeNull()
    },
})

export const NothingReported = meta.story({
    args: { session: sessionNamed("session-8") },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Claude Code has not reported its context window yet.")).toBeVisible()
        await expect(canvas.getByText("Claude Code has not reported its quotas.")).toBeVisible()
        await expect(canvas.getByText("Tokens out").nextElementSibling).toHaveTextContent("–")
        await expect(canvas.getByText("–", { selector: "p" })).toBeVisible()
    },
})

export const ContextNearFull = meta.story({
    args: { session: sessionNamed("session-2") },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("172k of 200k tokens", { selector: "p" })).toBeVisible()
        await expect(canvas.queryByText("Send /compact or start a new session.")).toBeNull()
    },
})

export const ContextFull = meta.story({
    args: { session: sessionNamed("session-5") },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Send /compact or start a new session.")).toBeVisible()
    },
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
    play: async ({ canvas }) => {
        await expect(canvas.getByText("92% used")).toBeVisible()
    },
})

export const QuotaStatusOnly = meta.story({
    args: { session: sessionNamed("session-2") },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Near the limit")).toBeVisible()
        await expect(canvas.queryByText(/%/)).toBeNull()
    },
})

export const QuotaHit = meta.story({
    args: { session: sessionNamed("session-4") },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Limit reached")).toBeVisible()
        await expect(canvas.getByText(/^Resets /)).toBeVisible()
    },
})

export const RunnerOffline = meta.story({
    args: {
        session: {
            ...session1,
            status: "idle",
            runner: sessionNamed("session-3").runner,
            quotas: session1.quotas && {
                ...session1.quotas,
                reported_at: new Date(Date.now() - OFFLINE_REPORT_AGE_MS).toISOString(),
            },
        },
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Offline")).toBeVisible()
        await expect(canvas.queryByText("Idle")).toBeNull()
        await expect(canvas.getByText("ci-box-3")).toBeVisible()
        await expect(canvas.getByText("As of 12m ago")).toBeVisible()
    },
})

export const StepsInProgress = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Find the Safari failure")).toBeVisible()
        await expect(canvas.getAllByText("In progress:")).toHaveLength(1)
        await expect(canvas.getAllByText("To do:")).toHaveLength(2)
        await expect(canvas.getAllByText("Done:")).toHaveLength(2)
    },
})

export const StepsDone = meta.story({
    args: { session: { ...session1, steps: steps.map((step): SessionStep => ({ ...step, status: "completed" })) } },
    play: async ({ canvas }) => {
        await expect(canvas.getAllByText("Done:")).toHaveLength(5)
        await expect(canvas.queryByText("To do:")).toBeNull()
    },
})

export const Closed = meta.story({
    args: { session: { ...sessionNamed("session-7"), runner: sessionNamed("session-3").runner } },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Closed")).toBeVisible()
        await expect(canvas.getByText("ci-box-3")).toBeVisible()
        await expect(canvas.queryByText("Offline")).toBeNull()
        await expect(canvas.getByText("143k of 272k tokens", { selector: "p" })).toBeVisible()
    },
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
    play: async ({ canvasElement }) => {
        await expect(canvasElement.scrollWidth).toBeLessThanOrEqual(canvasElement.clientWidth)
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
    play: async ({ canvas, userEvent }) => {
        const band = canvas.getByRole("button", { name: /Details/ })
        await expect(band).toHaveTextContent("Running")
        await expect(band).toHaveTextContent("31%")
        await expect(canvas.getByRole("img", { name: "Context 31%" })).toBeVisible()
        await userEvent.click(band)
        await expect(canvas.getByText("Context window")).toBeVisible()
    },
})

export const AgentLogos = meta.story({
    args: { session: sessionNamed("session-3") },
    play: async ({ canvas }) => {
        const mark = canvas.getByRole("img", { name: "Codex · agent" })
        await expect(mark.querySelector("svg path")?.getAttribute("d")?.slice(0, 4)).toBe("M22.")
        await expect(canvas.getByText("Codex")).toBeVisible()
    },
})

export const UnknownAgent = meta.story({
    args: { session: { ...session1, agent: { user_id: "agent-x", name: "Review Bot" } } },
    play: async ({ canvas }) => {
        const mark = canvas.getByRole("img", { name: "Review Bot · agent" })
        await expect(mark.querySelector("svg")).toBeNull()
        await expect(canvas.getByText("Review Bot")).toBeVisible()
    },
})
