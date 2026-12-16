import { expect, fn, screen, waitFor, within } from "storybook/test"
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

const rowOf = (canvasElement: HTMLElement, entry_id: string) =>
    canvasElement.querySelector(`[data-message-id="${entry_id}"]`) as HTMLElement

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

export const Working = meta.story({
    play: async ({ canvas, canvasElement }) => {
        await expect(canvas.getAllByRole("listitem")).toHaveLength(3)
        await expect(rowOf(canvasElement, "w-1")).toBeVisible()
    },
})

export const KeyboardCommands = meta.story({
    play: async ({ args, canvasElement, userEvent }) => {
        rowOf(canvasElement, "w-2").focus()
        await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}")
        await waitFor(() => expect(args.onMove).toHaveBeenCalledWith("w-2", 0))
        await userEvent.keyboard("{Enter}")
        await waitFor(() => expect(args.onEdit).toHaveBeenCalledWith(expect.objectContaining({ entry_id: "w-2" })))
        await userEvent.keyboard("{Control>}{Backspace}{/Control}")
        await waitFor(() => expect(args.onRemove).toHaveBeenCalledWith("w-2"))
        rowOf(canvasElement, "w-3").focus()
        await userEvent.keyboard("{Control>}{Enter}{/Control}")
        await waitFor(() => expect(args.onSteer).toHaveBeenCalledWith("w-3"))
    },
})

export const RowMenu = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        const [first] = canvas.getAllByRole("listitem") as [HTMLElement]
        await userEvent.click(within(first).getByRole("button", { name: "Message actions" }))
        const menu = within(await screen.findByRole("menu"))
        await expect(menu.queryByRole("menuitem", { name: /^Move message up/ })).toBeNull()
        await userEvent.click(menu.getByRole("menuitem", { name: /^Move message down/ }))
        await expect(args.onMove).toHaveBeenCalledWith("w-1", 1)
    },
})

export const Idle = meta.story({
    args: { session: withMessages(idle, messages) },
    play: async ({ canvas, userEvent }) => {
        const [first] = canvas.getAllByRole("listitem") as [HTMLElement]
        await userEvent.click(within(first).getByRole("button", { name: "Message actions" }))
        const menu = within(await screen.findByRole("menu"))
        await expect(menu.queryByRole("menuitem", { name: /^Steer now/ })).toBeNull()
        await expect(menu.getByRole("menuitem", { name: /^Edit message/ })).toBeVisible()
    },
})

export const Steering = meta.story({
    args: {
        session: withMessages(working, [
            waiting("w-steer", "Use the staging database.", -1, { steer: "requested" }),
            ...messages,
        ]),
    },
    play: async ({ canvas, canvasElement }) => {
        await expect(canvas.getByText("Steering…")).toBeVisible()
        await expect(rowOf(canvasElement, "w-steer")).not.toHaveAttribute("tabindex")
    },
})

export const EditingOne = meta.story({
    args: { editingId: "w-2" },
    play: async ({ canvas, userEvent }) => {
        await expect(canvas.getByText("Editing below.")).toBeVisible()
        const [first, edited] = canvas.getAllByRole("listitem") as [HTMLElement, HTMLElement]
        await userEvent.click(within(edited).getByRole("button", { name: "Message actions" }))
        const editedMenu = within(await screen.findByRole("menu"))
        await expect(
            editedMenu.queryByRole("menuitem", { name: /^(Steer now|Edit message|Remove message)/ }),
        ).toBeNull()
        await expect(editedMenu.getByRole("menuitem", { name: /^Move message up/ })).toBeVisible()
        await userEvent.keyboard("{Escape}")
        await userEvent.click(within(first).getByRole("button", { name: "Message actions" }))
        const otherMenu = within(await screen.findByRole("menu"))
        await expect(otherMenu.getByRole("menuitem", { name: /^Steer now/ })).toBeVisible()
        await expect(otherMenu.getByRole("menuitem", { name: /^Remove message/ })).toBeVisible()
        await expect(otherMenu.queryByRole("menuitem", { name: /^Edit message/ })).toBeNull()
    },
})

const offlineRunner = { ...(working.runner as RunnerRef), is_online: false }

export const SteerRequestedRunnerOffline = meta.story({
    args: {
        session: {
            ...withMessages(working, [waiting("w-steer", "Use the staging database.", 0, { steer: "requested" })]),
            runner: offlineRunner,
        },
    },
    play: async ({ canvas, userEvent }) => {
        await expect(canvas.queryByText("Steering…")).toBeNull()
        await expect(canvas.getByText("Waiting for Claude Code's runner.")).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "Message actions" }))
        const menu = within(await screen.findByRole("menu"))
        await expect(menu.getByRole("menuitem", { name: /^Edit message/ })).toBeVisible()
        await expect(menu.queryByRole("menuitem", { name: /^Steer now/ })).toBeNull()
    },
})
