import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { MembersFilters, type MembersFiltersProps } from "./MembersFilters"
import type { MemberSearch } from "./member-search"

function Stateful({ search: initial, onSearchChange }: MembersFiltersProps) {
    const [search, setSearch] = useState<MemberSearch>(initial)
    return (
        <MembersFilters
            search={search}
            onSearchChange={(next) => {
                setSearch(next)
                onSearchChange(next)
            }}
        />
    )
}

const meta = preview.meta({
    title: "Blocks/Members/MembersFilters",
    component: MembersFilters,
    render: (args) => <Stateful {...args} />,
    args: { search: {}, onSearchChange: fn() },
})

export const Closed = meta.story({})

export const Open = meta.story({})

export const Applied = meta.story({
    args: { search: { status: "disabled" } },
})
