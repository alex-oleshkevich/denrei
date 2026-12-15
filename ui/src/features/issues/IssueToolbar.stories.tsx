import { INTERACTION_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn } from "storybook/test"
import { sampleLabels, sampleMembers } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueToolbar, type IssueToolbarProps } from "./IssueToolbar"
import type { IssueViewSearch } from "./view-search"

const people = sampleMembers.map((member) => ({
    id: member.user_id,
    name: member.name,
    email: member.email,
    hue: "indigo" as const,
}))

function Stateful({ search: initial, onSearchChange, ...rest }: IssueToolbarProps) {
    const [search, setSearch] = useState<IssueViewSearch>(initial)
    return (
        <IssueToolbar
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
    title: "Blocks/Issues/Issue toolbar",
    tags: ["autodocs"],
    component: IssueToolbar,
    args: { search: {}, onSearchChange: fn(), people, labels: sampleLabels },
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
        await expect(canvas.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true")
    },
})

export const InProgressTab = meta.story({
    args: { search: { tab: "in_progress" } },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("tab", { name: "In progress", selected: true })).toBeVisible()
    },
})

export const BacklogTab = meta.story({
    args: { search: { tab: "backlog" } },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("tab", { name: "Backlog", selected: true })).toBeVisible()
    },
})

export const DoneTab = meta.story({
    args: { search: { tab: "done" } },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("tab", { name: "Done", selected: true })).toBeVisible()
    },
})

export const AllTab = meta.story({
    args: { search: { tab: "all" } },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("tab", { name: "All issues", selected: true })).toBeVisible()
    },
})

export const BoardLayout = meta.story({
    args: { search: { layout: "board" } },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Board" })).toHaveAttribute("aria-pressed", "true")
    },
})

export const PickingATabWritesIt = meta.story({
    args: { search: { assignee: "someone" } },
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("tab", { name: "Backlog" }))
        await expect(args.onSearchChange).toHaveBeenLastCalledWith({ assignee: "someone", tab: "backlog" })
        await userEvent.click(canvas.getByRole("tab", { name: "All issues" }))
        await expect(args.onSearchChange).toHaveBeenLastCalledWith({ assignee: "someone", tab: "all" })
        await userEvent.click(canvas.getByRole("tab", { name: "Active" }))
        await expect(args.onSearchChange).toHaveBeenLastCalledWith({ assignee: "someone", tab: undefined })
    },
})

export const TogglingTheLayout = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Board" }))
        await expect(args.onSearchChange).toHaveBeenLastCalledWith({ layout: "board" })
        await userEvent.click(canvas.getByRole("button", { name: "List" }))
        await expect(args.onSearchChange).toHaveBeenLastCalledWith({ layout: undefined })
    },
})

export const Dark = meta.story({
    globals: { theme: "dark" },
    args: { search: { tab: "backlog", layout: "board" } },
})

export const Mobile = meta.story({
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("tab")).toBeNull()
        await expect(canvas.getByRole("button", { name: "Filters" })).toBeVisible()
    },
})

export const PerfTab = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const backlog = await canvas.findByRole("tab", { name: "Backlog" })
        const all = await canvas.findByRole("tab", { name: "All issues" })
        const p95 = await p95ToFrameReady({ prepare: () => press(all), run: () => press(backlog) })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
