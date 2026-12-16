import { Button } from "@denrei/kit/components/ui/button"
import { fn } from "storybook/test"
import { sampleIssuesFor } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssuePicker } from "./IssuePicker"

const issues = sampleIssuesFor(12)
const self = issues[0]?.issue_id ?? ""

const meta = preview.meta({
    title: "Blocks/Issues/Issue picker",
    component: IssuePicker,
    args: {
        projectKey: "PAY",
        issues,
        excludedIds: [self],
        placeholder: "Set parent issue…",
        onSelect: fn(),
        children: <Button variant="ghost">Set parent</Button>,
    },
    parameters: { layout: "padded" },
})

export const Closed = meta.story()

export const Open = meta.story({
    args: { open: true },
})

export const OpenDark = meta.story({ ...Open.input, globals: { theme: "dark" } })

export const MatchesKey = meta.story({
    args: { open: true },
})

export const MatchesTitle = meta.story({
    args: { open: true },
})

export const NoMatch = meta.story({
    args: { open: true },
})

export const Empty = meta.story({
    args: { open: true, issues: [] },
})

export const EmptyDark = meta.story({ ...Empty.input, globals: { theme: "dark" } })

export const PicksWithKeyboard = meta.story({})
