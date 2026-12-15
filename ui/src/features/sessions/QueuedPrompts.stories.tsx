import { expect } from "storybook/test"
import { mockUploads } from "@/test/session-handlers"
import { sampleSessionDetails } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { type PromptEntry, queuedPrompts, type RunnerRef, type SessionDetail } from "./sessions-data"
import { QueuedPrompts } from "./timeline-items"

const queued = queuedPrompts(
    (sampleSessionDetails.find((session) => session.session_id === "session-3") as SessionDetail).entries,
)
const first = queued[0] as PromptEntry
const offline: RunnerRef = { runner_id: "runner-3", name: "ci-box-3", is_online: false }
const online: RunnerRef = { runner_id: "runner-1", name: "laptop", is_online: true }

const meta = preview.meta({
    title: "Blocks/Sessions/QueuedPrompts",
    component: QueuedPrompts,
    tags: ["autodocs"],
    args: { entries: queued, runner: online, agentName: "Codex", workspace: "acme" },
    beforeEach({ msw }) {
        msw.use(...mockUploads())
    },
    decorators: [
        (Story) => (
            <div className="@container mx-auto w-full max-w-doc p-4">
                <Story />
            </div>
        ),
    ],
})

export const RunnerOnline = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Now compare it with last week.")).toBeVisible()
        await expect(canvas.getByText("Queued.")).toBeVisible()
    },
})

export const RunnerOffline = meta.story({
    args: { runner: offline },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Waiting for Codex's runner.")).toBeVisible()
    },
})

export const Several = meta.story({
    args: {
        entries: [first, { ...first, entry_id: "s3-e4", text: "Then list the three biggest merchants." }],
    },
    play: async ({ canvas }) => {
        await expect(canvas.getAllByText("Queued.")).toHaveLength(2)
    },
})

export const Empty = meta.story({
    args: { entries: [] },
    play: async ({ canvas }) => {
        await expect(canvas.queryByText("Queued.")).toBeNull()
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
