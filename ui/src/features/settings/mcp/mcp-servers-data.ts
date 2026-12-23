import { toast } from "@denrei/kit/components/ui/toast"
import { useQueryClient } from "@tanstack/react-query"
import { useAuthAdapter } from "@/auth/adapter"
import type { ProjectAccess } from "@/features/projects"
import { ApiError, api, apiErrorMessage } from "@/lib/api"
import { useLiveFetch } from "@/lib/live"
import { workspaceQueryKey } from "@/lib/live/sync"

export const OAUTH_WORKSPACE_KEY = "mcp-oauth-workspace"

export type McpServerStatus = "connected" | "not_connected" | "reconnect_needed" | "unreachable"

export type McpAuthKind = "none" | "oauth" | "headers"

export type McpHeader = { name: string; value: string }

export type McpClient = { client_id: string; client_secret?: string }

export type McpTool = {
    tool_id: string
    name: string
    description: string
    is_enabled: boolean
    is_read_only: boolean
    is_destructive: boolean
}

export type McpServer = {
    mcp_server_id: string
    name: string
    handle: string
    url: string
    auth_kind: McpAuthKind
    status: McpServerStatus
    project_ids: ProjectAccess
    all_tools: boolean
    tools: McpTool[]
    /** The user id of the member who connected it. */
    connected_by: string | null
    last_error: string | null
}

export type NewMcpServer = Pick<McpServer, "name" | "handle" | "url" | "auth_kind"> & { headers?: McpHeader[] }

// Each PATCH waits for the server's previous one, so an older request never lands after a newer one.
const pendingPatches = new Map<string, Promise<McpServer>>()

export const showError = (error: unknown) => toast.add({ title: apiErrorMessage(error), type: "error" })

/** The sign-in start answers a 422 on `client_id` only when the provider needs a client. */
export const needsClient = (error: unknown) => error instanceof ApiError && Boolean(error.fields.client_id)

export function useMcpServers(slug: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const base = `/api/workspaces/${encodeURIComponent(slug)}/mcp-servers`
    const queryKey = workspaceQueryKey(slug, "mcp_servers", "")
    const query = useLiveFetch(slug, "mcp_servers", "", () => api<McpServer[]>("GET", base, undefined, getToken))

    const setServers = (update: (servers: McpServer[]) => McpServer[]) =>
        queryClient.setQueryData<McpServer[]>(queryKey, (servers) => servers && update(servers))
    const setServer = (server: McpServer) =>
        setServers((servers) =>
            servers.map((current) => (current.mcp_server_id === server.mcp_server_id ? server : current)),
        )
    const change = (server: McpServer, shown: Partial<McpServer>, body: object) => {
        setServer({ ...server, ...shown })
        const path = `${base}/${server.mcp_server_id}`
        const send = () => api<McpServer>("PATCH", path, body, getToken)
        const patch = (pendingPatches.get(path) ?? Promise.resolve()).then(send, send)
        pendingPatches.set(path, patch)
        patch.then(
            (saved) => pendingPatches.get(path) === patch && setServer(saved),
            (error) => {
                setServer(server)
                showError(error)
            },
        )
    }

    return {
        servers: query.data ?? [],
        isLoading: query.isLoading,
        error: query.isError ? apiErrorMessage(query.error) : undefined,
        onRetry: () => void query.refetch(),
        create: async (input: NewMcpServer) => {
            const server = await api<McpServer>("POST", base, input, getToken)
            void queryClient.invalidateQueries({ queryKey })
            return server
        },
        connect: async (server: McpServer, client: Partial<McpClient> = {}) => {
            const path = `${base}/${server.mcp_server_id}/oauth/start`
            const { authorization_url } = await api<{ authorization_url: string }>("POST", path, client, getToken)
            sessionStorage.setItem(OAUTH_WORKSPACE_KEY, slug)
            location.assign(authorization_url)
        },
        reconnectHeaders: async (server: McpServer, headers: McpHeader[]) => {
            setServer(await api<McpServer>("PATCH", `${base}/${server.mcp_server_id}`, { headers }, getToken))
            toast.add({ title: `Reconnected ${server.name}` })
        },
        refresh: (server: McpServer) =>
            void api("POST", `${base}/${server.mcp_server_id}/refresh`, undefined, getToken).then(
                () => toast.add({ title: `Refreshing ${server.name}` }),
                showError,
            ),
        remove: (server: McpServer) =>
            void api("DELETE", `${base}/${server.mcp_server_id}`, undefined, getToken).then(() => {
                setServers((servers) => servers.filter((current) => current.mcp_server_id !== server.mcp_server_id))
                toast.add({ title: `Removed ${server.name}` })
            }, showError),
        setProjectAccess: (server: McpServer, project_ids: ProjectAccess) =>
            change(server, { project_ids }, { project_ids }),
        // "Choose tools" starts from every current tool on, as the server does.
        setAllTools: (server: McpServer, all_tools: boolean) =>
            change(
                server,
                { all_tools, tools: server.tools.map((tool) => ({ ...tool, is_enabled: true })) },
                { all_tools },
            ),
        toggleTool: (server: McpServer, tool_id: string, is_enabled: boolean) =>
            change(
                server,
                { tools: server.tools.map((tool) => (tool.tool_id === tool_id ? { ...tool, is_enabled } : tool)) },
                { tools: [{ tool_id, is_enabled }] },
            ),
    }
}

export type McpServers = ReturnType<typeof useMcpServers>
