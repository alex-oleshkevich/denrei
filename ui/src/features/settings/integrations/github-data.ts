import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useEffect } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api } from "@/lib/api"
import { useLiveFetch } from "@/lib/live"
import { workspaceQueryKey } from "@/lib/live/sync"
import type { CodeHostData } from "./GithubSection"

const MODEL = "code_hosts"

export function useGithub(slug: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const path = `/api/workspaces/${encodeURIComponent(slug)}/github`
    // shortcut: reads the first page of 100 accounts, page on when a workspace connects more.
    const query = useLiveFetch(slug, MODEL, "", () =>
        api<{ is_configured: boolean; data: CodeHostData[] }>("GET", path, undefined, getToken),
    )
    const disconnect = useMutation({
        mutationFn: (code_host_id: string) => api("DELETE", `${path}/${code_host_id}`, undefined, getToken),
        onSettled: () => queryClient.invalidateQueries({ queryKey: workspaceQueryKey(slug, MODEL, "") }),
    })
    const start = useMutation({
        mutationFn: (flow: "install" | "sign_in") => api<{ url: string }>("POST", `${path}/start`, { flow }, getToken),
        onMutate: disconnect.reset,
        onSuccess: ({ url }) => window.location.assign(url),
    })
    const { reset: resetStart } = start
    useEffect(() => {
        const onPageShow = (event: PageTransitionEvent) => {
            if (event.persisted) resetStart()
        }
        window.addEventListener("pageshow", onPageShow)
        return () => window.removeEventListener("pageshow", onPageShow)
    }, [resetStart])

    return {
        accounts: query.data?.data ?? [],
        isConfigured: query.data?.is_configured,
        isLoading: query.isLoading,
        error: query.isError ? "Could not load GitHub accounts. Try again." : undefined,
        actionError: (start.error ?? disconnect.error)?.message,
        isStarting: start.isPending || start.isSuccess,
        onRetry: () => void query.refetch(),
        onConnect: () => start.mutate("install"),
        onSignIn: () => start.mutate("sign_in"),
        onDisconnect: (code_host_id: string) => {
            start.reset()
            disconnect.mutate(code_host_id)
        },
    }
}
