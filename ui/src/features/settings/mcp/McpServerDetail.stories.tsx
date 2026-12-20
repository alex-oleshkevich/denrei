import { fn } from "storybook/test"
import { sampleProjects } from "@/test/sample-data"
import preview from "../../../../.storybook/preview"
import { McpServerDetail } from "./McpServerDetail"
import type { McpServerData } from "./mcp-data"

const API = sampleProjects[0]?.project_id ?? ""
const MOB = sampleProjects[1]?.project_id ?? ""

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

const meta = preview.meta({
    title: "Blocks/Settings/McpServerDetail",
    component: McpServerDetail,
    parameters: { layout: "padded" },
    args: {
        server: baseServer,
        projects: sampleProjects,
        onProjectAccessChange: fn(),
        onRefresh: fn(),
        onReconnect: fn(),
    },
    decorators: [
        (Story) => (
            <div className="max-w-4xl">
                <Story />
            </div>
        ),
    ],
})

export const AllProjects = meta.story({})

export const ChosenProjects = meta.story({
    args: {
        server: { ...baseServer, project_ids: [API, MOB] },
    },
})

export const ReconnectNeeded = meta.story({
    args: {
        server: {
            ...baseServer,
            status: "reconnect_needed",
            last_error: "OAuth refresh token expired. Reconnect to authorize again.",
        },
    },
})

export const UnreachableError = meta.story({
    args: {
        server: {
            ...baseServer,
            status: "unreachable",
            last_error: "Request timed out after 10s while connecting to api.githubcopilot.com.",
        },
    },
})

export const NotConnected = meta.story({
    args: {
        server: {
            ...baseServer,
            status: "not_connected",
            connected_by: null,
        },
    },
})

export const LongNamesAndError = meta.story({
    args: {
        server: {
            ...baseServer,
            name: "Enterprise internal developer productivity and release orchestration MCP server",
            url: "https://extremely-long-subdomain-for-staging-cluster.internal.example.com/mcp/v2",
            connected_by: "Grace Brewster Murray Hopper (Platform Reliability Engineering)",
            status: "unreachable",
            last_error:
                "TLS handshake failed with upstream server extremely-long-subdomain-for-staging-cluster.internal.example.com:443 after receiving an unexpected EOF during certificate verification.",
        },
    },
})
