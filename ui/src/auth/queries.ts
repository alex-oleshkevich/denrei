import { queryOptions } from "@tanstack/react-query"
import { ApiError, api, type TokenGetter } from "@/lib/api"

const ME_STALE_TIME_MS = 60_000

export type AppConfig = {
    auth_mode: "none" | "password" | "clerk"
    signup_open: boolean
    clerk_publishable_key: string | null
}

export type WorkspaceMembership = { workspace_id: string; name: string; slug: string; role: string }

export type CurrentUser = { user_id: string; name: string; email: string; workspaces: WorkspaceMembership[] }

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
