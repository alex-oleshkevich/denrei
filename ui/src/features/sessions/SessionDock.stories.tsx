import type { StoryContext } from "@storybook/react-vite"
import { delay, http } from "msw"
import { expect, fn, screen, waitFor, within } from "storybook/test"
import { ApiError } from "@/lib/api"
import { fileOf, MIB, pasteFiles, pixelPng } from "@/test/attachment-files"
import { KeyboardHost } from "@/test/keyboard-host"
import { CONFLICT, mockUploads } from "@/test/session-handlers"
import { sampleAgentChoices, sampleSessionDetails } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionDock } from "./SessionDock"
import { type PromptEntry, type RunnerChoice, type SessionDetail, waitingMessages } from "./sessions-data"

const sessionNamed = (id: string) => sampleSessionDetails.find((session) => session.session_id === id) as SessionDetail
const runnerChoiceOf = (session: SessionDetail): RunnerChoice | undefined => {
    const runner = sampleAgentChoices.find((agent) => agent.user_id === session.agent?.user_id)?.runner
    return runner && runner.runner_id === session.runner?.runner_id ? runner : undefined
}

const MAX_ATTACHMENTS = 10
const posted = fn()

const running = sessionNamed("session-1")
const waiting = waitingMessages(sessionNamed("session-3").entries)[0] as PromptEntry
const withWaiting: SessionDetail = { ...running, entries: [...running.entries, waiting] }
const takenWhileEditing = () => Promise.reject(new ApiError(CONFLICT, "The agent already took this message.", {}, null))

const meta = preview.meta({
    title: "Blocks/Sessions/SessionDock",
    component: SessionDock,
    tags: ["autodocs"],
    args: {
        session: sessionNamed("session-6"),
        workspace: "acme",
        runnerChoice: runnerChoiceOf(sessionNamed("session-6")),
        editing: undefined,
        onSend: fn(async () => undefined),
        onUpdate: fn(async () => undefined),
        onEditEnd: fn(),
        onSetOptions: fn(),
    },
    beforeEach({ msw }) {
        posted.mockClear()
        localStorage.removeItem("session-send-mode")
        msw.use(...mockUploads(posted, "broken.png"))
    },
    decorators: [
        (Story) => (
            <div className="@container/panel mx-auto w-full max-w-doc">
                <Story />
            </div>
        ),
    ],
})

export const Idle = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await expect(canvas.getByRole("button", { name: "Send" })).toBeDisabled()
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Go ahead{Enter}")
        await expect(args.onSend).toHaveBeenCalledWith({ text: "Go ahead", file_ids: [] })
    },
})

export const SendFails = meta.story({
    args: { onSend: fn(() => Promise.reject(new Error("failed"))) },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Try again{Enter}")
        await waitFor(() => expect(args.onSend).toHaveBeenCalledTimes(1))
        await expect(canvas.getByRole("textbox", { name: "Message" })).toHaveValue("Try again")
    },
})

export const Running = meta.story({
    args: { session: sessionNamed("session-1"), runnerChoice: runnerChoiceOf(sessionNamed("session-1")) },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Also check iOS 15{Enter}")
        await expect(args.onSend).toHaveBeenCalledWith({ text: "Also check iOS 15", file_ids: [], mode: "queue" })
    },
})

const SEND_TO_QUEUE = { name: "Send to queue" }
const SEND_AS_STEER = { name: "Send as steer" }

export const RunningSendsToQueue = meta.story({
    args: { session: running, runnerChoice: runnerChoiceOf(running) },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Next{Enter}")
        await expect(args.onSend).toHaveBeenCalledWith({ text: "Next", file_ids: [], mode: "queue" })
        await expect(canvas.getByRole("button", SEND_TO_QUEUE)).toBeVisible()
    },
})

export const SendMenuPicksSteer = meta.story({
    args: { session: running, runnerChoice: runnerChoiceOf(running) },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Use the staging database")
        await userEvent.pointer({ keys: "[MouseRight]", target: canvas.getByRole("button", SEND_TO_QUEUE) })
        const menu = within(await screen.findByRole("menu"))
        await expect(menu.getByRole("menuitem", SEND_TO_QUEUE)).toHaveTextContent(/^Send to queue$/)
        await expect(menu.getByRole("menuitem", { name: /^Send as steer.+Shift/ })).toBeVisible()
        await userEvent.click(menu.getByRole("menuitem", { name: /^Send as steer/ }))
        await expect(args.onSend).toHaveBeenCalledWith({
            text: "Use the staging database",
            file_ids: [],
            mode: "steer",
        })
        await expect(localStorage.getItem("session-send-mode")).toBe("steer")
        await expect(await canvas.findByRole("button", SEND_AS_STEER)).toBeVisible()
    },
})

