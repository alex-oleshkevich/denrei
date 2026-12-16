import { fn } from "storybook/test"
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
})

export const KindAndAuthor = meta.story({
    args: { memory: sampleMemories[3] },
})

export const Long = meta.story({
    args: { memory: { ...pinned, text: LONG_MEMORY_TEXT.repeat(8) } },
})

export const Menu = meta.story({})
