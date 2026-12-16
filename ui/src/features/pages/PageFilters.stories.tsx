import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PageFilters, type PageFiltersProps } from "./PageFilters"
import type { PagesSearch } from "./pages-search"

function Stateful({ search: initial, onSearchChange }: PageFiltersProps) {
    const [search, setSearch] = useState<PagesSearch>(initial)
    return (
        <PageFilters
            search={search}
            onSearchChange={(next) => {
                setSearch(next)
                onSearchChange(next)
            }}
        />
    )
}

const meta = preview.meta({
    title: "Blocks/Pages/PageFilters",
    component: PageFilters,
    render: (args) => <Stateful {...args} />,
    args: { search: {}, onSearchChange: fn() },
})

export const Closed = meta.story({})

export const Open = meta.story({})

export const Applied = meta.story({
    args: { search: { trashed: true } },
})

export const CreatedByMe = meta.story({
    args: { search: { author: "me" } },
})

export const ChooseCreatedByMe = meta.story({})

export const Toggled = meta.story({})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
})

export const Dark = meta.story({ globals: { theme: "dark" } })
