import type { ProjectAccess } from "@/features/projects"

export type McpServerStatus = "connected" | "not_connected" | "reconnect_needed" | "unreachable"

export type McpAuthKind = "none" | "oauth" | "headers"

export type McpToolMode = "automatic" | "manual"

export type McpHeaderInput = {
    name: string
    value: string
}

export type McpToolData = {
    name: string
    description: string
    is_enabled: boolean
    is_read_only: boolean
    is_destructive: boolean
}

export type McpServerData = {
    mcp_server_id: string
    name: string
    url: string
    status: McpServerStatus
    project_ids: ProjectAccess
    connected_by: string | null
    last_error: string | null
}

export const serverHost = (url: string) => new URL(url).host
