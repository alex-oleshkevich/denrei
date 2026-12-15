import { expect, fn, screen } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { MemoryRow } from "./MemoryRow"
import { LONG_MEMORY_TEXT, sampleMemories } from "./memories-sample"

const [pinned, , replaced] = sampleMemories as [
    (typeof sampleMemories)[number],
    unknown,
    (typeof sampleMemories)[number],
]

const meta = preview.meta({
    title: "Blocks/Settings/MemoryRow",
    component: MemoryRow,
    args: { memory: pinned, onDelete: fn() },
    decorators: [
        (Story) => (
            <div className="max-w-4xl">
                <Story />
            </div>
        ),
    ],
})

export const Pinned = meta.story()

export const Replaced = meta.story({
    args: { memory: replaced },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Replaced")).toBeVisible()
    },
})

export const KindAndAuthor = meta.story({
    args: { memory: sampleMemories[3] },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Constraint · Sam Rivera")).toBeVisible()
    },
})

export const Long = meta.story({
    args: { memory: { ...pinned, text: LONG_MEMORY_TEXT.repeat(8) } },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Show more" }))
        await userEvent.click(canvas.getByRole("button", { name: "Show less" }))
    },
})

export const Menu = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: `Actions for ${pinned.text}` }))
        await expect(await screen.findByRole("menuitem", { name: "Delete…" })).toBeInTheDocument()
    },
})
