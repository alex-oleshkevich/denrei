import { expect, fn, waitFor } from "storybook/test"
import { fileOf, KIB, MIB, PIXEL_PNG } from "@/test/attachment-files"
import { mockUploads } from "@/test/session-handlers"
import preview from "../../../.storybook/preview"
import { PromptAttachments } from "./PromptAttachments"
import type { PromptAttachment } from "./use-attachments"

const attachment = (
    overrides: Partial<PromptAttachment> & Pick<PromptAttachment, "key" | "file">,
): PromptAttachment => ({
    name: overrides.file?.name ?? overrides.key,
    size_bytes: overrides.file?.size ?? 0,
    kind: "text",
    status: "ready",
    file_id: overrides.key,
    problem: null,
    ...overrides,
})

const image = new File([PIXEL_PNG], "safari-15.png", { type: "image/png" })

const meta = preview.meta({
    title: "Blocks/Sessions/PromptAttachments",
    component: PromptAttachments,
    tags: ["autodocs"],
    args: {
        workspace: "acme",
        attachments: [
            attachment({ key: "a", file: image, kind: "image" }),
            attachment({ key: "b", file: fileOf("console.log", "text/plain", 3400) }),
        ],
        onRemove: fn(),
    },
    decorators: [
        (Story) => (
            <div className="w-full max-w-xl">
                <Story />
            </div>
        ),
    ],
})

export const Ready = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await expect(canvas.getByTitle("safari-15.png")).toBeVisible()
        await expect(canvas.getByText("3.3 KB")).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "Remove console.log" }))
        await expect(args.onRemove).toHaveBeenCalledWith("b")
    },
})

export const Loaded = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockUploads())
    },
    args: {
        attachments: [
            attachment({ key: "file-a", file: null, name: "safari-15.png", size_bytes: 3400, kind: "image" }),
            attachment({ key: "file-b", file: null, name: "console.log", size_bytes: 3400 }),
        ],
    },
    play: async ({ canvas, canvasElement }) => {
        await expect(canvas.getByTitle("safari-15.png")).toBeVisible()
        await expect(canvas.getByTitle("console.log")).toBeVisible()
        await waitFor(() => expect(canvasElement.querySelector("img")).not.toBeNull())
    },
})

export const Uploading = meta.story({
    args: {
        attachments: [
            attachment({ key: "a", file: image, kind: "image", status: "uploading", file_id: null }),
            attachment({
                key: "b",
                file: fileOf("console.log", "text/plain", 3400),
                status: "uploading",
                file_id: null,
            }),
        ],
    },
    play: async ({ canvas }) => {
        await expect(canvas.getAllByText(/Uploading…/)).toHaveLength(2)
    },
})

export const Problems = meta.story({
    args: {
        attachments: [
            attachment({
                key: "a",
                file: fileOf("huge.png", "image/png", 6 * MIB),
                kind: "image",
                status: "failed",
                file_id: null,
                problem: "Too large. Images up to 5 MiB.",
            }),
            attachment({
                key: "b",
                file: fileOf("server.log", "text/plain", 2 * MIB),
                status: "failed",
                file_id: null,
                problem: "Too large. Text files up to 1 MiB.",
            }),
            attachment({
                key: "c",
                file: fileOf("spec.pdf", "application/pdf", 10 * KIB),
                status: "failed",
                file_id: null,
                problem: "Not supported. Only PNG, JPEG, GIF, WebP and text files.",
            }),
            attachment({
                key: "d",
                file: image,
                kind: "image",
                status: "failed",
                file_id: null,
                problem: "Could not upload this file. Remove it and try again.",
            }),
        ],
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Too large. Images up to 5 MiB.")).toBeVisible()
        await expect(canvas.getByText("Could not upload this file. Remove it and try again.")).toBeVisible()
    },
})

export const LongName = meta.story({
    args: {
        attachments: [
            attachment({
                key: "a",
                file: fileOf("a-very-long-file-name-from-a-build-server-that-keeps-going.log", "text/plain", 3400),
            }),
        ],
    },
})

export const Dark = meta.story({ ...Problems.input, globals: { theme: "dark" } })

export const Mobile = meta.story({ ...Problems.input, globals: { viewport: { value: "mobile1", isRotated: false } } })
