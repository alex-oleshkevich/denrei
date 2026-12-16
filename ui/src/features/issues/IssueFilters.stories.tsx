import { useState } from "react"
import { fn } from "storybook/test"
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

export const Closed = meta.story({})

export const Open = meta.story({})

export const FilteredByStatus = meta.story({
    args: { search: { tab: "backlog" } },
})

export const FilteredByAssignee = meta.story({
    args: { search: { assignee: UNASSIGNED } },
})

export const FilteredByPriority = meta.story({
    args: { search: { priority: 0 } },
})

export const FilteredByLabel = meta.story({
    args: { search: { label: sampleLabels[0]?.label_id } },
})

export const FilteredByUnknownAssignee = meta.story({
    args: { search: { assignee: "former-member" } },
})

export const FilteredByArchivedLabel = meta.story({
    args: { search: { label: sampleLabels.find((label) => label.archived_at)?.label_id } },
})

export const PickingAnAssignee = meta.story({
    args: { search: { tab: "done" } },
})

export const PickingAllDropsTheFilter = meta.story({
    args: { search: { priority: 2 } },
})

export const Dark = meta.story({
    globals: { theme: "dark" },
    args: { search: { tab: "done", priority: 1 } },
})

export const Mobile = meta.story({
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
})
