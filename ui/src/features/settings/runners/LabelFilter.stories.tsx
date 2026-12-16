import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { LabelFilter } from "./LabelFilter"

const meta = preview.meta({
    title: "Blocks/Runners/Label filter",
    component: LabelFilter,
    parameters: { layout: "padded" },
    args: {
        labels: ["arch=arm64", "os=linux", "os=macos", "team=infra"],
        selected: [],
        onToggle: fn(),
        onClear: fn(),
    },
})

export const FilterNone = meta.story({})

export const FilterSelected = meta.story({
    args: { selected: ["os=macos", "team=infra"] },
})
