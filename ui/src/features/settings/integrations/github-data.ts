import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api } from "@/lib/api"
import type { CodeHostData } from "./GithubSection"

export function useGithub(slug: string, isConfigured: boolean) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const path = `/api/workspaces/${encodeURIComponent(slug)}/github`
    const queryKey = ["github", slug]
    // shortcut: reads the first page of 100 accounts, page on when a workspace connects more.
    const query = useQuery({
        queryKey,
        queryFn: () => api<{ data: CodeHostData[] }>("GET", path, undefined, getToken),
        enabled: isConfigured,
    })
    const start = useMutation({
        mutationFn: (flow: "install" | "sign_in") => api<{ url: string }>("POST", `${path}/start`, { flow }, getToken),
        onSuccess: ({ url }) => window.location.assign(url),
    })
    const disconnect = useMutation({
        mutationFn: (code_host_id: string) => api("DELETE", `${path}/${code_host_id}`, undefined, getToken),
        onSettled: () => queryClient.invalidateQueries({ queryKey }),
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
