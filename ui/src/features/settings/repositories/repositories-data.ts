import { useQuery } from "@tanstack/react-query"
import { useAuthAdapter } from "@/auth/adapter"
import { api } from "@/lib/api"
import { workspaceQueryKey } from "@/lib/live/sync"
import type { AvailableRepository } from "./RepositoriesSection"

export function useAvailableRepositories(slug: string, project_id: string | undefined, enabled: boolean) {
    const { getToken } = useAuthAdapter()
    const query = useQuery({
        queryKey: workspaceQueryKey(slug, "available_repositories", project_id ?? ""),
        queryFn: () => {
            const path = `/api/workspaces/${encodeURIComponent(slug)}/projects/${project_id}/repositories/available`
            return api<AvailableRepository[]>("GET", path, undefined, getToken)
        },
        enabled: enabled && project_id !== undefined,
        retry: false,
    })

    return {
        repositories: query.data,
        hasLoadError: query.isError && !query.isFetching,
        retry: () => void query.refetch(),
    }
}
