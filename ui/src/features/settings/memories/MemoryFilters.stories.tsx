import { useState } from "react"
import { expect, fn, screen } from "storybook/test"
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

export const Closed = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Filters" })).toBeVisible()
    },
})

export const Open = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("button", { name: /^Kind:/ })).toBeInTheDocument()
        await expect(screen.getByRole("switch", { name: "Pinned only" })).toBeInTheDocument()
        await expect(screen.getByRole("switch", { name: "Show replaced" })).toBeInTheDocument()
    },
})

export const Applied = meta.story({
    args: { search: { kind: "risk", pinned: true, replaced: true } },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("button", { name: "Kind: Risks" })).toBeInTheDocument()
        await expect(screen.getByRole("switch", { name: "Pinned only" })).toBeChecked()
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
