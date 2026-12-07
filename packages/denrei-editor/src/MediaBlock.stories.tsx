import { expect, fn, waitFor, within } from "storybook/test"
import preview from "../.storybook/preview"
import { MediaBlock } from "./MediaBlock"
import { AUDIO_ID, FILE_ID, IMAGE_ID, LONG_NAME_ID, MISSING_ID, resolveSampleFile, VIDEO_ID } from "./test/sample-files"

const meta = preview.meta({
    title: "Components/Media block",
    tags: ["autodocs"],
    component: MediaBlock,
    args: { fileId: IMAGE_ID, name: "mountains.svg", resolveFile: resolveSampleFile },
    decorators: [
        (Story) => (
            <div className="max-w-xl">
                <Story />
            </div>
        ),
    ],
})

export const Image = meta.story({
    play: async ({ canvas }) => {
        const image = await canvas.findByRole("img", { name: "mountains.svg" })
        await expect(image).toHaveAttribute("src", expect.stringContaining("data:image/svg+xml"))
    },
})

export const Video = meta.story({
    args: { fileId: VIDEO_ID, name: "demo.mp4" },
    play: async ({ canvas }) => {
        await expect(await canvas.findByLabelText("demo.mp4")).toHaveAttribute("controls")
    },
})

export const Audio = meta.story({
    args: { fileId: AUDIO_ID, name: "standup.wav" },
    play: async ({ canvas }) => {
        await expect(await canvas.findByLabelText("standup.wav")).toHaveAttribute("controls")
    },
})

export const File = meta.story({
    args: { fileId: FILE_ID, name: "retry-report.pdf" },
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("link", { name: "Download retry-report.pdf" })).toBeInTheDocument()
        await expect(canvas.getByText("179.2 KB")).toBeInTheDocument()
    },
})

export const LongFileName = meta.story({
    name: "Long file name",
    args: { fileId: LONG_NAME_ID, name: "long.pdf" },
    play: async ({ canvas, canvasElement }) => {
        await canvas.findByRole("link", { name: /^Download quarterly/ })
        await expect(canvasElement.scrollWidth).toBeLessThanOrEqual(canvasElement.clientWidth)
    },
})

export const Pending = meta.story({
    args: { state: "pending", name: "photo.png" },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Uploading…")).toBeInTheDocument()
    },
})

export const Failed = meta.story({
    args: { state: "error", name: "photo.png", onRemove: fn() },
    play: async ({ args, canvas, userEvent }) => {
        await expect(canvas.getByText("Upload failed")).toBeInTheDocument()
        await userEvent.click(canvas.getByRole("button", { name: "Remove" }))
        await expect(args.onRemove).toHaveBeenCalledOnce()
    },
})

export const Unavailable = meta.story({
    args: { fileId: MISSING_ID, name: "gone.png" },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("File unavailable")).toBeInTheDocument()
    },
})

export const ControlsFocused = meta.story({
    name: "Controls focused",
    args: { onRemove: fn() },
    play: async ({ canvas, userEvent }) => {
        await canvas.findByRole("img", { name: "mountains.svg" })
        await userEvent.tab()
        await userEvent.tab()
        await expect(canvas.getAllByRole("button", { name: "View mountains.svg" })[1]).toHaveFocus()
        await userEvent.tab()
        await expect(canvas.getByRole("button", { name: "Delete mountains.svg" })).toHaveFocus()
    },
})

export const ViewImage = meta.story({
    name: "View image",
    play: async ({ canvas, userEvent }) => {
        await userEvent.click((await canvas.findAllByRole("button", { name: "View mountains.svg" }))[1] as HTMLElement)
        const body = within(document.body)
        await expect(await body.findByRole("dialog")).toBeInTheDocument()
        await userEvent.keyboard("{Escape}")
        await waitFor(() => expect(body.queryByRole("dialog")).not.toBeInTheDocument())
    },
})

export const DownloadFile = meta.story({
    name: "Download file",
    args: { fileId: FILE_ID, name: "retry-report.pdf" },
    play: async ({ canvas }) => {
        const download = await canvas.findByRole("link", { name: "Download retry-report.pdf" })
        await expect(download).toHaveAttribute("download", "retry-report.pdf")
        await expect(download).toHaveAttribute("href")
        await expect(canvas.queryByRole("button", { name: /^Delete/ })).not.toBeInTheDocument()
        await expect(canvas.queryByRole("button", { name: /^View/ })).not.toBeInTheDocument()
    },
})

export const AudioControls = meta.story({
    name: "Audio controls",
    args: { fileId: AUDIO_ID, name: "standup.wav", onRemove: fn() },
    play: async ({ canvas }) => {
        const audio = await canvas.findByLabelText("standup.wav")
        const toolbar = canvas.getByRole("button", { name: "Delete standup.wav" })
        await expect(audio.getBoundingClientRect().right).toBeLessThanOrEqual(toolbar.getBoundingClientRect().left)
    },
})

export const ClickImageOpensLightbox = meta.story({
    name: "Click image opens lightbox",
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("img", { name: "mountains.svg" }))
        const body = within(document.body)
        await expect(await body.findByRole("dialog")).toBeInTheDocument()
        await userEvent.keyboard("{Escape}")
        await waitFor(() => expect(body.queryByRole("dialog")).not.toBeInTheDocument())
    },
})
