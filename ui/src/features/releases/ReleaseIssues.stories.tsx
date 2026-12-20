import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ReleaseIssues } from "./ReleaseIssues"
import { issueNoApp, LONG_NAME, sampleAppVersions, sampleReleaseIssues } from "./releases-sample"

const meta = preview.meta({
    title: "Blocks/Releases/Issues",
    component: ReleaseIssues,
    args: { apps: sampleAppVersions, issues: sampleReleaseIssues, onRetry: fn() },
    decorators: [
        (Story) => (
            <div className="@container/panel flex h-[520px] w-full flex-col">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})
export const PlainList = meta.story({ args: { apps: [] } })
export const Empty = meta.story({ args: { issues: [] } })
export const Loading = meta.story({ args: { issues: [], isLoading: true } })
export const ErrorState = meta.story({ args: { issues: [], error: "Request failed (500)" } })
export const LongContent = meta.story({
    args: {
        issues: [{ ...issueNoApp, title: LONG_NAME }, ...sampleReleaseIssues.slice(1)],
    },
})
export const Narrow = meta.story({
    decorators: [
        (Story) => (
            <div className="@container/panel flex h-[520px] w-[375px] flex-col">
                <Story />
            </div>
        ),
    ],
})
export const Dark = meta.story({ globals: { theme: "dark" } })
