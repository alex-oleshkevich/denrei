import { INTERACTION_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { expect, fn, waitFor } from "storybook/test"
import { longThread, sampleSessionDetails } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionChat } from "./SessionChat"
import type { SessionDetail, TimelineItem } from "./sessions-data"
import { resetTime } from "./usage-format"

const PERF_ITEM_COUNT = 2000
const MS_PER_SECOND = 1000
const [
    session1,
    session2,
    session3,
    session4,
    session5,
    session6,
    session7,
    ,
    session9,
    session10,
    session11,
    session12,
] = sampleSessionDetails as [
    SessionDetail,
    SessionDetail,
    SessionDetail,
    SessionDetail,
    SessionDetail,
    SessionDetail,
    SessionDetail,
    SessionDetail,
    SessionDetail,
    SessionDetail,
    SessionDetail,
    SessionDetail,
]

const userMessage = session1.items[0] as Extract<TimelineItem, { kind: "message" }>
const secondsAgo = (seconds: number) => new Date(Date.now() - seconds * MS_PER_SECOND).toISOString()
const startedWorking = (seconds: number): SessionDetail => ({
    ...session1,
    items: [{ ...userMessage, at: secondsAgo(seconds) }],
})

const meta = preview.meta({
    title: "Blocks/Sessions/SessionChat",
    component: SessionChat,
    tags: ["autodocs"],
    args: { session: session1, onAnswer: fn(), onOtherAnswer: fn(), onRetry: fn() },
    decorators: [
        (Story) => (
            <div className="flex h-[640px] flex-col">
                <Story />
            </div>
        ),
    ],
})

export const JustStarted = meta.story({
    render: (args) => <SessionChat {...args} session={startedWorking(1)} />,
    play: async ({ canvas }) => {
        await expect(await canvas.findByText(/^Working for/)).toBeVisible()
    },
})

export const NoAnswerYet = meta.story({
    render: (args) => <SessionChat {...args} session={startedWorking(30)} />,
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("No answer from Codex yet")).toBeVisible()
    },
})

export const Working = meta.story({
    args: { session: { ...session1, items: session1.items.slice(-3) } },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText(/^Working for/)).toBeVisible()
    },
})

export const LongThread = meta.story({
    play: async ({ canvas }) => {
        await expect(await canvas.findByText(/^Working for/)).toBeVisible()
        await expect(await canvas.findByText("Context handoff · Claude Code → Codex · gpt-5")).toBeVisible()
        await expect(await canvas.findByText("gpt-5 high → gpt-5 low")).toBeVisible()
        await expect(await canvas.findByText("Context compacted · 186k → 31k")).toBeVisible()
    },
})

export const StepDetail = meta.story({
    args: { session: { ...session1, status: "done", items: session1.items.slice(0, 3) } },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await canvas.findByText("Worked for 1m 3s"))
        await expect(await canvas.findByText("8.2k in · 1.1k out · 6k cached")).toBeVisible()
        await userEvent.click(await canvas.findByText("Read src/auth/LoginForm.tsx"))
        await expect(await canvas.findByText("src/auth/LoginForm.tsx, 212 lines")).toBeVisible()
    },
})

export const NeedsApproval = meta.story({
    args: { session: session2 },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Waiting for approval")).toBeVisible()
        for (const name of ["Allow once", "Always allow", "Reject"]) {
            await expect(canvas.getByRole("button", { name: new RegExp(name) })).toBeVisible()
        }
    },
})

export const NeedsAnswer = meta.story({
    args: { session: session3 },
    play: async ({ canvas, args, userEvent }) => {
        await expect(await canvas.findByText("Waiting for your answer")).toBeVisible()
        await expect(canvas.getByRole("button", { name: /This week/ })).toBeVisible()
        await expect(canvas.getByRole("button", { name: /Last 7 days/ })).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "Other answer…" }))
        await expect(args.onOtherAnswer).toHaveBeenCalled()
    },
})

export const RunnerOffline = meta.story({
    args: { session: session4 },
    play: async ({ canvas }) => {
        await expect(
            await canvas.findByText("The runner is offline. Step details show again when it is back."),
        ).toBeVisible()
        await expect(
            canvas.getByText("The runner is offline. Stop the session or wait for it to come back."),
        ).toBeVisible()
        for (const name of [/Allow once/, /Always allow/, /Reject/]) {
            await expect(canvas.getByRole("button", { name })).toBeDisabled()
        }
    },
})

export const Waiting = meta.story({
    args: { session: session5 },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Waiting for Codex to come online")).toBeVisible()
    },
})

const claudeLimit = session6.items.at(-1) as Extract<TimelineItem, { kind: "error" }>

export const UsageLimitClaude = meta.story({
    args: { session: session6 },
    play: async ({ canvas }) => {
        const text = `Usage limit reached: 5-hour. It resets at ${resetTime(claudeLimit.resets_at as string)}.`
        await expect(await canvas.findByText(text)).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Retry" })).toBeDisabled()
    },
})

export const UsageLimitCodex = meta.story({
    args: {
        session: {
            ...session6,
            agent: session5.agent,
            items: [...session6.items.slice(0, -1), { ...claudeLimit, quota: null, resets_at: null }],
        },
    },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Usage limit reached.")).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Retry" })).toBeEnabled()
    },
})

export const ContextFull = meta.story({
    args: { session: session12 },
    play: async ({ canvas }) => {
        await expect(
            await canvas.findByText("The context window is full. Send /compact or start a new session."),
        ).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Retry" })).toBeEnabled()
    },
})

export const RunnerError = meta.story({
    args: { session: session11 },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("The runner failed the turn: clone failed.")).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Retry" })).toBeEnabled()
    },
})

export const AgentError = meta.story({
    args: {
        session: {
            ...session11,
            items: [
                ...session11.items.slice(0, -1),
                { ...(session11.items.at(-1) as TimelineItem), error: "agent", reason: null } as TimelineItem,
            ],
        },
    },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("The agent failed the turn.")).toBeVisible()
    },
})

export const HandoffFailed = meta.story({
    args: { session: { ...session10, items: session10.items.slice(0, 3) } },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Context handoff failed · Claude Code → Codex")).toBeVisible()
    },
})

export const PlanReady = meta.story({
    args: { session: session7 },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText(/Here is the plan/)).toBeVisible()
    },
})

export const Stopped = meta.story({
    args: { session: session9 },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Sample User stopped the session")).toBeVisible()
    },
})

export const Closed = meta.story({
    args: { session: session10 },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText(/Webhook|webhook/)).toBeVisible()
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const PerfExpandTurn = meta.story({
    tags: ["perf", "!dev"],
    args: { session: { ...session1, items: longThread(PERF_ITEM_COUNT) } },
    play: async ({ canvas }) => {
        const labels = await canvas.findAllByText(/^Worked for/)
        const trigger = labels.at(-1)?.closest("button") as HTMLButtonElement
        const isOpen = () => trigger.getAttribute("aria-expanded") === "true"
        const p95 = await p95ToFrameReady({
            prepare: async () => {
                if (!isOpen()) return
                press(trigger)
                await waitFor(() => expect(isOpen()).toBe(false))
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