export const OtherModeOnce = meta.story({
    decorators: [
        (Story) => (
            <>
                <KeyboardHost />
                <Story />
            </>
        ),
    ],
    args: { session: running, runnerChoice: runnerChoiceOf(running) },
    beforeEach: () => localStorage.setItem("session-send-mode", "steer"),
    play: async ({ canvas, args, userEvent }) => {
        await expect(canvas.getByRole("button", SEND_AS_STEER)).toBeVisible()
        await userEvent.click(canvas.getByRole("textbox", { name: "Message" }))
        await userEvent.keyboard("Just this once{Control>}{Shift>}{Enter}{/Shift}{/Control}")
        await waitFor(() =>
            expect(args.onSend).toHaveBeenCalledWith({ text: "Just this once", file_ids: [], mode: "queue" }),
        )
        await expect(localStorage.getItem("session-send-mode")).toBe("steer")
    },
})

export const IdleHasNoSendMenu = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Go ahead")
        await userEvent.pointer({ keys: "[MouseRight]", target: canvas.getByRole("button", { name: "Send" }) })
        await expect(screen.queryByRole("menu")).toBeNull()
        await userEvent.keyboard("{Enter}")
        await expect(args.onSend).toHaveBeenCalledWith({ text: "Go ahead", file_ids: [] })
    },
})

export const EditingWaitingMessage = meta.story({
    args: { session: withWaiting, runnerChoice: runnerChoiceOf(running), editing: waiting },
    play: async ({ canvas, args, userEvent }) => {
        const field = canvas.getByRole("textbox", { name: "Message" })
        await waitFor(() => expect(field).toHaveValue(waiting.text))
        await expect(canvas.getByRole("button", { name: "Cancel" })).toBeVisible()
        await userEvent.clear(field)
        await userEvent.type(field, "Compare it with the month before")
        await userEvent.click(canvas.getByRole("button", { name: "Update message" }))
        await expect(args.onUpdate).toHaveBeenCalledWith(waiting.entry_id, {
            text: "Compare it with the month before",
            file_ids: [],
        })
        await waitFor(() => expect(args.onEditEnd).toHaveBeenCalled())
        await expect(args.onSend).not.toHaveBeenCalled()
    },
})

export const CancelEditing = meta.story({
    args: { session: withWaiting, runnerChoice: runnerChoiceOf(running), editing: waiting },
    play: async ({ canvas, args, userEvent }) => {
        const field = canvas.getByRole("textbox", { name: "Message" })
        await waitFor(() => expect(field).toHaveValue(waiting.text))
        await userEvent.click(canvas.getByRole("button", { name: "Cancel" }))
        await expect(field).toHaveValue("")
        await expect(args.onEditEnd).toHaveBeenCalled()
        await expect(args.onUpdate).not.toHaveBeenCalled()
    },
})

export const NoSendMenuWhileEditing = meta.story({
    args: { session: withWaiting, runnerChoice: runnerChoiceOf(running), editing: waiting },
    play: async ({ canvas, userEvent }) => {
        const update = canvas.getByRole("button", { name: "Update message" })
        await waitFor(() => expect(update).toBeEnabled())
        await userEvent.pointer({ keys: "[MouseRight]", target: update })
        await expect(screen.queryByRole("menu")).toBeNull()
    },
})

export const UpdateRejected = meta.story({
    args: {
        session: withWaiting,
        runnerChoice: runnerChoiceOf(running),
        editing: waiting,
        onUpdate: fn(takenWhileEditing),
    },
    play: async ({ canvas, args, userEvent }) => {
        const field = canvas.getByRole("textbox", { name: "Message" })
        await waitFor(() => expect(field).toHaveValue(waiting.text))
        await userEvent.type(field, " today")
        await userEvent.click(canvas.getByRole("button", { name: "Update message" }))
        await waitFor(() => expect(args.onEditEnd).toHaveBeenCalled())
        await expect(field).toHaveValue(`${waiting.text} today`)
    },
})

export const RunnerOfflineHasNoSendMenu = meta.story({
    args: { session: { ...running, runner: sessionNamed("session-3").runner }, runnerChoice: undefined },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Queue it")
        await userEvent.pointer({ keys: "[MouseRight]", target: canvas.getByRole("button", { name: "Send" }) })
        await expect(screen.queryByRole("menu")).toBeNull()
        await userEvent.keyboard("{Enter}")
        await expect(args.onSend).toHaveBeenCalledWith({ text: "Queue it", file_ids: [] })
    },
})

export const Asking = meta.story({
    args: { session: sessionNamed("session-2"), runnerChoice: runnerChoiceOf(sessionNamed("session-2")) },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("textbox", { name: "Message" })).toBeEnabled()
        await expect(canvas.queryByText(/waiting for approval/)).toBeNull()
    },
})

export const RunnerOffline = meta.story({
    args: { session: sessionNamed("session-3"), runnerChoice: runnerChoiceOf(sessionNamed("session-3")) },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Model: gpt-5" })).toBeDisabled()
        await expect(canvas.getByRole("button", { name: "Effort: medium" })).toBeDisabled()
    },
})

