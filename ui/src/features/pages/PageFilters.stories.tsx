import { closeWithEscape, OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen } from "storybook/test"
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

export const Closed = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Filters" })).toBeVisible()
    },
})

export const Open = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("switch", { name: "Trashed" })).not.toBeChecked()
    },
})

export const Applied = meta.story({
    args: { search: { trashed: true } },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("switch", { name: "Trashed" })).toBeChecked()
    },
})

export const CreatedByMe = meta.story({
    args: { search: { author: "me" } },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("button", { name: /^Created by:/ })).toHaveTextContent("Created by me")
    },
})

export const ChooseCreatedByMe = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await userEvent.click(await screen.findByRole("button", { name: /^Created by:/ }))
        await userEvent.click(await screen.findByRole("option", { name: "Created by me" }))
        await expect(args.onSearchChange).toHaveBeenCalledWith({ author: "me" })
    },
})

export const Toggled = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await userEvent.click(await screen.findByRole("switch", { name: "Trashed" }))
        await expect(args.onSearchChange).toHaveBeenCalledWith({ trashed: true })
    },
})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Filters" })
        const p95 = await p95ToFrameReady({
            prepare: () => closeWithEscape("[data-slot=popover-content]"),
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
