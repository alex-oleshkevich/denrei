import { useState } from "react"
import { fn } from "storybook/test"
import { sampleApps, sampleLabels, sampleMembers, sampleReleaseViews } from "@/test/sample-data"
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
    args: {
        search: {},
        onSearchChange: fn(),
        people,
        labels: sampleLabels,
        releases: sampleReleaseViews,
        apps: sampleApps,
    },
    render: (args) => <Stateful {...args} />,
    decorators: [
        (Story) => (
            <div className="@container/panel">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const InProgressTab = meta.story({
    args: { search: { tab: "in_progress" } },
})

export const BacklogTab = meta.story({
    args: { search: { tab: "backlog" } },
})

export const DoneTab = meta.story({
    args: { search: { tab: "done" } },
})

export const AllTab = meta.story({
    args: { search: { tab: "all" } },
})

export const TrashedTab = meta.story({
    args: { search: { tab: "trashed" } },
})

export const BoardLayout = meta.story({
    args: { search: { layout: "board" } },
})

export const PickingATabWritesIt = meta.story({
    args: { search: { assignee: "someone" } },
})

export const TogglingTheLayout = meta.story({})

export const Dark = meta.story({
    globals: { theme: "dark" },
    args: { search: { tab: "backlog", layout: "board" } },
})

export const Mobile = meta.story({
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const PerfTab = meta.story({
    tags: ["perf", "!dev"],
})
