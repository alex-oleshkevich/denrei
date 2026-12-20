import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { LoopFilters } from "./LoopFilters"

const meta = preview.meta({
    title: "Blocks/Loops/Loop filters",
    component: LoopFilters,
    args: { search: {}, onSearchChange: fn() },
})

export const Closed = meta.story({})

export const Open = meta.story({})

export const Applied = meta.story({ args: { search: { owner: "all", status: "off" } } })

export const Dark = meta.story({ globals: { theme: "dark" } })
