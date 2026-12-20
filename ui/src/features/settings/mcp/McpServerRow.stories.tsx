import { EmptyState } from "@denrei/kit/components/app/chrome"
import { SettingsBox } from "@denrei/kit/components/app/settings/layout"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Server } from "lucide-react"
import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { McpServerRow } from "./McpServerRow"
import type { McpServerData } from "./mcp-data"

const SKELETON_ROW_IDS = ["first", "second", "third"]

const baseServer: McpServerData = {
    mcp_server_id: "01900000-0000-7000-8000-0000000006a1",
    name: "GitHub",
    handle: "github",
    url: "https://api.githubcopilot.com/mcp/",
    status: "connected",
    project_ids: null,
    connected_by: "Grace Hopper",
    last_error: null,
}

const longListServers: McpServerData[] = Array.from({ length: 18 }, (_, index) => {
    const statuses = ["connected", "not_connected", "reconnect_needed", "unreachable"] as const
    return {
        ...baseServer,
        mcp_server_id: `01900000-0000-7000-8000-0000000006${String(index).padStart(2, "0")}`,
        name: `Integration server ${index + 1}`,
        handle: `server-${index + 1}`,
        url: `https://mcp-${index + 1}.example.com/v1`,
        status: statuses[index % statuses.length] ?? "connected",
    }
})

const handlers = {
    onRefresh: fn(),
    onReconnect: fn(),
    onRemove: fn(),
}

const meta = preview.meta({
    title: "Blocks/Settings/McpServerRow",
    component: McpServerRow,
    parameters: { layout: "padded" },
    args: { server: baseServer, ...handlers },
    decorators: [
        (Story) => (
            <div className="max-w-4xl">
                <SettingsBox>
                    <Story />
                </SettingsBox>
            </div>
        ),
    ],
})

export const Connected = meta.story({})

export const NotConnected = meta.story({
    args: { server: { ...baseServer, status: "not_connected", connected_by: null } },
})

export const ReconnectNeeded = meta.story({
    args: { server: { ...baseServer, status: "reconnect_needed" } },
})

export const Unreachable = meta.story({
    args: { server: { ...baseServer, status: "unreachable" } },
})

export const LongNames = meta.story({
    args: {
        server: {
            ...baseServer,
            name: "Enterprise internal developer productivity and release orchestration MCP server",
            url: "https://extremely-long-subdomain-for-staging-cluster.internal.example.com/mcp/v2",
            status: "reconnect_needed",
        },
    },
})

export const LongList = meta.story({
    render: (args) => (
        <>
            {longListServers.map((server) => (
                <McpServerRow
                    key={server.mcp_server_id}
                    server={server}
                    onRefresh={args.onRefresh}
                    onReconnect={args.onReconnect}
                    onRemove={args.onRemove}
                />
            ))}
        </>
    ),
})

export const EmptyList = meta.story({
    render: () => (
        <EmptyState
            icon={<Server />}
            title="No MCP servers"
            description="Add an MCP server to expose its tools to agents."
        />
    ),
})

export const Loading = meta.story({
    render: () => (
        <>
            {SKELETON_ROW_IDS.map((row_id) => (
                <div key={row_id} className="flex min-h-14 items-center gap-3 p-4">
                    <Skeleton className="size-4 rounded-md" />
                    <div className="flex flex-1 flex-col gap-1.5">
                        <Skeleton className="h-4 w-32" />
                        <Skeleton className="h-3 w-48" />
                    </div>
                    <Skeleton className="h-4 w-24" />
                </div>
            ))}
        </>
    ),
})

export const LoadError = meta.story({
    render: () => (
        <p role="alert" className="py-10 text-center text-error text-ui">
            Could not load MCP servers. Try again.
        </p>
    ),
})
