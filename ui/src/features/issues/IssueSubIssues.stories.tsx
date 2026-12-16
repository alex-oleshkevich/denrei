import { useState } from "react"
import { fn } from "storybook/test"
import { sampleIssue, sampleIssues, sampleMembers, sampleStatuses } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueSubIssues } from "./IssueSubIssues"

const STORAGE_KEY = "denrei.issue.sub-issues"

const people = sampleMembers.map((member) => ({
    id: member.user_id,
    name: member.name,
    email: member.email,
    hue: "indigo" as const,
}))
const subIssues = sampleIssues.slice(1, 4).map((issue) => ({ ...issue, parent_id: sampleIssue.issue_id }))

const meta = preview.meta({
    title: "Blocks/Issues/Sub-issues",
    component: IssueSubIssues,
    args: {
        workspace: "acme",
        projectKey: "MOB",
        subIssues,
        statuses: sampleStatuses,
        people,
        assignable: people,
        onChange: fn(),
        onCreate: fn(),
    },
    beforeEach: () => localStorage.removeItem(STORAGE_KEY),
    decorators: [
        (Story) => (
            <div className="@container/panel mx-auto flex w-full max-w-3xl flex-col">
                <Story />
            </div>
        ),
    ],
})

export const WithChildren = meta.story({})

export const Empty = meta.story({
    args: { subIssues: [] },
})

export const InlineAdd = meta.story({
    args: { subIssues: [] },
})

export const AddWithChildren = meta.story({})

export const AddWhileCollapsed = meta.story({})

export const StatusChangeUpdatesProgress = meta.story({
    render: (args) => {
        const [current, setCurrent] = useState(args.subIssues)
        return (
            <IssueSubIssues
                {...args}
                subIssues={current}
                onChange={(issue_id, change) => {
                    args.onChange(issue_id, change)
                    setCurrent((issues) =>
                        issues.map((issue) => (issue.issue_id === issue_id ? { ...issue, ...change } : issue)),
                    )
                }}
            />
        )
    },
})

export const LongTitles = meta.story({
    args: {
        subIssues: subIssues.map((issue) => ({
            ...issue,
            title: `${issue.title}, which also breaks when the shipping address has a very long second line that wraps`,
        })),
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({
    decorators: [
        (Story) => (
            <div className="@container/panel w-[375px]">
                <Story />
            </div>
        ),
    ],
})

export const RemoveFromParent = meta.story({})

export const PerfMenuOpen = meta.story({
    tags: ["perf", "!dev"],
})
