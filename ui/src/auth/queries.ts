import { toast } from "@denrei/kit/components/ui/toast"
import { queryOptions, useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"
import { ApiError, api, type TokenGetter } from "@/lib/api"

const ME_STALE_TIME_MS = 60_000

export type AppConfig = {
    auth_mode: "none" | "password" | "clerk"
    signup_open: boolean
    clerk_publishable_key: string | null
}

export type WorkspaceMembership = { workspace_id: string; name: string; slug: string; role: string }

export type CurrentUser = {
    user_id: string
    name: string
    email: string
    email_on_agent_stop: boolean
    workspaces: WorkspaceMembership[]
}

export const configQuery = queryOptions({
    queryKey: ["config"],
    queryFn: () => api<AppConfig>("GET", "/api/config"),
    staleTime: Number.POSITIVE_INFINITY,
})

export const meQueryKey = ["me"] as const

export const meQuery = (getToken?: TokenGetter) =>
    queryOptions({
        queryKey: meQueryKey,
        queryFn: async () => {
            try {
                return await api<CurrentUser>("GET", "/api/me", undefined, getToken)
            } catch (error) {
                if (error instanceof ApiError && error.status === 401) return null
                throw error
            }
        },
        staleTime: ME_STALE_TIME_MS,
        // The guards wait for it, so a paused query would block every navigation of an offline window.
        networkMode: "always",
    })

const emailOnAgentStopKey = ["me", "email_on_agent_stop"] as const

export function useEmailOnAgentStop(getToken: TokenGetter) {
    const queryClient = useQueryClient()
    // The route guards fetch `me`; this only follows the cache.
    const { data: me } = useQuery({ ...meQuery(getToken), enabled: false })
    const pending = useMutationState({
        filters: { mutationKey: emailOnAgentStopKey, status: "pending" },
        select: (mutation) => mutation.state.variables as boolean,
    })
    const { mutate } = useMutation({
        mutationKey: emailOnAgentStopKey,
        // One at a time, so the server ends with the last click.
        scope: { id: "email_on_agent_stop" },
        mutationFn: (email_on_agent_stop: boolean) =>
            api<CurrentUser>("PATCH", "/api/me", { email_on_agent_stop }, getToken),
        onSuccess: async (saved) => {
            // A read that started before the save would bring the old value back.
            await queryClient.cancelQueries({ queryKey: meQueryKey, exact: true })
            queryClient.setQueryData(meQueryKey, saved)
        },
        onError: (error) => toast.add({ title: error.message, type: "error" }),
    })
    const isOn = pending.at(-1) ?? me?.email_on_agent_stop

    return useMemo(() => (isOn === undefined ? undefined : { isOn, toggle: () => mutate(!isOn) }), [isOn, mutate])
}
