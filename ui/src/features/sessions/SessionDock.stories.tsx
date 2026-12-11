import type { StoryContext } from "@storybook/react-vite"
import { delay, http } from "msw"
import { expect, fn, screen, waitFor } from "storybook/test"
import { fileOf, MIB, pasteFiles, pixelPng } from "@/test/attachment-files"
import { mockUploads } from "@/test/session-handlers"
import { sampleAgentChoices, sampleSessionDetails } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionDock } from "./SessionDock"
import type { RunnerChoice, SessionDetail } from "./sessions-data"

const sessionNamed = (id: string) => sampleSessionDetails.find((session) => session.session_id === id) as SessionDetail
const runnerChoiceOf = (session: SessionDetail): RunnerChoice | undefined => {
    const runner = sampleAgentChoices.find((agent) => agent.user_id === session.agent?.user_id)?.runner
    return runner && runner.runner_id === session.runner?.runner_id ? runner : undefined
}

const MAX_ATTACHMENTS = 10
const posted = fn()

const meta = preview.meta({
    title: "Blocks/Sessions/SessionDock",
    component: SessionDock,
    tags: ["autodocs"],
    args: {
        session: sessionNamed("session-6"),
        workspace: "acme",
        runnerChoice: runnerChoiceOf(sessionNamed("session-6")),
        onSend: fn(async () => undefined),
        onSetOptions: fn(),
    },
    beforeEach({ msw }) {
        posted.mockClear()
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
        await expect(canvas.getByText("Claude Code is working. Your message waits until it finishes.")).toBeVisible()
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Also check iOS 15{Enter}")
        await expect(args.onSend).toHaveBeenCalledWith({ text: "Also check iOS 15", file_ids: [] })
    },
})

export const Asking = meta.story({
    args: { session: sessionNamed("session-2"), runnerChoice: runnerChoiceOf(sessionNamed("session-2")) },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Claude Code is waiting for approval above.")).toBeVisible()
    },
})

export const RunnerOffline = meta.story({
    args: { session: sessionNamed("session-3"), runnerChoice: runnerChoiceOf(sessionNamed("session-3")) },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Codex is offline. Your prompt goes when it connects.")).toBeVisible()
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
    await expect(await canvas.findByText("Images up to 5 MiB.")).toBeVisible()
    await expect(canvas.getByText("Text files up to 1 MiB.")).toBeVisible()
    await expect(canvas.getByText("Only PNG, JPEG, GIF, WebP and text files.")).toBeVisible()
    await expect(await canvas.findByText("Could not upload this file. Remove it and try again.")).toBeVisible()
}

export const AttachmentProblems = meta.story({
    play: attachProblems,
})

export const SendIgnoresFailedAttachments = meta.story({
    play: async (context) => {
        await attachProblems(context)
        await context.userEvent.type(messageField(context.canvas), "Just the text{Enter}")
        await expect(context.args.onSend).toHaveBeenCalledWith({ text: "Just the text", file_ids: [] })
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
        await expect(await canvas.findByText("Up to 10 files per message.")).toBeVisible()
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
