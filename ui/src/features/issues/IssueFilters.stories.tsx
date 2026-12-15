import { closeWithEscape, OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen } from "storybook/test"
import { sampleLabels, sampleMembers } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueFilters, type IssueFiltersProps } from "./IssueFilters"
import { UNASSIGNED } from "./issue-groups"
import type { IssueViewSearch } from "./view-search"

const people = sampleMembers.map((member) => ({
    id: member.user_id,
    name: member.name,
    email: member.email,
    hue: "indigo" as const,
}))

function Stateful({ search: initial, onSearchChange, ...rest }: IssueFiltersProps) {
    const [search, setSearch] = useState<IssueViewSearch>(initial)
    return (
        <IssueFilters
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
    title: "Blocks/Issues/Issue filters",
    tags: ["autodocs"],
    component: IssueFilters,
    args: { search: {}, onSearchChange: fn(), people, labels: sampleLabels },
    render: (args) => <Stateful {...args} />,
    decorators: [
        (Story) => (
            <div className="flex h-[380px] justify-end">
                <Story />
            </div>
        ),
    ],
})

export const Closed = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Filters" })).toBeVisible()
    },
})

export const Open = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("button", { name: "Status: All issues" })).toBeInTheDocument()
        await expect(await screen.findByRole("button", { name: "Assignee: All" })).toBeInTheDocument()
    },
})

export const FilteredByStatus = meta.story({
    args: { search: { tab: "backlog" } },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("button", { name: "Status: Backlog" })).toBeInTheDocument()
    },
})

export const FilteredByAssignee = meta.story({
    args: { search: { assignee: UNASSIGNED } },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("button", { name: "Assignee: No assignee" })).toBeInTheDocument()
    },
})

export const FilteredByPriority = meta.story({
    args: { search: { priority: 0 } },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("button", { name: "Priority: No priority" })).toBeInTheDocument()
    },
})

export const FilteredByLabel = meta.story({
    args: { search: { label: sampleLabels[0]?.label_id } },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("button", { name: `Label: ${sampleLabels[0]?.name}` })).toBeInTheDocument()
    },
})

export const FilteredByUnknownAssignee = meta.story({
    args: { search: { assignee: "former-member" } },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("button", { name: "Assignee: Unavailable" })).toBeInTheDocument()
    },
})

export const FilteredByArchivedLabel = meta.story({
    args: { search: { label: sampleLabels.find((label) => label.archived_at)?.label_id } },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("button", { name: "Label: Legacy" })).toBeInTheDocument()
    },
})

export const PickingAnAssignee = meta.story({
    args: { search: { tab: "active" } },
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await userEvent.click(await screen.findByRole("button", { name: /^Assignee:/ }))
        await userEvent.click(await screen.findByRole("option", { name: people[0]?.name }))
        await expect(args.onSearchChange).toHaveBeenLastCalledWith({ tab: "active", assignee: people[0]?.id })
    },
})

export const PickingAllDropsTheFilter = meta.story({
    args: { search: { priority: 2 } },
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await userEvent.click(await screen.findByRole("button", { name: /^Priority:/ }))
        await userEvent.click(await screen.findByRole("option", { name: "All" }))
        await expect(args.onSearchChange).toHaveBeenLastCalledWith({ priority: undefined })
    },
})

export const Dark = meta.story({
    globals: { theme: "dark" },
    args: { search: { tab: "active", priority: 1 } },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("button", { name: "Priority: Urgent" })).toBeInTheDocument()
    },
})

export const Mobile = meta.story({
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("button", { name: "Label: All" })).toBeInTheDocument()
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
