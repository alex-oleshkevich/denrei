import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { McpServerTools } from "./McpServerTools"
import type { McpToolData } from "./mcp-data"

const tool = (name: string, description: string, flags: Partial<McpToolData> = {}): McpToolData => ({
    name,
    description,
    is_enabled: true,
    is_read_only: false,
    is_destructive: false,
    ...flags,
})

const sampleTools = [
    tool("search_issues", "Search issues across repositories by query text.", { is_read_only: true }),
    tool("create_pull_request", "Open a new pull request from an existing branch."),
    tool("delete_branch", "Permanently delete a remote branch.", { is_enabled: false, is_destructive: true }),
    tool("get_file_contents", "Read a file from a repository at a branch or commit.", { is_read_only: true }),
]

const longListTools = Array.from({ length: 18 }, (_, index) =>
    tool(`mcp_tool_action_${index + 1}`, `Perform operation ${index + 1} on the connected external service.`, {
        is_enabled: index % 3 !== 0,
        is_read_only: index % 2 === 0,
        is_destructive: index % 5 === 0,
    }),
)

const longTools = [
    tool(
        "execute_automated_deployment_pipeline_rollback_with_audit_log_confirmation",
        "Roll back an active production deployment to the previous immutable release artifact while recording an audit entry, notifying on-call channels, and verifying post-rollback health checks across every region.",
        { is_enabled: false, is_destructive: true },
    ),
    tool(
        "read_aggregated_observability_diagnostics_snapshot_for_environment",
        "Collect recent error rates, p95 latency histograms, queue depths, and dependency saturation metrics without modifying any remote state.",
        { is_read_only: true },
    ),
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
