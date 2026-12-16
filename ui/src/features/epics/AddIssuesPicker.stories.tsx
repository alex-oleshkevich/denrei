import { Button } from "@denrei/kit/components/ui/button"
import { useState } from "react"
import { fn } from "storybook/test"
import { sampleEpics, sampleIssuesFor } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { AddIssuesPicker, type AddIssuesPickerProps } from "./AddIssuesPicker"

const EPIC_ID = "e1"
const OTHER_EPIC_ID = "e2"
const MANY_ISSUES = 1000

const withEpics = (count: number) =>
    sampleIssuesFor(count).map((issue, index) => ({
        ...issue,
        epic_id: index === 1 ? OTHER_EPIC_ID : index === 5 ? EPIC_ID : null,
    }))

function Stateful(args: AddIssuesPickerProps) {
    const [issues, setIssues] = useState(args.issues)
    return (
        <AddIssuesPicker
            {...args}
            issues={issues}
            onChange={(issue_id, epic_id) => {
                args.onChange(issue_id, epic_id)
                setIssues((current) =>
                    current.map((issue) => (issue.issue_id === issue_id ? { ...issue, epic_id } : issue)),
                )
            }}
        >
            <Button variant="outline">Add issues</Button>
        </AddIssuesPicker>
    )
}

const openStory = { parameters: { docs: { story: { inline: false, iframeHeight: "420px" } } } }

const meta = preview.meta({
    title: "Blocks/Epics/Add issues picker",
    tags: ["autodocs"],
    component: AddIssuesPicker,
    args: {
        projectKey: "MOB",
        epic_id: EPIC_ID,
        issues: withEpics(12),
        epics: sampleEpics,
        onChange: fn(),
        children: <button type="button">Add issues</button>,
    },
    parameters: { layout: "padded" },
    render: (args) => <Stateful {...args} />,
})

export const Default = meta.story({
    ...openStory,
})

export const OpenDark = meta.story({
    ...openStory,
    globals: { theme: "dark" },
})

export const InAnotherEpic = meta.story({
    ...openStory,
})

export const PickAgainRestores = meta.story({
    ...openStory,
})

export const Search = meta.story({
    ...openStory,
})

export const NoMatch = meta.story({
    ...openStory,
})

export const NoCandidates = meta.story({
    ...openStory,
    args: { issues: withEpics(12).map((issue) => ({ ...issue, epic_id: EPIC_ID })) },
})

export const LongTitles = meta.story({
    ...openStory,
    args: {
        issues: withEpics(12).map((issue) => ({
            ...issue,
            title: "A very long issue title that has to truncate inside the picker row without pushing the trail out",
        })),
    },
})

export const ManyIssues = meta.story({
    ...openStory,
    args: { issues: withEpics(MANY_ISSUES) },
})

export const Perf = meta.story({
    tags: ["perf", "!dev"],
    args: { issues: withEpics(MANY_ISSUES) },
})
