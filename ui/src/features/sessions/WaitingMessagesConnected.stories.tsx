import { fn } from "storybook/test"
import { KeyboardHost } from "@/test/keyboard-host"
import { mockUploads } from "@/test/session-handlers"
import { sampleSessionDetails } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { type PromptEntry, type RunnerRef, type SessionDetail, waitingMessages } from "./sessions-data"
import { WaitingMessagesConnected } from "./WaitingMessagesConnected"

const working = sampleSessionDetails.find(({ session_id }) => session_id === "session-1") as SessionDetail
const idle = sampleSessionDetails.find(({ session_id }) => session_id === "session-3") as SessionDetail
const template = waitingMessages(idle.entries)[0] as PromptEntry

const waiting = (entry_id: string, text: string, queue_position: number, extra: Partial<PromptEntry> = {}) => ({
    ...template,
    entry_id,
    text,
    queue_position,
    ...extra,
})

const messages = [
    waiting("w-1", "Group the failures by country.", 0),
    waiting("w-2", "Then list the three biggest merchants.", 1),
    waiting("w-3", "Draft a summary for the finance channel.", 2),
]

const withMessages = (session: SessionDetail, entries: PromptEntry[]): SessionDetail => ({
    ...session,
    entries: [...session.entries.filter(({ kind }) => kind !== "prompt"), ...entries],
})

const meta = preview.meta({
    title: "Blocks/Sessions/WaitingMessagesConnected",
    component: WaitingMessagesConnected,
    tags: ["autodocs"],
    args: {
        session: withMessages(working, messages),
        workspace: "acme",
        editingId: undefined,
        onEdit: fn(),
        onSteer: fn(async () => undefined),
        onMove: fn(async () => undefined),
        onRemove: fn(async () => undefined),
        onRelease: fn(async () => undefined),
        onFocusComposer: fn(),
    },
    beforeEach({ msw }) {
        msw.use(...mockUploads())
    },
    decorators: [
        (Story) => (
            <div className="@container mx-auto mt-4 min-h-96 w-full max-w-doc p-4">
                <KeyboardHost />
                <Story />
            </div>
        ),
    ],
})

export const Working = meta.story({})

export const KeyboardCommands = meta.story({})

export const RowMenu = meta.story({})

export const Idle = meta.story({
    args: { session: withMessages(idle, messages) },
})

export const Steering = meta.story({
    args: {
        session: withMessages(working, [
            waiting("w-steer", "Use the staging database.", -1, { steer: "requested" }),
            ...messages,
        ]),
    },
})

export const EditingOne = meta.story({
    args: { editingId: "w-2" },
})

const offlineRunner = { ...(working.runner as RunnerRef), is_online: false }

export const SteerRequestedRunnerOffline = meta.story({
    args: {
        session: {
            ...withMessages(working, [waiting("w-steer", "Use the staging database.", 0, { steer: "requested" })]),
            runner: offlineRunner,
        },
    },
})
