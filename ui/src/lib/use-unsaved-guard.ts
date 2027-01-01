import { createContext, useContext, useLayoutEffect } from "react"

export type UnsavedTabs = Map<(event: BeforeUnloadEvent) => void, string>
export const UnsavedChanges = createContext<{ pending: UnsavedTabs; tabId: string } | null>(null)

/** Asks before the page closes while there is text that the server does not have. */
export function useUnsavedGuard(isDirty: boolean) {
    const scope = useContext(UnsavedChanges)
    const pending = scope?.pending
    const tabId = scope?.tabId
    useLayoutEffect(() => {
        if (!isDirty) return
        const ask = (event: BeforeUnloadEvent) => event.preventDefault()
        if (tabId) pending?.set(ask, tabId)
        window.addEventListener("beforeunload", ask)
        return () => {
            pending?.delete(ask)
            window.removeEventListener("beforeunload", ask)
        }
    }, [isDirty, pending, tabId])
}
