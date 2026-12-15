import { Toaster } from "@denrei/kit/components/ui/toast"
import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { CommentBox } from "./CommentBox"

const meta = preview.meta({
    title: "Blocks/Issues/Comment box",
    component: CommentBox,
    args: {
        onSubmit: fn(() => Promise.resolve()),
        upload: fn((file: File) => Promise.resolve({ file_id: `id-${file.name}` })),
    },
    decorators: [
        (Story) => (
            <Toaster>
                <div className="@container/panel mx-auto w-full max-w-3xl">
                    <Story />
                </div>
            </Toaster>
        ),
    ],
})

export const Empty = meta.story({
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("button", { name: "Send" })).toBeDisabled()
    },
})

export const SendsWithTheButton = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Comment" })
        await userEvent.type(editor, "Looks good")
        await userEvent.click(canvas.getByRole("button", { name: "Send" }))

        await expect(args.onSubmit).toHaveBeenCalledWith("Looks good", [])
        await waitFor(() => expect(editor).toHaveTextContent(""))
        await expect(canvas.getByRole("button", { name: "Send" })).toBeDisabled()
    },
})

export const DoubleSendPostsOnce = meta.story({
    args: { onSubmit: fn(() => new Promise<void>((resolve) => setTimeout(resolve, 300))) },
    play: async ({ args, canvas, userEvent }) => {
        // GIVEN a typed comment
        const editor = await canvas.findByRole("textbox", { name: "Comment" })
        await userEvent.type(editor, "Looks good")
        // WHEN Enter is pressed twice quickly
        await userEvent.keyboard("{Enter}{Enter}")
        // THEN one comment posts
        await waitFor(() => expect(args.onSubmit).toHaveBeenCalledTimes(1))
        await waitFor(() => expect(editor).toHaveTextContent(""))
        await expect(args.onSubmit).toHaveBeenCalledTimes(1)
    },
})

export const FailureKeepsText = meta.story({
    args: { onSubmit: fn(() => Promise.reject(new Error("The server broke"))) },
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Comment" })
        await userEvent.type(editor, "Looks good")
        await userEvent.click(canvas.getByRole("button", { name: "Send" }))

        await waitFor(() => expect(screen.getByText("The server broke")).toBeVisible())
        await expect(editor).toHaveTextContent("Looks good")
    },
})

const screenshot = () => new File(["x"], "screenshot.png", { type: "image/png" })

// GIVEN a picked file and a comment
// WHEN Send is pressed
// THEN the comment posts with the file id and the chip clears
export const SendsPickedFile = meta.story({
    play: async ({ args, canvas, canvasElement, userEvent }) => {
        const input = canvasElement.querySelector<HTMLInputElement>("input[type=file]")
        await userEvent.upload(input as HTMLInputElement, screenshot())
        await waitFor(() => expect(canvas.getByRole("button", { name: "Remove screenshot.png" })).toBeVisible())

        await userEvent.type(await canvas.findByRole("textbox", { name: "Comment" }), "See attached")
        await userEvent.click(canvas.getByRole("button", { name: "Send" }))

        await waitFor(() => expect(args.onSubmit).toHaveBeenCalledWith("See attached", ["id-screenshot.png"]))
        await waitFor(() => expect(canvas.queryByRole("button", { name: "Remove screenshot.png" })).toBeNull())
    },
})

export const DropAddsChip = meta.story({
    play: async ({ args, canvas, canvasElement }) => {
        const box = canvasElement.querySelector("fieldset") as HTMLElement
        const dataTransfer = new DataTransfer()
        dataTransfer.items.add(screenshot())
        box.dispatchEvent(new DragEvent("drop", { dataTransfer, bubbles: true, cancelable: true }))
        await waitFor(() => expect(canvas.getByRole("button", { name: "Remove screenshot.png" })).toBeVisible())
        await expect(args.upload).toHaveBeenCalledTimes(1)
    },
})

export const RemoveChip = meta.story({
    play: async ({ args, canvas, canvasElement, userEvent }) => {
        const input = canvasElement.querySelector<HTMLInputElement>("input[type=file]")
        await userEvent.upload(input as HTMLInputElement, screenshot())
        await userEvent.click(await canvas.findByRole("button", { name: "Remove screenshot.png" }))
        await userEvent.type(await canvas.findByRole("textbox", { name: "Comment" }), "No file")
        await userEvent.click(canvas.getByRole("button", { name: "Send" }))
        await waitFor(() => expect(args.onSubmit).toHaveBeenCalledWith("No file", []))
    },
})

export const UploadFailure = meta.story({
    args: { upload: fn(() => Promise.reject(new Error("Upload failed (500)"))) },
    play: async ({ canvas, canvasElement, userEvent }) => {
        const input = canvasElement.querySelector<HTMLInputElement>("input[type=file]")
        await userEvent.upload(input as HTMLInputElement, screenshot())
        await waitFor(() => expect(screen.getByText("Upload failed (500)")).toBeVisible())
        await expect(canvas.queryByRole("button", { name: "Remove screenshot.png" })).toBeNull()
    },
})

export const PaperclipByKeyboard = meta.story({
    play: async ({ canvas, userEvent }) => {
        const paperclip = await canvas.findByRole("button", { name: "Attach files" })
        for (let presses = 0; presses < 4 && document.activeElement !== paperclip; presses += 1) await userEvent.tab()
        await expect(paperclip).toHaveFocus()
    },
})

export const WithoutUpload = meta.story({
    args: { upload: undefined },
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("button", { name: "Send" })).toBeVisible())
        await expect(canvas.queryByRole("button", { name: "Attach files" })).toBeNull()
    },
})
