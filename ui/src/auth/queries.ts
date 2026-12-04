import { queryOptions } from "@tanstack/react-query"
import { ApiError, api, type TokenGetter } from "@/lib/api"

/** How long a cached /api/me is trusted before a guard asks the server again. */
const ME_STALE_TIME_MS = 60_000

export type AppConfig = {
    auth_mode: "none" | "password" | "clerk"
    signup_open: boolean
    clerk_publishable_key: string | null
}

export type WorkspaceMembership = { workspace_id: string; name: string; slug: string; role: string }

export type CurrentUser = { user_id: string; name: string; email: string; workspaces: WorkspaceMembership[] }

/** What the server runs as; it never changes while the page is open. */
export const configQuery = queryOptions({
    queryKey: ["config"],
    queryFn: () => api<AppConfig>("GET", "/api/config"),
    staleTime: Number.POSITIVE_INFINITY,
})

export const meQueryKey = ["me"] as const

/** The signed-in user, or `null` when there is no session (the server answers 401). */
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
    })
