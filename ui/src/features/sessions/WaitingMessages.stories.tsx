import type { RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { expect, fn, screen, waitFor, within } from "storybook/test"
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
const REFUSED_NOTE = "Could not steer. It stays in the queue."
const EDGE_TOLERANCE_PX = 8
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

const texts = (items: HTMLElement[]) => items.map((item) => item.textContent ?? "")
const openMenu = async (button: HTMLElement) => {
    button.click()
    return within(await screen.findByRole("menu"))
}

export const Empty = meta.story({
    args: rows([]),
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("list")).toBeNull()
        await expect(canvas.queryByText(/Waiting for/)).toBeNull()
    },
})

export const One = meta.story({
    args: rows([first]),
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("list", { name: "Waiting messages" })).toBeVisible()
        await expect(canvas.getAllByRole("listitem")).toHaveLength(1)
        await expect(canvas.getByText("Now compare it with last week.")).toBeVisible()
        await expect(canvas.queryByText("Queued.")).toBeNull()
    },
})

export const Several = meta.story({
    play: async ({ canvas }) => {
        const items = canvas.getAllByRole("listitem")
        const bubble = items[0]?.querySelector("[data-slot=bubble-content]") as HTMLElement
        const menuButton = within(items[0] as HTMLElement).getByRole("button", { name: "Message actions" })
        await expect(
            Math.abs(menuButton.getBoundingClientRect().right - bubble.getBoundingClientRect().right),
        ).toBeLessThanOrEqual(EDGE_TOLERANCE_PX)
        await expect(items).toHaveLength(3)
        await expect(items[0]).toHaveTextContent("Now compare it with last week.")
        await expect(items[1]).toHaveTextContent("Group the failures by country.")
        await expect(items[2]).toHaveTextContent("Then list the three biggest merchants.")
        await expect(canvas.queryByText("Queued.")).toBeNull()
    },
})

export const LongWithFiles = meta.story({
    args: rows([waiting("w-long", LONG_TEXT, 0, { attachments: withFiles.attachments }), ...sorted.slice(1)]),
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Show more")).toBeVisible()
        await expect(canvas.getByText("safari-15.png")).toBeVisible()
        await expect(canvas.getByText("console.log")).toBeVisible()
    },
})

export const Held = meta.story({
    args: { isHeld: true, isWorking: false },
    play: async ({ args, canvas, userEvent }) => {
        await expect(canvas.getByText("Held after the stop.")).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "Send waiting messages" }))
        await expect(args.onRelease).toHaveBeenCalled()
    },
})

export const NotHeld = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.queryByText("Held after the stop.")).toBeNull()
        await expect(canvas.queryByRole("button", { name: "Send waiting messages" })).toBeNull()
    },
})

export const RunnerOffline = meta.story({
    args: { runner: offline, isWorking: false, ...rows(sorted, false) },
    play: async ({ canvas }) => {
        await expect(canvas.getAllByText("Waiting for Codex's runner.")).toHaveLength(1)
        await expect(canvas.getAllByRole("listitem")).toHaveLength(3)
    },
})

export const Steering = meta.story({
    args: rows([waiting("w-steer", "Use the staging database.", -1, { steer: "requested" }), ...sorted]),
    play: async ({ canvas, userEvent }) => {
        const [steering, next] = canvas.getAllByRole("listitem") as [HTMLElement, HTMLElement]
        await expect(canvas.getAllByText("Steering…")).toHaveLength(1)
        await expect(within(steering).queryByRole("button", { name: "Message actions" })).toBeNull()
        await expect(steering).not.toHaveAttribute("tabindex")
        await expect(within(next).getByRole("button", { name: "Message actions" })).toBeVisible()
        await userEvent.pointer({ keys: "[MouseRight]", target: steering })
        await expect(screen.queryByRole("menu")).toBeNull()
    },
})

export const SteerNotInFlight = meta.story({
    args: {
        runner: offline,
        isWorking: false,
        ...rows([waiting("w-steer", "Use the staging database.", -1, { steer: "requested" })], false),
    },
    play: async ({ canvas }) => {
        await expect(canvas.queryByText("Steering…")).toBeNull()
        await expect(canvas.getByRole("button", { name: "Message actions" })).toBeVisible()
    },
})