export const ChangeModel = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Model: sonnet-4.5" }))
        await userEvent.click(await screen.findByRole("option", { name: "opus-4.5" }))
        await expect(args.onSetOptions).toHaveBeenCalledWith({ model: "opus-4.5", effort: "medium" })
    },
})

export const Closed = meta.story({
    args: { session: sessionNamed("session-7"), runnerChoice: undefined },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("This session is closed.")).toBeVisible()
        await expect(canvas.getByRole("link", { name: "New session" })).toHaveAttribute("href", "/acme/sessions/new")
        await expect(canvas.queryByRole("textbox", { name: "Message" })).toBeNull()
    },
})

export const LongText = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(
            canvas.getByRole("textbox", { name: "Message" }),
            "A long message that wraps over several lines so the field grows with its content. ".repeat(3),
        )
    },
})

export const SlashMenu = meta.story({
    decorators: [
        (Story) => (
            <div className="pt-24">
                <Story />
            </div>
        ),
    ],
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "/rev")
        await expect(canvas.getAllByRole("option")).toHaveLength(1)
    },
})

export const SlashSelect = meta.story({
    play: async ({ canvas, userEvent }) => {
        const field = canvas.getByRole("textbox", { name: "Message" })
        await userEvent.type(field, "/rev")
        await expect(canvas.getAllByRole("option")).toHaveLength(1)
        await userEvent.keyboard("{Enter}")
        await expect(field).toHaveValue("/review ")
    },
})

const messageField = (canvas: Pick<typeof screen, "getByRole">) => canvas.getByRole("textbox", { name: "Message" })

const attachNotes = async ({
    canvas,
    canvasElement,
    userEvent,
}: Pick<StoryContext, "canvas" | "canvasElement" | "userEvent">) => {
    await userEvent.click(messageField(canvas))
    await pasteFiles(userEvent, [pixelPng("pasted.png")])
    await userEvent.upload(
        canvasElement.querySelector("input[type=file]") as HTMLInputElement,
        fileOf("notes.md", "text/markdown", 900),
    )
    await expect(await canvas.findByText("900 B")).toBeVisible()
}

export const WithAttachments = meta.story({
    play: attachNotes,
})

export const SendWithAttachments = meta.story({
    play: async (context) => {
        await attachNotes(context)
        await context.userEvent.type(messageField(context.canvas), "See the files{Enter}")
        await expect(context.args.onSend).toHaveBeenCalledWith({
            text: "See the files",
            file_ids: ["file-pasted.png", "file-notes.md"],
        })
        await waitFor(() => expect(context.canvas.queryByTitle("notes.md")).toBeNull())
    },
})

export const Uploading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.post("/api/workspaces/:slug/uploads", () => delay("infinite")))
    },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(messageField(canvas))
        await pasteFiles(userEvent, [fileOf("notes.md", "text/markdown", 900)])
        await userEvent.type(messageField(canvas), "Wait for it{Enter}")
        await expect(await canvas.findByText("900 B · Uploading…")).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Send" })).toBeDisabled()
        await expect(args.onSend).not.toHaveBeenCalled()
    },
})

const attachProblems = async ({ canvas, userEvent }: Pick<StoryContext, "canvas" | "userEvent">) => {
    await userEvent.click(messageField(canvas))
    await pasteFiles(userEvent, [
        fileOf("huge.png", "image/png", 6 * MIB),
        fileOf("server.log", "text/plain", 2 * MIB),
        fileOf("spec.pdf", "application/pdf", 10),
        fileOf("broken.png", "image/png", 10),
    ])
    await expect(await canvas.findByText("Too large. Images up to 5 MiB.")).toBeVisible()
    await expect(canvas.getByText("Too large. Text files up to 1 MiB.")).toBeVisible()
    await expect(canvas.getByText("Not supported. Only PNG, JPEG, GIF, WebP and text files.")).toBeVisible()
    await expect(await canvas.findByText("Could not upload this file. Remove it and try again.")).toBeVisible()
}

export const AttachmentProblems = meta.story({
    play: attachProblems,
})

export const SendBlockedByAttachmentProblem = meta.story({
    play: async (context) => {
        await attachProblems(context)
        await context.userEvent.type(messageField(context.canvas), "Just the text{Enter}")
        await expect(context.canvas.getByRole("button", { name: "Send" })).toBeDisabled()
        await expect(context.args.onSend).not.toHaveBeenCalled()
    },
})

export const TooManyAttachments = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(messageField(canvas))
        await pasteFiles(
            userEvent,
            Array.from({ length: MAX_ATTACHMENTS }, (_, index) => fileOf(`note-${index}.md`, "text/markdown", 10)),
        )
        await waitFor(() => expect(canvas.queryAllByText(/Uploading/)).toHaveLength(0))
        await pasteFiles(userEvent, [fileOf("eleventh.md", "text/markdown", 10)])
        await expect(await canvas.findByText("Too many files. Up to 10 per message.")).toBeVisible()
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
