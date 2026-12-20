import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ReleaseIssues } from "./ReleaseIssues"
import { LONG_TEXT, longIssue, sampleApps, sampleIssues } from "./releases-sample"

const meta = preview.meta({
    title: "Blocks/Releases/Release issues",
    component: ReleaseIssues,
    args: { apps: sampleApps, issues: sampleIssues, onRetry: fn() },
    parameters: { bare: true },
})

export const GroupedByApp = meta.story({})
export const ProjectWithoutApps = meta.story({
    args: { apps: [], issues: sampleIssues.map((issue) => ({ ...issue, app_ids: [] })) },
})
export const Empty = meta.story({ args: { issues: [] } })
export const Loading = meta.story({ args: { isLoading: true } })
export const ErrorState = meta.story({ name: "Error", args: { error: "Request failed (500)" } })
export const LongContent = meta.story({
    args: {
        apps: [...sampleApps, { app_id: "long", name: LONG_TEXT }],
        issues: [...sampleIssues, { ...longIssue, app_ids: ["long"] }],
    },
})
export const Dark = meta.story({ globals: { theme: "dark" } })
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
