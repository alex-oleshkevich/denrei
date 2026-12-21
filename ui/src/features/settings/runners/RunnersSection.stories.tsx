import { fn } from "storybook/test"
import { sampleRunners } from "@/test/sample-data"
import preview from "../../../../.storybook/preview"
import { RunnersSection } from "./RunnersSection"

const longName = "nightly-dependency-upgrade-runner-for-the-staging-cluster-in-the-eu-central-region"
const onDelete = fn()
const onRetry = fn()

const meta = preview.meta({
    title: "Blocks/Runners/Runners",
    component: RunnersSection,
    parameters: { layout: "padded" },
    args: {
        workspace: "acme",
        runners: sampleRunners,
        canManage: true,
        appUrl: "https://denrei.dev",
        onRetry,
        onDelete,
    },
    decorators: [
        (Story) => (
            <div className="max-w-2xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const FilteredByLabel = meta.story({})

export const NoMatch = meta.story({})

export const Empty = meta.story({
    args: { runners: [] },
})

export const EmptySelfHosted = meta.story({
    args: { runners: [], appUrl: "https://denrei.example.com" },
})

export const Loading = meta.story({ args: { runners: [], isLoading: true } })

export const LoadError = meta.story({
    args: { runners: [], error: "Could not load runners. Try again." },
})

export const LongNames = meta.story({
    args: {
        runners: sampleRunners.slice(0, 1).map((runner) => ({
            ...runner,
            name: longName,
            labels: { ...runner.labels, note: "a-very-long-label-value-that-keeps-going-until-it-truncates" },
        })),
    },
})

export const NonAdmin = meta.story({
    args: { canManage: false },
})

export const DeleteAsks = meta.story({})
