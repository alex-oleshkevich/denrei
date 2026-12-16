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

export const Short = meta.story({})

export const Long = meta.story({
    args: { name: "a-very-long-screenshot-file-name-from-safari-on-ios.png" },
})

export const NoExtension = meta.story({ args: { name: "Makefile" } })

export const Dark = meta.story({ ...Long.input, globals: { theme: "dark" } })
