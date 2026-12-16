import { mockUploads } from "@/test/session-handlers"
import preview from "../../../.storybook/preview"
import { PromptFile } from "./timeline-items"

const meta = preview.meta({
    title: "Blocks/Sessions/PromptFile",
    component: PromptFile,
    tags: ["autodocs"],
    args: {
        workspace: "acme",
        file: { file_id: "file-1", name: "safari-15.png", mime: "image/png", size_bytes: 248_000 },
    },
    beforeEach({ msw }) {
        msw.use(...mockUploads())
    },
})

export const Image = meta.story({})

export const TextFile = meta.story({
    args: { file: { file_id: "file-2", name: "console.log", mime: "text/plain", size_bytes: 3_400 } },
})
