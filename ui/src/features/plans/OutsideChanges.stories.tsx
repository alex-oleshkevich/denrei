import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { OutsideChanges } from "./OutsideChanges"
import { outsideChanges } from "./plans-sample"

const meta = preview.meta({
    title: "Blocks/Plans/Outside changes",
    component: OutsideChanges,
    args: { changes: outsideChanges, onUndo: fn() },
    decorators: [
        (Story) => (
            <div className="w-[360px]">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const Many = meta.story({
    args: {
        changes: Array.from({ length: 6 }, (_, round) =>
            outsideChanges.map((change) => ({ ...change, change_id: `${change.change_id}-${round}` })),
        ).flat(),
    },
})
