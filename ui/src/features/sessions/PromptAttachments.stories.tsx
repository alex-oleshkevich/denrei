import { expect, fn } from "storybook/test"
import { fileOf, KIB, MIB } from "@/test/attachment-files"
import preview from "../../../.storybook/preview"
import { PromptAttachments } from "./PromptAttachments"
import type { PromptAttachment } from "./use-attachments"

const PIXEL_PNG = Uint8Array.from(
    atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="),
    (char) => char.charCodeAt(0),
)

const attachment = (
    overrides: Partial<PromptAttachment> & Pick<PromptAttachment, "key" | "file">,
): PromptAttachment => ({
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
                problem: "Images up to 5 MiB.",
            }),
            attachment({
                key: "b",
                file: fileOf("server.log", "text/plain", 2 * MIB),
                status: "failed",
                file_id: null,
                problem: "Text files up to 1 MiB.",
            }),
            attachment({
                key: "c",
                file: fileOf("spec.pdf", "application/pdf", 10 * KIB),
                status: "failed",
                file_id: null,
                problem: "Only PNG, JPEG, GIF, WebP and text files.",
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
        await expect(canvas.getByText("Images up to 5 MiB.")).toBeVisible()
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
