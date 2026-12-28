import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { EnvironmentDialog } from "./EnvironmentDialog"
import {
    development,
    failedPreview,
    LONG_NAME,
    livePreview,
    longEnvironment,
    production,
    productionHistory,
    sampleActors,
    sampleIssueLink,
    sampleIssueRefs,
    sandbox,
    staging,
    stagingHistory,
} from "./environments-sample"

const meta = preview.meta({
    title: "Blocks/Environments/Environment dialog",
    component: EnvironmentDialog,
    args: {
        environment: production,
        deployments: productionHistory,
        actors: sampleActors,
        issueLink: sampleIssueLink,
        onRetry: fn(),
        onClose: fn(),
    },
})

export const Many = meta.story({})
export const One = meta.story({ args: { deployments: productionHistory.slice(0, 1) } })
export const FailedWhileOlderIsLive = meta.story({ args: { environment: staging, deployments: stagingHistory } })
export const FailedPreview = meta.story({
    args: {
        environment: failedPreview,
        deployments: failedPreview.latest_deployment ? [{ ...failedPreview.latest_deployment, issues: [] }] : [],
    },
})
export const Preview = meta.story({
    args: {
        environment: livePreview,
        deployments: livePreview.latest_deployment ? [{ ...livePreview.latest_deployment, issues: [] }] : [],
    },
})
export const Running = meta.story({
    args: {
        environment: development,
        deployments: development.latest_deployment ? [{ ...development.latest_deployment, issues: [] }] : [],
    },
})
export const Empty = meta.story({ args: { environment: sandbox, deployments: [] } })
const newest = productionHistory.slice(0, 2)
export const WithOlderDeployments = meta.story({ args: { deployments: newest, onShowOlder: fn() } })
export const LoadingOlder = meta.story({
    args: { deployments: newest, onShowOlder: fn(), olderState: "loading" },
})
export const OlderFailed = meta.story({
    args: { deployments: newest, onShowOlder: fn(), olderState: "failed" },
})
export const LongContent = meta.story({
    args: {
        environment: longEnvironment,
        deployments: productionHistory.slice(0, 1).map((deployment) => ({
            ...deployment,
            ref: "feature/regional-payments-rollout-for-customer-acceptance",
            issues: sampleIssueRefs.map((issue) => ({ ...issue, title: LONG_NAME })),
        })),
    },
})
export const Loading = meta.story({ args: { deployments: [], isLoading: true } })
export const ErrorState = meta.story({ name: "Error", args: { deployments: [], error: "Request failed (500)" } })
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
