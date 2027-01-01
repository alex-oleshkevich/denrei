import { toast } from "@denrei/kit/components/ui/toast"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useAuthAdapter } from "@/auth/adapter"
import type { ProjectAccess } from "@/features/projects"
import { api } from "@/lib/api"
import { workspaceQueryKey } from "@/lib/live/sync"
import type { ConnectionData, NewKeyInput } from "./ConnectionsSection"

export function useConnections(slug: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const base = `/api/workspaces/${encodeURIComponent(slug)}/connections`
    const queryKey = workspaceQueryKey(slug, "connections")
    const query = useQuery({ queryKey, queryFn: () => api<ConnectionData[]>("GET", base, undefined, getToken) })
    const refresh = () => queryClient.invalidateQueries({ queryKey })

    return {
        connections: query.data ?? [],
        isLoading: query.isLoading,
        error: query.isError ? "Could not load connections. Try again." : undefined,
        onCreate: async (input: NewKeyInput) => {
            const created = await api<{ token: string }>("POST", base, input, getToken)
            await refresh()
            return created.token
        },
        onEditProjects: async (connection_id: string, project_ids: ProjectAccess) => {
            await api("PATCH", `${base}/${connection_id}`, { project_ids }, getToken)
            await refresh()
        },
        onRotate: async (connection_id: string) => {
            const rotated = await api<{ token: string }>("POST", `${base}/${connection_id}/rotate`, undefined, getToken)
            return rotated.token
        },
        onRevoke: (connection_id: string) =>
            api("DELETE", `${base}/${connection_id}`, undefined, getToken).then(refresh, (error) =>
                toast.add({ title: error instanceof Error ? error.message : "Something went wrong", type: "error" }),
            ),
    }
}
