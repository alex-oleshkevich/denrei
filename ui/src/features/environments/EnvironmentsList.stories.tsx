import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { EnvironmentsList } from "./EnvironmentsList"
import {
    development,
    failedPreview,
    livePreview,
    longEnvironment,
    production,
    qa,
    runningPreview,
    sampleActors,
    sampleEnvironments,
    sampleIssueLink,
    sandbox,
    staging,
} from "./environments-sample"

const sampleActions = [
    { id: "environment-open", label: "Open environment", onSelect: fn() },
    { type: "separator" as const, id: "separator" },
    { id: "environment-edit", label: "Edit…", onSelect: fn() },
    { type: "separator" as const, id: "separator-2" },
    { id: "environment-delete", label: "Delete environment", destructive: true, onSelect: fn() },
]

const meta = preview.meta({
    title: "Blocks/Environments/Environments list",
    component: EnvironmentsList,
    args: {
        environments: sampleEnvironments,
        actors: sampleActors,
        issueLink: sampleIssueLink,
        onRetry: fn(),
        onOpen: fn(),
        getActions: () => sampleActions,
    },
    parameters: { bare: true },
    decorators: [
        (Story) => (
            <div className="flex h-[600px] flex-col">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})
export const Empty = meta.story({ args: { environments: [], onNew: fn() } })
export const Loading = meta.story({ args: { environments: [], isLoading: true } })
export const ErrorState = meta.story({ name: "Error", args: { environments: [], error: "Request failed (500)" } })
export const NeverDeployed = meta.story({ args: { environments: [sandbox] } })
export const Requested = meta.story({ args: { environments: [qa] } })
export const Running = meta.story({ args: { environments: [development, runningPreview] } })
export const Live = meta.story({ args: { environments: [production, livePreview] } })
export const Failed = meta.story({ args: { environments: [failedPreview] } })
export const FailedWhileOlderIsLive = meta.story({ args: { environments: [staging] } })
export const LongContent = meta.story({
    args: {
        environments: [
            longEnvironment,
            ...sampleEnvironments,
            {
                ...livePreview,
                environment_id: "p1234",
                name: "pr-1234-offline-sync-recovery-for-regional-routing",
                url: longEnvironment.url,
                pull_request_url: "https://github.com/acme/mobile/pull/1234",
                issue: { ...livePreview.issue, issue_id: "i9", issue_key: "MOB-1234", title: longEnvironment.name },
            },
        ],
    },
})
export const Dark = meta.story({ globals: { theme: "dark" } })
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
