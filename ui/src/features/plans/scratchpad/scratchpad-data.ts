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
/** `base` is the text the server has as far as this tab knows, which a save must start from. */
type Scratchpad = { text: string; state: SaveState; base?: string }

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
        const show = (text: string, state: SaveState, base = read()?.base) =>
            queryClient.setQueryData<Scratchpad>(queryKey, { text, state, base })

        return async (text: string, startedFrom = read()?.text) => {
            void queryClient.cancelQueries({ queryKey, exact: true })
            if (text.length > SCRATCHPAD_MAX_LENGTH) {
                show(text, "failed")
                return
            }
            const isUnsaved = read()?.state !== "saved"
            show(text, "saving", isUnsaved ? read()?.base : startedFrom)

            try {
                await scratchpadSaves.saveInOrder(path, async () => {
                    await api<void>("PUT", path, { text, base: read()?.base }, getToken)
                    const now = read()
                    if (now) show(now.text, now.text === text ? "saved" : now.state, text)
                })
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
