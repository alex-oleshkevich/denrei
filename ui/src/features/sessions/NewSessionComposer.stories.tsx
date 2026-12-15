import { Toaster } from "@denrei/kit/components/ui/toast"
import type { StoryContext } from "@storybook/react-vite"
import { expect, fn, screen, waitFor } from "storybook/test"
import { ApiError } from "@/lib/api"
import { fileOf, MIB, PIXEL_PNG, pasteFiles, pixelPng } from "@/test/attachment-files"
import { sampleProjects } from "@/test/sample-data"
import { mockUploads } from "@/test/session-handlers"
import { sampleAgentChoices } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { NewSessionComposer } from "./NewSessionComposer"

const MOBILE = { viewport: { value: "mobile1", isRotated: false } }
const MAX_ATTACHMENTS = 10
const TOO_LONG = "The text must not be longer than 100,000 characters."

const [claude, , builder] = sampleAgentChoices
const posted = fn()

const meta = preview.meta({
    title: "Blocks/Sessions/NewSessionComposer",
    component: NewSessionComposer,
    tags: ["autodocs"],
    args: {
        workspace: "acme",
        agents: sampleAgentChoices,
        onStart: fn(async () => undefined),
    },
    beforeEach({ msw }) {
        posted.mockClear()
        msw.use(...mockUploads(posted, "broken.png"))
    },
    decorators: [
        (Story) => (
            <Toaster>
                <div className="@container/panel mx-auto w-full max-w-2xl">
                    <Story />
                </div>
            </Toaster>
        ),
    ],
})

const field = (canvas: Pick<typeof screen, "getByRole">) => canvas.getByRole("textbox", { name: "Describe a task" })

export const Default = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        for (const name of ["Agent: Claude Code", "Model: Model", "Effort: Effort"])
            await expect(canvas.getByRole("button", { name })).toBeEnabled()
        await expect(canvas.queryByRole("button", { name: /^Runner/ })).toBeNull()
        await expect(canvas.queryByText(/temporary folder|new line/)).toBeNull()
        await expect(canvas.queryByRole("button", { name: /^Project/ })).toBeNull()
        await expect(canvas.getByRole("button", { name: "Send" })).toBeDisabled()
        await userEvent.type(field(canvas), "Fix the Safari login{Enter}")
        await expect(args.onStart).toHaveBeenCalledWith({
            text: "Fix the Safari login",
            file_ids: [],
            agent_id: claude?.user_id,
            model: null,
            effort: null,
        })
        await waitFor(() => expect(field(canvas)).toHaveValue(""))
    },
})

export const TabOrder = meta.story({
    play: async ({ canvas, canvasElement, userEvent }) => {
        field(canvas).focus()
        const visited: string[] = []
        for (let step = 0; step < 6; step++) {
            const focused = canvasElement.ownerDocument.activeElement as HTMLElement
            visited.push(focused.getAttribute("aria-label") ?? focused.textContent ?? "")
            await userEvent.tab()
        }
        await expect(visited).toEqual([
            "Describe a task",
            "Dictate",
            "Agent: Claude Code",
            "Model: Model",
            "Effort: Effort",
            "Attach files",
        ])
    },
})

export const WithProject = meta.story({
    args: { projectId: sampleProjects[1]?.project_id },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.type(field(canvas), "Fix the Safari login{Enter}")
        await expect(args.onStart).toHaveBeenCalledWith(expect.objectContaining({ project_id: args.projectId }))
    },
})

export const RunnerOffline = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Agent: Claude Code" }))
        await userEvent.click(await screen.findByRole("option", { name: "Codex" }))
        await expect(canvas.getByRole("button", { name: "Model: Model" })).toBeDisabled()
        await expect(canvas.getByRole("button", { name: "Effort: Effort" })).toBeDisabled()
        await expect(field(canvas)).toHaveAttribute("placeholder", "Describe a task for Codex…")
    },
})

export const NoRunner = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Agent: Claude Code" }))
        await userEvent.click(await screen.findByRole("option", { name: builder?.name ?? "" }))
        await expect(canvas.getByText("Builder has no runner. Start one with denrei-runner run.")).toBeVisible()
        await userEvent.type(field(canvas), "Fix it{Enter}")
        await expect(canvas.getByRole("button", { name: "Send" })).toBeDisabled()
        await expect(args.onStart).not.toHaveBeenCalled()
    },
})

export const NoAgents = meta.story({
    args: { agents: [] },
    play: async ({ canvas }) => {
        await expect(field(canvas)).toBeDisabled()
        await expect(canvas.getByText("No agents yet. Add one in Settings → Agents.")).toBeVisible()
    },
})

