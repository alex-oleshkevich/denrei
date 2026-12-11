import { toast } from "@denrei/kit/components/ui/toast"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useAuthAdapter } from "@/auth/adapter"
import { api } from "@/lib/api"
import { useLiveFetch } from "@/lib/live"

type WorkspaceSettings = { session_close_days: number }

export function useWorkspaceSettings(slug: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const path = `/api/workspaces/${encodeURIComponent(slug)}`
    const query = useLiveFetch(slug, "workspaces", "", () => api<WorkspaceSettings>("GET", path, undefined, getToken))
    const change = useMutation({
        mutationFn: (session_close_days: number) =>
            api<WorkspaceSettings>("PATCH", path, { session_close_days }, getToken),
        onError: (error) =>
            toast.add({ title: error instanceof Error ? error.message : "Something went wrong", type: "error" }),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ["workspaces", slug, "workspaces"] }),
    })

    return {
        sessionCloseDays: query.data?.session_close_days ?? 0,
        isLoading: query.isLoading,
        error: query.isError ? "Could not load the workspace settings. Try again." : undefined,
        onRetry: () => void query.refetch(),
        onChangeCloseDays: (days: number) => change.mutate(days),
    }
}
