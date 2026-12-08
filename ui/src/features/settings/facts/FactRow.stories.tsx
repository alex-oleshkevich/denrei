import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { FactRow } from "./FactRow"
import { sampleFacts } from "./facts-sample"

const [pinned, , replaced] = sampleFacts as [(typeof sampleFacts)[number], unknown, (typeof sampleFacts)[number]]

const meta = preview.meta({
    title: "Blocks/Settings/FactRow",
    component: FactRow,
    args: {
        fact: pinned,
        onEdit: fn(),
        onReplace: fn(),
        onChangeKind: fn(),
        onTogglePin: fn(),
        onDelete: fn(),
    },
    decorators: [
        (Story) => (
            <div className="max-w-4xl">
                <Story />
            </div>
        ),
    ],
})

export const Pinned = meta.story()

export const Replaced = meta.story({ args: { fact: replaced } })
