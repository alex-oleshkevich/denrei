import { fn } from "storybook/test"
import { sampleProjects } from "@/test/sample-data"
import preview from "../../../../../.storybook/preview"
import { MockupFilters } from "./MockupFilters"

const meta = preview.meta({
    title: "Blocks/Plans/Mockups/Mockup filters",
    component: MockupFilters,
    args: { search: {}, onSearchChange: fn(), projects: sampleProjects },
})

export const Closed = meta.story({})

export const Applied = meta.story({ args: { search: { device: "phone" } } })
