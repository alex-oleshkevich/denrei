import { useState } from "react"
import { expect, fn, screen } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { FactFilters, type FactFiltersProps } from "./FactFilters"
import type { FactSearch } from "./fact-search"

function Stateful({ search: initial, onChange }: FactFiltersProps) {
    const [search, setSearch] = useState<FactSearch>(initial)
    return (
        <FactFilters
            search={search}
            onChange={(next) => {
                setSearch(next)
                onChange(next)
            }}
        />
    )
}

const meta = preview.meta({
    title: "Blocks/Settings/FactFilters",
    component: FactFilters,
    render: (args) => <Stateful {...args} />,
    args: { search: {}, onChange: fn() },
})

export const Closed = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Filters" })).toBeVisible()
    },
})

export const Open = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("combobox", { name: "Kind" })).toBeInTheDocument()
        await expect(screen.getByRole("switch", { name: "Pinned only" })).toBeInTheDocument()
        await expect(screen.getByRole("switch", { name: "Show replaced" })).toBeInTheDocument()
    },
})

export const Applied = meta.story({
    args: { search: { kind: "risk", pinned: true, replaced: true } },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("combobox", { name: "Kind" })).toHaveValue("risk")
        await expect(screen.getByRole("switch", { name: "Pinned only" })).toBeChecked()
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
