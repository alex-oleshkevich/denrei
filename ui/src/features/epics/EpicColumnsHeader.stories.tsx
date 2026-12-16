import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { EpicColumnsHeader } from "./EpicColumnsHeader"

const meta = preview.meta({
    title: "Blocks/Epics/Epic columns header",
    component: EpicColumnsHeader,
    args: { orderBy: "target", onOrder: fn() },
    decorators: [
        (Story) => (
            <div className="@container/panel w-full">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const SortedByProgress = meta.story({
    args: { orderBy: "progress" },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
