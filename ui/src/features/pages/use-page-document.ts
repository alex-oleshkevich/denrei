import type { Collaboration } from "@denrei/editor"
import { type Hue, hueFor } from "@denrei/kit/components/app/initial-mark"
import { useEffect, useMemo, useState } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import type { PageDocumentState } from "@/lib/page-document"
import { notifySessionEnded } from "@/lib/query-client"

type Person = { id: string; name: string; hue: Hue }

export function usePageDocument(workspace: string, page_id: string, isTrashed: boolean) {
    const { getToken } = useAuthAdapter()
    const [state, setState] = useState<PageDocumentState>()
    // Text that was not sent stays on the screen, so that the person can copy it.
    const isClosed = isTrashed && !state?.hasUnsent()

    useEffect(() => {
        if (isClosed) return
        let close: (() => void) | undefined
        let isStopped = false
        // Yjs loads with the first open page, never with the app.
        void import("@/lib/page-document").then(({ openPageDocument }) => {
            if (isStopped) return
            close = openPageDocument({
                url: `/api/workspaces/${encodeURIComponent(workspace)}/pages/${page_id}/ws`,
                getToken,
                onSessionEnded: notifySessionEnded,
                onChange: setState,
            })
        })
        return () => {
            isStopped = true
            close?.()
            setState(undefined)
        }
    }, [workspace, page_id, isClosed, getToken])

    return state
}

export function usePagePeople(state: PageDocumentState | undefined, viewer_id: string, people: readonly Person[]) {
    const awareness = state?.awareness
    const [user_ids, setUserIds] = useState<readonly string[]>([])

    useEffect(() => {
        if (!awareness) return setUserIds([])
        const read = () => {
            const present = new Set([...awareness.getStates().values()].map((entry) => entry.user_id))
            const next = [...present].filter((user_id) => typeof user_id === "string" && user_id !== viewer_id)
            setUserIds((current) => (current.join() === next.join() ? current : next))
        }
        read()
        awareness.on("change", read)
        return () => awareness.off("change", read)
    }, [awareness, viewer_id])

    const present = useMemo(
        () => user_ids.flatMap((user_id) => people.find((person) => person.id === user_id) ?? []),
        [user_ids, people],
    )

    const doc = state?.isSynced ? state.doc : undefined
    const collaboration = useMemo<Collaboration | undefined>(() => {
        if (!doc || !awareness) return undefined
        const personOf = (clientId: number) => {
            const user_id = awareness.getStates().get(clientId)?.user_id
            const person = people.find((candidate) => candidate.id === user_id)
            return { name: person?.name ?? "Someone", hue: person?.hue ?? hueFor(String(clientId)) }
        }
        return { document: doc, awareness, personOf }
    }, [doc, awareness, people])

    return { present, collaboration }
}