const attachNotes = async ({
    canvas,
    canvasElement,
    userEvent,
}: Pick<StoryContext, "canvas" | "canvasElement" | "userEvent">) => {
    await userEvent.click(field(canvas))
    await pasteFiles(userEvent, [pixelPng("pasted.png")])
    await userEvent.upload(
        canvasElement.querySelector("input[type=file]") as HTMLInputElement,
        fileOf("notes.md", "text/markdown", 900),
    )
    await expect(await canvas.findByText("900 B")).toBeVisible()
}

export const WithAttachments = meta.story({
    play: async (context) => {
        await attachNotes(context)
        await expect(context.canvas.getByTitle("notes.md")).toBeVisible()
        await expect(context.canvas.getByRole("button", { name: "Remove notes.md" })).toBeVisible()
        await expect(context.canvas.getByText(`${PIXEL_PNG.length} B`)).toBeVisible()
    },
})

export const SendWithAttachments = meta.story({
    play: async (context) => {
        await attachNotes(context)
        await expect(posted).toHaveBeenCalledWith("upload", { mime: "image/png", size: PIXEL_PNG.length })
        await expect(posted).toHaveBeenCalledWith("upload", { mime: "text/plain", size: 900 })
        await context.userEvent.type(field(context.canvas), "See the files{Enter}")
        await expect(context.args.onStart).toHaveBeenCalledWith(
            expect.objectContaining({ text: "See the files", file_ids: ["file-pasted.png", "file-notes.md"] }),
        )
        await waitFor(() => expect(context.canvas.queryByTitle("notes.md")).toBeNull())
    },
})

const attachProblems = async ({ canvas, userEvent }: Pick<StoryContext, "canvas" | "userEvent">) => {
    await userEvent.click(field(canvas))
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
        await context.userEvent.type(field(context.canvas), "Just the text{Enter}")
        await expect(context.canvas.getByRole("button", { name: "Send" })).toBeDisabled()
        await expect(context.args.onStart).not.toHaveBeenCalled()
    },
})

export const RemoveAttachment = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(field(canvas))
        await pasteFiles(userEvent, [fileOf("spec.pdf", "application/pdf", 10)])
        await userEvent.click(await canvas.findByRole("button", { name: "Remove spec.pdf" }))
        await expect(canvas.queryByText("spec.pdf")).toBeNull()
    },
})

export const TooManyAttachments = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(field(canvas))
        await pasteFiles(
            userEvent,
            Array.from({ length: MAX_ATTACHMENTS }, (_, index) => fileOf(`note-${index}.md`, "text/markdown", 10)),
        )
        await waitFor(() => expect(canvas.queryAllByText(/Uploading/)).toHaveLength(0))
        await pasteFiles(userEvent, [fileOf("eleventh.md", "text/markdown", 10)])
        await expect(await canvas.findByText("Too many files. Up to 10 per message.")).toBeVisible()
    },
})

export const TwelveFilesAtOnce = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(field(canvas))
        await pasteFiles(
            userEvent,
            Array.from({ length: MAX_ATTACHMENTS + 2 }, (_, index) => fileOf(`note-${index}.md`, "text/markdown", 10)),
        )
        await waitFor(() => expect(canvas.queryAllByText("Too many files. Up to 10 per message.")).toHaveLength(2))
        await expect(canvas.getAllByRole("button", { name: /^Remove / })).toHaveLength(MAX_ATTACHMENTS + 2)
    },
})

export const Sending = meta.story({
    args: { onStart: () => new Promise(() => undefined) },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(field(canvas), "Fix the Safari login{Enter}")
        await expect(canvas.getByRole("button", { name: "Send" })).toBeDisabled()
        await expect(field(canvas)).toHaveValue("Fix the Safari login")
    },
})

export const SendFailed = meta.story({
    args: { onStart: fn(() => Promise.reject(new ApiError(422, "Invalid", { text: TOO_LONG }))) },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(field(canvas), "Fix the Safari login{Enter}")
        await expect(await screen.findByText(TOO_LONG)).toBeVisible()
        await expect(field(canvas)).toHaveValue("Fix the Safari login")
        await waitFor(() => expect(canvas.getByRole("button", { name: "Send" })).toBeEnabled())
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({
    globals: MOBILE,
    args: {
        agents: sampleAgentChoices.map((agent, index) => (index === 0 ? { ...agent, name: "LIVE-claude" } : agent)),
    },
    play: async ({ canvas }) => {
        for (const name of ["Agent: LIVE-claude", "Model: Model", "Effort: Effort"]) {
            const label = canvas.getByRole("button", { name }).querySelector(".truncate") as HTMLElement
            await expect(label.scrollWidth).toBe(label.clientWidth)
        }
    },
})
