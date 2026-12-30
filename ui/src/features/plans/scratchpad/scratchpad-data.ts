import { toast } from "@denrei/kit/components/ui/toast"
import { useQueryClient } from "@tanstack/react-query"
import { useMemo, useState } from "react"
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

/** Text that the server has not confirmed, and the text it was written on. */
export type ScratchpadDraft = { text: string; base: string }

export const scratchpadDraftKey = (slug: string, planId: string) => `denrei.scratchpad.${slug}.${planId}`

function readDraft(key: string): ScratchpadDraft | undefined {
    try {
        const { text, base } = JSON.parse(localStorage.getItem(key) ?? "{}")
        return typeof text === "string" && typeof base === "string" ? { text, base } : undefined
    } catch {
        return undefined
    }
}

function keepDraft(key: string, draft?: ScratchpadDraft) {
    try {
        if (draft) localStorage.setItem(key, JSON.stringify(draft))
        else localStorage.removeItem(key)
    } catch {
        // A browser that refuses storage keeps the text in the page only.
    }
}

const scratchpadSaves = createSaveQueue<void>()

export function usePlanScratchpad(slug: string, planId: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const path = `${planPath(slug, planId)}/scratchpad`
    const queryKey = useMemo(() => workspaceQueryKey(slug, "plan_scratchpads", planId), [slug, planId])
    const draftKey = scratchpadDraftKey(slug, planId)
    // What an earlier visit could not save.
    const [recovered, setRecovered] = useState(() => readDraft(draftKey))
    const query = useLiveFetch<Scratchpad>(slug, "plan_scratchpads", planId, async () => {
        // The server does not have this text yet, so its older one must not replace it.
        const shown = queryClient.getQueryData<Scratchpad>(queryKey)
        if (shown && shown.state !== "saved") return shown
        const { text } = await api<{ text: string }>("GET", path, undefined, getToken)
        return { text, state: "saved" }
    })

    const save = useMemo(() => {
        const read = () => queryClient.getQueryData<Scratchpad>(queryKey)
        const show = (text: string, state: SaveState, base = read()?.base) => {
            keepDraft(draftKey, state === "saved" ? undefined : { text, base: base ?? "" })
            queryClient.setQueryData<Scratchpad>(queryKey, { text, state, base })
        }

        return async (text: string, startedFrom = read()?.text) => {
            setRecovered(undefined)
            void queryClient.cancelQueries({ queryKey, exact: true })
            // While a text waits for the server, the next one starts from the same place.
            const base = read()?.state === "saved" ? startedFrom : read()?.base
            if (text.length > SCRATCHPAD_MAX_LENGTH) {
                show(text, "failed", base)
                return
            }
            show(text, "saving", base)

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
    }, [queryClient, queryKey, path, draftKey, getToken])

    const scratchpad = query.data
    const isOffered = scratchpad?.state === "saved" && recovered !== undefined && recovered.text !== scratchpad.text

    return {
        scratchpad,
        recovered: isOffered ? recovered : undefined,
        discardRecovered: () => {
            keepDraft(draftKey)
            setRecovered(undefined)
        },
        error: query.isError ? "Check your connection and try again." : undefined,
        retry: () => void query.refetch(),
        save,
    }
}
