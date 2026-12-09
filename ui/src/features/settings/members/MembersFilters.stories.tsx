import { useState } from "react"
import { expect, fn, screen } from "storybook/test"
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

export const Closed = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Filters" })).toBeVisible()
    },
})

export const Open = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("button", { name: /^Status:/ })).toBeInTheDocument()
    },
})

export const Applied = meta.story({
    args: { search: { status: "disabled" } },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("button", { name: /^Status: Disabled/ })).toBeInTheDocument()
    },
})
