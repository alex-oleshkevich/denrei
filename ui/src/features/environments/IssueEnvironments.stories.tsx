import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { issuePreviews, longIssueEnvironments, sampleIssueEnvironments } from "./environments-sample"
import { IssueEnvironments } from "./IssueEnvironments"

const meta = preview.meta({
    title: "Blocks/Environments/Issue environments",
    component: IssueEnvironments,
    args: {
        environments: sampleIssueEnvironments,
        isLoading: false,
        hasError: false,
        onRetry: fn(),
        // biome-ignore lint/a11y/useAnchorContent: the block renders the anchor's text
        environmentLink: ({ environment_id }) => <a href={`#${environment_id}`} />,
    },
    decorators: [
        (Story) => (
            <div className="w-64">
                <Story />
            </div>
        ),
    ],
})

export const Several = meta.story({})
export const LivePreview = meta.story({ args: { environments: issuePreviews.slice(0, 1) } })
export const RunningPreview = meta.story({ args: { environments: issuePreviews.slice(1, 2) } })
export const FailedPreview = meta.story({ args: { environments: issuePreviews.slice(2) } })
export const Permanent = meta.story({ args: { environments: sampleIssueEnvironments.slice(1) } })
export const LongContent = meta.story({ args: { environments: longIssueEnvironments } })
export const Loading = meta.story({ args: { environments: [], isLoading: true } })
export const ErrorState = meta.story({ name: "Error", args: { environments: [], hasError: true } })
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
