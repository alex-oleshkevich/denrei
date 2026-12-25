import { toast } from "@denrei/kit/components/ui/toast"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { useAuthAdapter } from "./adapter"
import { clearCachedData } from "./clear-cached-data"
import { meQuery, type WorkspaceMembership } from "./queries"

type Credentials = { email: string; password: string }
type NewAccount = Credentials & { name: string }
type PasswordReset = Credentials & { token: string; password_confirmation: string }
type NewWorkspace = { name: string; slug: string }

function useAuthedApi() {
    const queryClient = useQueryClient()
    const { getToken } = useAuthAdapter()
    return {
        send: <T>(method: "GET" | "POST", path: string, body?: unknown) => api<T>(method, path, body, getToken),
        // A login, sign-up, reset or new workspace changes what /api/me answers, so its cache is bypassed.
        refreshMe: () => queryClient.fetchQuery({ ...meQuery(getToken), staleTime: 0 }),
    }
}

export function useSignIn() {
    const { send, refreshMe } = useAuthedApi()
    return useMutation({
        mutationFn: async (credentials: Credentials) => {
            await send("POST", "/api/login", credentials)
            return refreshMe()
        },
    })
}

export function useSignUp() {
    const { send, refreshMe } = useAuthedApi()
    return useMutation({
        mutationFn: async (account: NewAccount) => {
            await send("POST", "/api/register", account)
            return refreshMe()
        },
    })
}

export function useForgotPassword() {
    const { send } = useAuthedApi()
    return useMutation({ mutationFn: (email: string) => send("POST", "/api/forgot-password", { email }) })
}

export function useResetPassword() {
    const { send, refreshMe } = useAuthedApi()
    return useMutation({
        mutationFn: async (reset: PasswordReset) => {
            await send("POST", "/api/reset-password", reset)
            return refreshMe()
        },
    })
}

export function useCreateWorkspace() {
    const { send, refreshMe } = useAuthedApi()
    return useMutation({
        mutationFn: async (workspace: NewWorkspace) => {
            const created = await send<WorkspaceMembership>("POST", "/api/workspaces", workspace)
            await refreshMe()
            return created
        },
    })
}

export function useAcceptInvitation(token: string) {
    const { send, refreshMe } = useAuthedApi()
    return useMutation({
        mutationFn: async () => {
            const accepted = await send<{ workspace: { slug: string } }>(
                "POST",
                `/api/invitations/${encodeURIComponent(token)}/accept`,
            )
            await refreshMe()
            return accepted.workspace.slug
        },
    })
}

export function useSignOut() {
    const queryClient = useQueryClient()
    const { signOut } = useAuthAdapter()
    return useMutation({
        mutationFn: signOut,
        onSuccess: () => clearCachedData(queryClient),
        onError: (error) => toast.add({ title: error.message, type: "error" }),
    })
}
