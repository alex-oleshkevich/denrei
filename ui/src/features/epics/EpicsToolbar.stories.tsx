import { INTERACTION_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn } from "storybook/test"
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

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("tab", { name: "Active", selected: true })).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Filters" })).toBeVisible()
    },
})

export const InProgressTab = meta.story({
    args: { search: { state: "in_progress" } },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("tab", { name: "In progress", selected: true })).toBeVisible()
    },
})

export const PlannedTab = meta.story({
    args: { search: { state: "planned" } },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("tab", { name: "Planned", selected: true })).toBeVisible()
    },
})

export const AllTab = meta.story({
    args: { search: { state: "all" } },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("tab", { name: "All epics", selected: true })).toBeVisible()
    },
})

export const DoneTab = meta.story({
    args: { search: { state: "done" } },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("tab", { name: "Done", selected: true })).toBeVisible()
    },
})

export const Dark = meta.story({
    globals: { theme: "dark" },
    args: { search: { state: "planned" } },
})

export const Mobile = meta.story({
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("tab")).toBeNull()
        await expect(canvas.getByRole("button", { name: "Filters" })).toBeVisible()
    },
})

export const TabClickWritesState = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("tab", { name: "In progress" }))
        await expect(args.onSearchChange).toHaveBeenLastCalledWith({ state: "in_progress" })
        await userEvent.click(canvas.getByRole("tab", { name: "All epics" }))
        await expect(args.onSearchChange).toHaveBeenLastCalledWith({ state: "all" })
        await userEvent.click(canvas.getByRole("tab", { name: "Active" }))
        await expect(args.onSearchChange).toHaveBeenLastCalledWith({ state: undefined })
    },
})

export const PerfTab = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const done = await canvas.findByRole("tab", { name: "Done" })
        const all = await canvas.findByRole("tab", { name: "All epics" })
        const p95 = await p95ToFrameReady({ prepare: () => press(all), run: () => press(done) })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
