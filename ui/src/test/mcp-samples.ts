import type { McpServerData } from "@/features/settings/mcp/mcp-data"

export const sampleMcpServer: McpServerData = {
    mcp_server_id: "01900000-0000-7000-8000-0000000006a1",
    name: "GitHub",
    url: "https://api.githubcopilot.com/mcp/",
    status: "connected",
    project_ids: null,
    connected_by: "Grace Hopper",
    last_error: null,
}

export const longServerName = "Enterprise internal developer productivity and release orchestration MCP server"
export const longServerUrl = "https://extremely-long-subdomain-for-staging-cluster.internal.example.com/mcp/v2"
