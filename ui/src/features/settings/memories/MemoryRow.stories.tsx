import { expect, fn, screen } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { MemoryRow } from "./MemoryRow"
import { sampleMemories } from "./memories-sample"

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

export const Menu = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: `Actions for ${pinned.text}` }))
        await expect(await screen.findByRole("menuitem", { name: "Delete…" })).toBeInTheDocument()
    },
})
