import { INTERACTION_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { expect, fn, waitFor } from "storybook/test"
import { mockUploads } from "@/test/session-handlers"
import { longThread, sampleSessionDetails } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionChat } from "./SessionChat"
import type { SessionDetail, SessionEntry } from "./sessions-data"

const PERF_ENTRY_COUNT = 2000
const MS_PER_SECOND = 1000
const sessionNamed = (id: string) => sampleSessionDetails.find((session) => session.session_id === id) as SessionDetail
const session1 = sessionNamed("session-1")

const firstPrompt = session1.entries[0] as Extract<SessionEntry, { kind: "prompt" }>
const secondsAgo = (seconds: number) => new Date(Date.now() - seconds * MS_PER_SECOND).toISOString()
const startedRunning = (seconds: number): SessionDetail => ({
    ...session1,
    entries: [{ ...firstPrompt, at: secondsAgo(seconds) }],
})

const meta = preview.meta({
    title: "Blocks/Sessions/SessionChat",
    component: SessionChat,
    tags: ["autodocs"],
    args: { session: session1, workspace: "acme", onAnswer: fn() },
    beforeEach({ msw }) {
        msw.use(...mockUploads())
    },
    decorators: [
        (Story) => (
            <div className="flex h-[640px] flex-col">
                <Story />
            </div>
        ),
    ],
})

export const JustStarted = meta.story({
    render: (args) => <SessionChat {...args} session={startedRunning(3)} />,
    play: async ({ canvas }) => {
        await expect(await canvas.findByText(/^Working for [34]s$/)).toBeVisible()
        await expect(canvas.getByText(/Login button does nothing on Safari 15/)).toBeVisible()
    },
})

export const NoAnswerYet = meta.story({
    render: (args) => <SessionChat {...args} session={startedRunning(30)} />,
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("No answer from Claude Code yet")).toBeVisible()
    },
})

export const Running = meta.story({
    play: async ({ canvas }) => {
        await expect(await canvas.findByText(/^Working for/)).toBeVisible()
        await expect((await canvas.findAllByText("Run pnpm vitest run src/auth")).length).toBeGreaterThan(0)
    },
})

export const Idle = meta.story({
    args: { session: sessionNamed("session-6") },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText(/The checklist is now called/)).toBeVisible()
        await expect(canvas.queryByText(/^Working for/)).toBeNull()
    },
})

export const ManyPeople = meta.story({
    args: {
        session: { ...session1, entries: session1.entries.filter((entry) => entry.kind === "prompt").slice(0, 3) },
    },
    play: async ({ canvas }) => {
        for (const author of new Set(
            session1.entries.flatMap((entry) => (entry.kind === "prompt" ? [entry.author.name] : [])),
        ))
            await expect((await canvas.findAllByText(author)).length).toBeGreaterThan(0)
    },
})

export const EarlierNotShown = meta.story({
    args: { session: { ...session1, has_earlier: true, entries: session1.entries.slice(0, 2) } },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Earlier activity is not shown.")).toBeVisible()
    },
})

export const LongThread = meta.story({
    args: { session: { ...session1, entries: longThread(PERF_ENTRY_COUNT) } },
    play: async ({ canvas, canvasElement }) => {
        await expect(await canvas.findByText(/^Working for/)).toBeVisible()
        const scroller = canvasElement.querySelector("[role=log]")?.parentElement as HTMLElement
        await waitFor(() => expect(scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight).toBeLessThan(2))
    },
})

export const Asking = meta.story({
    args: { session: sessionNamed("session-2") },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Waiting for approval")).toBeVisible()
        for (const name of ["Allow once", "Always allow", "Reject"]) {
            await expect(canvas.getByRole("button", { name: new RegExp(name) })).toBeVisible()
        }
    },
})

export const QueuedPromptStaysOutOfTimeline = meta.story({
    args: { session: sessionNamed("session-3") },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText(/Card declines are 62% of failures/)).toBeVisible()
        await expect(canvas.queryByText("Now compare it with last week.")).toBeNull()
    },
})

export const OrderedBySentTime = meta.story({
    args: {
        session: {
            ...sessionNamed("session-3"),
            entries: [
                { kind: "reply", entry_id: "late", text: "Sent last.", at: secondsAgo(60), sent_at: secondsAgo(10) },
                { kind: "reply", entry_id: "early", text: "Sent first.", at: secondsAgo(5), sent_at: secondsAgo(30) },
            ],
        },
    },
    play: async ({ canvas }) => {
        const [first, second] = await canvas.findAllByText(/^Sent (first|last)\.$/)
        await expect(first).toHaveTextContent("Sent first.")
        await expect(second).toHaveTextContent("Sent last.")
    },
})

export const RunnerOfflineApproval = meta.story({
    args: { session: { ...sessionNamed("session-2"), runner: sessionNamed("session-3").runner } },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Claude Code is offline. Answer when it connects.")).toBeVisible()
        await expect(canvas.getByRole("button", { name: /Allow once/ })).toBeDisabled()
    },
})

export const Errored = meta.story({
    args: { session: sessionNamed("session-4") },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText(/^Usage limit reached\. It resets at/)).toBeVisible()
    },
})

export const ContextFull = meta.story({
    args: { session: sessionNamed("session-5") },
    play: async ({ canvas }) => {
        await expect(
            await canvas.findByText("The context window is full. Send /compact or start a new session."),
        ).toBeVisible()
    },
})

export const Closed = meta.story({
    args: { session: sessionNamed("session-7") },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText(/Retries now wait/)).toBeVisible()
        await expect(canvas.queryByText(/^Working for|^No answer from/)).toBeNull()
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const PerfOpenTool = meta.story({
    tags: ["perf", "!dev"],
    args: { session: { ...session1, entries: longThread(PERF_ENTRY_COUNT) } },
    play: async ({ canvas }) => {
        const labels = await canvas.findAllByText("Read src/auth/LoginForm.tsx")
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
