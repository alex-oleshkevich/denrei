import { createContext, useContext, useEffect } from "react"

export const UnsavedChanges = createContext<Set<(event: BeforeUnloadEvent) => void> | null>(null)

/** Asks before the page closes while there is text that the server does not have. */
export function useUnsavedGuard(isDirty: boolean) {
    const pending = useContext(UnsavedChanges)
    useEffect(() => {
        if (!isDirty) return
        const ask = (event: BeforeUnloadEvent) => event.preventDefault()
        pending?.add(ask)
        window.addEventListener("beforeunload", ask)
        return () => {
            pending?.delete(ask)
            window.removeEventListener("beforeunload", ask)
        }
    }, [isDirty, pending])
}
