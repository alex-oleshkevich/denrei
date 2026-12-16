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

export const Resolved = meta.story({})

export const Unresolved = meta.story({
    args: { resolveFile: () => Promise.reject(new Error("gone")) },
})

export const NoFiles = meta.story({
    args: { files: [] },
})
