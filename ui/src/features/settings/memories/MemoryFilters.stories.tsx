import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { MemoryFilters, type MemoryFiltersProps } from "./MemoryFilters"
import type { MemorySearch } from "./memory-search"

function Stateful({ search: initial, onChange }: MemoryFiltersProps) {
    const [search, setSearch] = useState<MemorySearch>(initial)
    return (
        <MemoryFilters
            search={search}
            onChange={(next) => {
                setSearch(next)
                onChange(next)
            }}
        />
    )
}

const meta = preview.meta({
    title: "Blocks/Settings/MemoryFilters",
    component: MemoryFilters,
    render: (args) => <Stateful {...args} />,
    args: { search: {}, onChange: fn() },
})

export const Closed = meta.story({})

export const Open = meta.story({})

export const Applied = meta.story({
    args: { search: { kind: "risk", pinned: true, replaced: true } },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
