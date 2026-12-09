import { closeWithEscape, OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen } from "storybook/test"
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

export const Closed = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Filters" })).toBeVisible()
    },
})

export const Open = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("button", { name: "Status: All epics" })).toBeInTheDocument()
        await expect(await screen.findByRole("button", { name: "Lead: All" })).toBeInTheDocument()
    },
})

export const Applied = meta.story({
    args: { search: { state: "done", lead: "none" } },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("button", { name: "Status: Done" })).toBeInTheDocument()
        await expect(await screen.findByRole("button", { name: "Lead: No lead" })).toBeInTheDocument()
    },
})

export const PickState = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await userEvent.click(await screen.findByRole("button", { name: /^Status:/ }))
        await userEvent.click(await screen.findByRole("option", { name: "Planned" }))
        await expect(args.onSearchChange).toHaveBeenCalledWith({ state: "planned" })
        await userEvent.click(await screen.findByRole("button", { name: /^Status:/ }))
        await userEvent.click(await screen.findByRole("option", { name: "All epics" }))
        await expect(args.onSearchChange).toHaveBeenLastCalledWith({ state: undefined })
    },
})

export const PickLead = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await userEvent.click(await screen.findByRole("button", { name: /^Lead:/ }))
        await userEvent.click(await screen.findByRole("option", { name: "Ana Kim" }))
        await expect(args.onSearchChange).toHaveBeenCalledWith({ lead: "u2" })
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
