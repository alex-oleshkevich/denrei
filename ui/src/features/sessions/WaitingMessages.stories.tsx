import type { RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { fn } from "storybook/test"
import { mockUploads } from "@/test/session-handlers"
import { sampleSessionDetails } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { type PromptEntry, type RunnerRef, type SessionDetail, waitingMessages } from "./sessions-data"
import { WaitingMessages } from "./WaitingMessages"

const session = sampleSessionDetails.find(({ session_id }) => session_id === "session-3") as SessionDetail
const first = waitingMessages(session.entries)[0] as PromptEntry
const withFiles = sampleSessionDetails
    .flatMap(({ entries }) => entries)
    .find((entry): entry is PromptEntry => entry.kind === "prompt" && entry.attachments.length > 0) as PromptEntry
const offline: RunnerRef = { runner_id: "runner-3", name: "ci-box-3", is_online: false }
const online: RunnerRef = { runner_id: "runner-1", name: "laptop", is_online: true }
const LONG_TEXT = "Check the retry path when the card network times out. ".repeat(24)

const waiting = (entry_id: string, text: string, queue_position: number, extra: Partial<PromptEntry> = {}) => ({
    ...first,
    entry_id,
    text,
    queue_position,
    ...extra,
})

const several = [
    waiting("w-3", "Then list the three biggest merchants.", 2),
    waiting("w-1", "Now compare it with last week.", 0),
    waiting("w-2", "Group the failures by country.", 1),
]
const sorted = waitingMessages(several)
const onSelect = fn()

const rowActions =
    (messages: readonly PromptEntry[], canSteer: boolean) =>
    (message: PromptEntry): RowMenuAction[] => {
        const index = messages.findIndex(({ entry_id }) => entry_id === message.entry_id)
        const actions: RowMenuAction[] = []
        if (canSteer) actions.push({ id: "steer", label: "Steer now", shortcut: "Ctrl+Enter", onSelect })
        actions.push({ id: "edit", label: "Edit message", shortcut: "Enter", movesFocus: true, onSelect })
        if (index > 0) actions.push({ id: "up", label: "Move message up", shortcut: "Alt+↑", onSelect })
        if (index < messages.length - 1)
            actions.push({ id: "down", label: "Move message down", shortcut: "Alt+↓", onSelect })
        actions.push(
            { type: "separator", id: "separator" },
            { id: "remove", label: "Remove message", shortcut: "Ctrl+Backspace", destructive: true, onSelect },
        )
        return actions
    }

const rows = (messages: readonly PromptEntry[], canSteer = true) => ({
    messages,
    getActions: rowActions(messages, canSteer),
})

const meta = preview.meta({
    title: "Blocks/Sessions/WaitingMessages",
    component: WaitingMessages,
    tags: ["autodocs"],
    args: {
        ...rows(sorted),
        runner: online,
        agentName: "Codex",
        workspace: "acme",
        editingId: undefined,
        isWorking: true,
        isClosed: false,
        isHeld: false,
        onRelease: fn(),
        onFocusChange: fn(),
    },
    beforeEach({ msw }) {
        msw.use(...mockUploads())
    },
    decorators: [
        (Story) => (
            <div className="@container mx-auto mt-4 min-h-96 w-full max-w-doc p-4">
                <Story />
            </div>
        ),
    ],
})

export const Empty = meta.story({
    args: rows([]),
})

export const One = meta.story({
    args: rows([first]),
})

export const Several = meta.story({})

export const LongWithFiles = meta.story({
    args: rows([waiting("w-long", LONG_TEXT, 0, { attachments: withFiles.attachments }), ...sorted.slice(1)]),
})

export const Held = meta.story({
    args: { isHeld: true, isWorking: false },
})

export const NotHeld = meta.story({})

export const RunnerOffline = meta.story({
    args: { runner: offline, isWorking: false, ...rows(sorted, false) },
})

export const Steering = meta.story({
    args: rows([waiting("w-steer", "Use the staging database.", -1, { steer: "requested" }), ...sorted]),
})

export const SteerNotInFlight = meta.story({
    args: {
        runner: offline,
        isWorking: false,
        isClosed: false,
        ...rows([waiting("w-steer", "Use the staging database.", -1, { steer: "requested" })], false),
    },
})

export const Refused = meta.story({
    args: rows([waiting("w-refused", "Use the staging database.", -1, { steer: "refused" }), ...sorted]),
})

export const Editing = meta.story({
    args: { editingId: "w-2" },
})

const crowded = rows([
    waiting("w-steer", "Use the staging database.", -3, { steer: "requested" }),
    waiting("w-refused", "Check the retry path.", -2, { steer: "refused" }),
    waiting("w-long", LONG_TEXT, -1, { attachments: withFiles.attachments }),
    ...sorted,
])

export const FitsWithoutHorizontalScroll = meta.story({
    args: crowded,
})

export const FitsWithoutHorizontalScrollMobile = meta.story({
    args: crowded,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const MenuFirst = meta.story({})

export const MenuLast = meta.story({})

export const MenuOnly = meta.story({
    args: rows([first]),
})

export const MenuIdle = meta.story({
    args: { isWorking: false, ...rows(sorted, false) },
})

export const RightClickMenu = meta.story({})

export const RowFocus = meta.story({})

export const Dark = meta.story({
    args: rows([waiting("w-refused", "Use the staging database.", -1, { steer: "refused" }), ...sorted]),
    globals: { theme: "dark" },
})

export const Mobile = meta.story({
    args: rows([
        waiting("w-steer", "Use the staging database.", -2, { steer: "requested" }),
        waiting("w-long", LONG_TEXT, -1, { attachments: withFiles.attachments }),
        ...sorted,
    ]),
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const PerfOpenRowMenu = meta.story({
    tags: ["perf", "!dev"],
    args: rows([first]),
})
