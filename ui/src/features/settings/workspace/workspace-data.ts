import { toast } from "@denrei/kit/components/ui/toast"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useAuthAdapter } from "@/auth/adapter"
import { api, apiErrorMessage } from "@/lib/api"
import { useLiveFetch } from "@/lib/live"
import { MANAGER_ROLES } from "@/lib/roles"

type WorkspaceSettings = { session_close_days: number; timezone: string; role: string }

export function useWorkspaceSettings(slug: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const path = `/api/workspaces/${encodeURIComponent(slug)}`
    const query = useLiveFetch(slug, "workspaces", "", () => api<WorkspaceSettings>("GET", path, undefined, getToken))
    const onSuccess = () => queryClient.invalidateQueries({ queryKey: ["workspaces", slug, "workspaces"] })
    const change = useMutation({
        mutationFn: (session_close_days: number) =>
            api<WorkspaceSettings>("PATCH", path, { session_close_days }, getToken),
        onError: (error) =>
            toast.add({ title: error instanceof Error ? error.message : "Something went wrong", type: "error" }),
        onSuccess,
    })
    const changeTimezone = useMutation({
        mutationFn: (timezone: string) => api<WorkspaceSettings>("PATCH", path, { timezone }, getToken),
        onSuccess,
    })

    return {
        sessionCloseDays: query.data?.session_close_days ?? 0,
        timezone: query.data?.timezone ?? "UTC",
        canManage: MANAGER_ROLES.includes(query.data?.role ?? ""),
        isLoading: query.isLoading,
        error: query.isError ? "Could not load the workspace settings. Try again." : undefined,
        timezoneError: changeTimezone.isError ? apiErrorMessage(changeTimezone.error, "timezone") : undefined,
        onRetry: () => void query.refetch(),
        onChangeCloseDays: (days: number) => change.mutate(days),
        onChangeTimezone: (timezone: string) => changeTimezone.mutate(timezone),
    }
}
