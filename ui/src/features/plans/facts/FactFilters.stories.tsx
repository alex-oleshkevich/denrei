import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { FactFilters } from "./FactFilters"

const meta = preview.meta({
    title: "Blocks/Plans/Fact filters",
    component: FactFilters,
    args: { kind: undefined, onKindChange: fn() },
})

export const Default = meta.story({})

export const Filtered = meta.story({ args: { kind: "risk" } })
