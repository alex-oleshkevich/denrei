import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { EpicFilters, type EpicFiltersProps } from "./EpicFilters"
import { samplePeople } from "./epics-sample"
import type { EpicsSearch } from "./epics-search"

function Stateful({ search: initial, onSearchChange, people }: EpicFiltersProps) {
    const [search, setSearch] = useState<EpicsSearch>(initial)
    return (
        <EpicFilters
            search={search}
            people={people}
            onSearchChange={(next) => {
                setSearch(next)
                onSearchChange(next)
            }}
        />
    )
}

const meta = preview.meta({
    title: "Blocks/Epics/Epic filters",
    component: EpicFilters,
    render: (args) => <Stateful {...args} />,
    args: { search: {}, people: samplePeople, onSearchChange: fn() },
})

export const Closed = meta.story({})

export const Open = meta.story({})

export const Applied = meta.story({
    args: { search: { state: "done", lead: "none" } },
})

export const PickState = meta.story({})

export const PickLead = meta.story({})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
})

export const Dark = meta.story({ globals: { theme: "dark" } })