export const Refused = meta.story({
    args: rows([waiting("w-refused", "Use the staging database.", -1, { steer: "refused" }), ...sorted]),
    play: async ({ canvas }) => {
        await expect(canvas.getAllByText(REFUSED_NOTE)).toHaveLength(1)
        await expect(canvas.queryByText("Steering…")).toBeNull()
        await expect(canvas.getAllByRole("button", { name: "Message actions" })).toHaveLength(4)
    },
})

export const Editing = meta.story({
    args: { editingId: "w-2" },
    play: async ({ canvas }) => {
        const items = canvas.getAllByRole("listitem")
        await expect(canvas.getAllByText("Editing below.")).toHaveLength(1)
        await expect(items[1]).toHaveTextContent("Editing below.")
        await expect(getComputedStyle(canvas.getByText("Editing below.")).textAlign).toBe("right")
    },
})

const crowded = rows([
    waiting("w-steer", "Use the staging database.", -3, { steer: "requested" }),
    waiting("w-refused", "Check the retry path.", -2, { steer: "refused" }),
    waiting("w-long", LONG_TEXT, -1, { attachments: withFiles.attachments }),
    ...sorted,
])

export const FitsWithoutHorizontalScroll = meta.story({
    args: crowded,
    play: async ({ canvas }) => {
        const list = canvas.getByRole("list")
        await expect(list.scrollWidth).toBe(list.clientWidth)
        await expect(getComputedStyle(canvas.getByText("Steering…")).textAlign).toBe("right")
    },
})

export const FitsWithoutHorizontalScrollMobile = meta.story({
    args: crowded,
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: FitsWithoutHorizontalScroll.input.play,
})

export const MenuFirst = meta.story({
    play: async ({ canvas }) => {
        const menu = await openMenu(canvas.getAllByRole("button", { name: "Message actions" })[0] as HTMLElement)
        await expect(texts(menu.getAllByRole("menuitem"))).toEqual([
            "Steer nowCtrl+Enter",
            "Edit messageEnter",
            "Move message downAlt+↓",
            "Remove messageCtrl+Backspace",
        ])
    },
})

export const MenuLast = meta.story({
    play: async ({ canvas }) => {
        const menu = await openMenu(canvas.getAllByRole("button", { name: "Message actions" })[2] as HTMLElement)
        await expect(menu.queryByRole("menuitem", { name: /^Move message down/ })).toBeNull()
        await expect(menu.getByRole("menuitem", { name: /^Move message up/ })).toBeVisible()
    },
})

export const MenuOnly = meta.story({
    args: rows([first]),
    play: async ({ canvas }) => {
        const menu = await openMenu(canvas.getByRole("button", { name: "Message actions" }))
        await expect(menu.queryByRole("menuitem", { name: /^Move message/ })).toBeNull()
        await expect(menu.getByRole("menuitem", { name: /^Steer now/ })).toBeVisible()
    },
})

export const MenuIdle = meta.story({
    args: { isWorking: false, ...rows(sorted, false) },
    play: async ({ canvas }) => {
        const menu = await openMenu(canvas.getAllByRole("button", { name: "Message actions" })[1] as HTMLElement)
        await expect(menu.queryByRole("menuitem", { name: /^Steer now/ })).toBeNull()
        await expect(menu.getByRole("menuitem", { name: /^Edit message/ })).toBeVisible()
    },
})

export const RightClickMenu = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.pointer({ keys: "[MouseRight]", target: canvas.getAllByRole("listitem")[1] })
        const menu = within(await screen.findByRole("menu"))
        await expect(menu.getByRole("menuitem", { name: /^Edit message/ })).toBeVisible()
        await userEvent.keyboard("{Escape}")
        await waitFor(() => expect(screen.queryByRole("menu")).toBeNull())
    },
})

export const RowFocus = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.tab()
        await expect(canvas.getAllByRole("listitem")[0]).toHaveFocus()
        await expect(args.onFocusChange).toHaveBeenLastCalledWith("w-1")
        await userEvent.tab()
        await userEvent.tab()
        await expect(canvas.getAllByRole("listitem")[1]).toHaveFocus()
        await expect(args.onFocusChange).toHaveBeenLastCalledWith("w-2")
    },
})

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
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Message actions" })
        const p95 = await p95ToFrameReady({
            prepare: () => {
                if (trigger.getAttribute("aria-expanded") === "true") press(trigger)
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})
