import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { FileName } from "./file-name"

const meta = preview.meta({
    title: "Primitives/FileName",
    component: FileName,
    tags: ["autodocs"],
    args: { name: "console.log" },
    decorators: [
        (Story) => (
            <div className="w-48">
                <Story />
            </div>
        ),
    ],
})

export const Short = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByText("console")).toBeVisible()
        await expect(canvas.getByText(".log")).toBeVisible()
    },
})

export const Long = meta.story({
    args: { name: "a-very-long-screenshot-file-name-from-safari-on-ios.png" },
    play: async ({ canvas }) => {
        await expect(canvas.getByText(".png")).toBeVisible()
    },
})

export const NoExtension = meta.story({ args: { name: "Makefile" } })

export const Dark = meta.story({ ...Long.input, globals: { theme: "dark" } })
