import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { EpicsToolbar, type EpicsToolbarProps } from "./EpicsToolbar"
import { samplePeople } from "./epics-sample"
import type { EpicsSearch } from "./epics-search"

function Stateful({ search: initial, onSearchChange, ...rest }: EpicsToolbarProps) {
    const [search, setSearch] = useState<EpicsSearch>(initial)
    return (
        <EpicsToolbar
            {...rest}
            search={search}
            onSearchChange={(next) => {
                setSearch(next)
                onSearchChange(next)
            }}
        />
    )
}

const meta = preview.meta({
    title: "Blocks/Epics/Epics toolbar",
    tags: ["autodocs"],
    component: EpicsToolbar,
    args: { search: {}, people: samplePeople, onSearchChange: fn() },
    render: (args) => <Stateful {...args} />,
    decorators: [
        (Story) => (
            <div className="@container/panel">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const InProgressTab = meta.story({
    args: { search: { state: "in_progress" } },
})

export const PlannedTab = meta.story({
    args: { search: { state: "planned" } },
})

export const AllTab = meta.story({
    args: { search: { state: "all" } },
})

export const DoneTab = meta.story({
    args: { search: { state: "done" } },
})

export const TrashedTab = meta.story({
    args: { search: { state: "trashed" } },
})

export const Dark = meta.story({
    globals: { theme: "dark" },
    args: { search: { state: "planned" } },
})

export const Mobile = meta.story({
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const TabClickWritesState = meta.story({})

export const PerfTab = meta.story({
    tags: ["perf", "!dev"],
})
