import { fn } from "storybook/test"
import { longServerName, longServerUrl, sampleMcpServer } from "@/test/mcp-samples"
import { sampleProjects } from "@/test/sample-data"
import preview from "../../../../.storybook/preview"
import { McpServerDetail } from "./McpServerDetail"

const meta = preview.meta({
    title: "Blocks/Settings/McpServerDetail",
    component: McpServerDetail,
    parameters: { layout: "padded" },
    args: {
        server: sampleMcpServer,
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
        server: { ...sampleMcpServer, project_ids: sampleProjects.slice(0, 2).map((project) => project.project_id) },
    },
})

export const ReconnectNeeded = meta.story({
    args: {
        server: {
            ...sampleMcpServer,
            status: "reconnect_needed",
            last_error: "OAuth refresh token expired. Reconnect to authorize again.",
        },
    },
})

export const UnreachableError = meta.story({
    args: {
        server: {
            ...sampleMcpServer,
            status: "unreachable",
            last_error: "Request timed out after 10s while connecting to api.githubcopilot.com.",
        },
    },
})

export const NotConnected = meta.story({
    args: {
        server: {
            ...sampleMcpServer,
            status: "not_connected",
            connected_by: null,
        },
    },
})

export const LongNamesAndError = meta.story({
    args: {
        server: {
            ...sampleMcpServer,
            name: longServerName,
            url: longServerUrl,
            connected_by: "Grace Brewster Murray Hopper (Platform Reliability Engineering)",
            status: "unreachable",
            last_error:
                "TLS handshake failed with upstream server extremely-long-subdomain-for-staging-cluster.internal.example.com:443 after receiving an unexpected EOF during certificate verification.",
        },
    },
})

export const Empty = meta.story({
    args: {
        projects: [],
        server: { ...sampleMcpServer, status: "not_connected", project_ids: [], connected_by: null },
    },
})

export const Loading = meta.story({
    args: { server: undefined },
})
