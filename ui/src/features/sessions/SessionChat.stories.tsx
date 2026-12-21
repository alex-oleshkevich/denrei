import { fn } from "storybook/test"
import { mockUploads } from "@/test/session-handlers"
import { activeTools, epicLookup, longThread, sampleSessionDetails } from "@/test/session-samples"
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
})

export const NoAnswerYet = meta.story({
    render: (args) => <SessionChat {...args} session={startedRunning(30)} />,
})

export const Running = meta.story({})

export const GroupedTools = meta.story({
    args: { session: { ...session1, status: "idle", entries: epicLookup } },
})

export const RunningWithFailure = meta.story({
    args: { session: { ...session1, entries: [firstPrompt, ...activeTools] } },
})

export const Idle = meta.story({
    args: { session: sessionNamed("session-6") },
})

export const ManyPeople = meta.story({
    args: {
        session: { ...session1, entries: session1.entries.filter((entry) => entry.kind === "prompt").slice(0, 3) },
    },
})

export const EarlierNotShown = meta.story({
    args: { session: { ...session1, has_earlier: true, entries: session1.entries.slice(0, 2) } },
})

export const LongThread = meta.story({
    args: { session: { ...session1, entries: longThread(PERF_ENTRY_COUNT) } },
})

export const Asking = meta.story({
    args: { session: sessionNamed("session-2") },
})

export const QueuedPromptStaysOutOfTimeline = meta.story({
    args: { session: sessionNamed("session-3") },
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
})

export const RunnerOfflineApproval = meta.story({
    args: { session: { ...sessionNamed("session-2"), runner: sessionNamed("session-3").runner } },
})

export const Errored = meta.story({
    args: { session: sessionNamed("session-4") },
})

export const ContextFull = meta.story({
    args: { session: sessionNamed("session-5") },
})

export const Closed = meta.story({
    args: { session: sessionNamed("session-7") },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const PerfOpenTool = meta.story({
    tags: ["perf", "!dev"],
    args: { session: { ...session1, entries: longThread(PERF_ENTRY_COUNT) } },
})
