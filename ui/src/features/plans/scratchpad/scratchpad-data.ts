import { toast } from "@denrei/kit/components/ui/toast"
import { useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api, apiErrorMessage } from "@/lib/api"
import { useLiveFetch } from "@/lib/live"
import { createSaveQueue } from "@/lib/live/save-queue"
import { workspaceQueryKey } from "@/lib/live/sync"
import { planPath } from "../plans-data"

export const SCRATCHPAD_MAX_LENGTH = 100_000

export type SaveState = "saved" | "saving" | "failed"
type Scratchpad = { text: string; state: SaveState }

const scratchpadSaves = createSaveQueue<void>()

export function usePlanScratchpad(slug: string, planId: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const path = `${planPath(slug, planId)}/scratchpad`
    const queryKey = useMemo(() => workspaceQueryKey(slug, "plan_scratchpads", planId), [slug, planId])
    const query = useLiveFetch<Scratchpad>(slug, "plan_scratchpads", planId, async () => {
        // The server does not have this text yet, so its older one must not replace it.
        const shown = queryClient.getQueryData<Scratchpad>(queryKey)
        if (shown && shown.state !== "saved") return shown
        const { text } = await api<{ text: string }>("GET", path, undefined, getToken)
        return { text, state: "saved" }
    })

    const save = useMemo(() => {
        const read = () => queryClient.getQueryData<Scratchpad>(queryKey)
        const show = (text: string, state: SaveState) => queryClient.setQueryData<Scratchpad>(queryKey, { text, state })

        return async (text: string) => {
            void queryClient.cancelQueries({ queryKey, exact: true })
            if (text.length > SCRATCHPAD_MAX_LENGTH) {
                show(text, "failed")
                return
            }
            show(text, "saving")

            try {
                await scratchpadSaves.saveInOrder(path, () => api<void>("PUT", path, { text }, getToken))
                if (read()?.text === text) show(text, "saved")
            } catch (failure) {
                if (read()?.text !== text) return
                show(text, "failed")
                toast.add({
                    title: "The scratchpad is not saved",
                    description: apiErrorMessage(failure),
                    type: "error",
                })
            }
        }
    }, [queryClient, queryKey, path, getToken])

    return {
        scratchpad: query.data,
        error: query.isError ? "Check your connection and try again." : undefined,
        retry: () => void query.refetch(),
        save,
    }
}
