import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useParams } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { liveSync } from "@/lib/live"
import { createOfflineTracker } from "@/lib/live/offline-tracker"
import { notifySessionEnded } from "@/lib/query-client"

const accessQueryKey = (slug: string) => ["workspace-access", slug] as const

export function useWorkspaceAccess(slug: string): boolean {
    const { data } = useQuery({
        queryKey: accessQueryKey(slug),
        queryFn: () => true,
        staleTime: Number.POSITIVE_INFINITY,
    })
    return data ?? true
}

export function useLiveSync(): boolean {
    const { workspace } = useParams({ strict: false })
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const [offline, setOffline] = useState(false)

    useEffect(() => {
        if (!workspace) return
        const tracker = createOfflineTracker(setOffline)
        tracker.reset()
        queryClient.setQueryData(accessQueryKey(workspace), true)
        const stop = liveSync.connect({
            slug: workspace,
            getToken,
            onState: (state) => {
                if (state === "forbidden") queryClient.setQueryData(accessQueryKey(workspace), false)
                tracker.update(state)
            },
            onSessionEnded: notifySessionEnded,
        })
        return () => {
            stop()
            tracker.stop()
        }
    }, [workspace, getToken, queryClient])

    return offline
}
