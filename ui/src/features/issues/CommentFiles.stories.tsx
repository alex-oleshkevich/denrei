import { expect, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { CommentFiles } from "./CommentFiles"

const files = [
    { file_id: "f1", name: "before.png", mime: "image/png", size: 1200 },
    { file_id: "f2", name: "trace.log", mime: "text/plain", size: 5400 },
]

const meta = preview.meta({
    title: "Blocks/Issues/Comment files",
    component: CommentFiles,
    args: {
        files,
        resolveFile: (file_id: string) =>
            Promise.resolve({ url: `https://example.com/${file_id}`, name: file_id, mime: "image/png", size: 1 }),
    },
})

export const Resolved = meta.story({
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("link", { name: "Open before.png" })).toBeVisible())
        await expect(canvas.getByText("trace.log")).toBeVisible()
    },
})

export const Unresolved = meta.story({
    args: { resolveFile: () => Promise.reject(new Error("gone")) },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("trace.log")).toBeVisible()
        await expect(canvas.queryByRole("link")).toBeNull()
    },
})

export const NoFiles = meta.story({
    args: { files: [] },
    play: async ({ canvas }) => {
        await expect(canvas.queryByText("trace.log")).toBeNull()
    },
})
