import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { McpServerTools } from "./McpServerTools"
import type { McpToolData } from "./mcp-data"

const sampleTools: McpToolData[] = [
    {
        name: "search_issues",
        description: "Search issues across repositories by query text.",
        is_enabled: true,
        is_read_only: true,
        is_destructive: false,
    },
    {
        name: "create_pull_request",
        description: "Open a new pull request from an existing branch.",
        is_enabled: true,
        is_read_only: false,
        is_destructive: false,
    },
    {
        name: "delete_branch",
        description: "Permanently delete a remote branch.",
        is_enabled: false,
        is_read_only: false,
        is_destructive: true,
    },
    {
        name: "get_file_contents",
        description: "Read a file from a repository at a branch or commit.",
        is_enabled: true,
        is_read_only: true,
        is_destructive: false,
    },
]

const longListTools: McpToolData[] = Array.from({ length: 18 }, (_, index) => ({
    name: `mcp_tool_action_${index + 1}`,
    description: `Perform operation ${index + 1} on the connected external service.`,
    is_enabled: index % 3 !== 0,
    is_read_only: index % 2 === 0,
    is_destructive: index % 5 === 0,
}))

const longTools: McpToolData[] = [
    {
        name: "execute_automated_deployment_pipeline_rollback_with_audit_log_confirmation",
        description:
            "Roll back an active production deployment to the previous immutable release artifact while recording an audit entry, notifying on-call channels, and verifying post-rollback health checks across every region.",
        is_enabled: false,
        is_read_only: false,
        is_destructive: true,
    },
    {
        name: "read_aggregated_observability_diagnostics_snapshot_for_environment",
        description:
            "Collect recent error rates, p95 latency histograms, queue depths, and dependency saturation metrics without modifying any remote state.",
        is_enabled: true,
        is_read_only: true,
        is_destructive: false,
    },
]

const meta = preview.meta({
    title: "Blocks/Settings/McpServerTools",
    component: McpServerTools,
    parameters: { layout: "padded" },
    args: {
        mode: "manual",
        tools: sampleTools,
        onModeChange: fn(),
        onToolToggle: fn(),
    },
    decorators: [
        (Story) => (
            <div className="max-w-4xl">
                <Story />
            </div>
        ),
    ],
})

export const Automatic = meta.story({
    args: { mode: "automatic" },
})

export const Manual = meta.story({
    args: { mode: "manual" },
})

export const Empty = meta.story({
    args: { mode: "manual", tools: [] },
})

export const Loading = meta.story({
    args: { mode: "manual", tools: [], isLoading: true },
})

export const LoadError = meta.story({
    args: { mode: "manual", tools: [], error: "Could not load tools. Refresh the server and try again." },
})

export const LongList = meta.story({
    args: { mode: "manual", tools: longListTools },
})

export const LongNamesAndDescriptions = meta.story({
    args: { mode: "manual", tools: longTools },
})
