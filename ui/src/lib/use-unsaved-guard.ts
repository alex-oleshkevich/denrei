import { useEffect } from "react"

/** Asks before the page closes while there is text that the server does not have. */
export function useUnsavedGuard(isDirty: boolean) {
    useEffect(() => {
        if (!isDirty) return
        const ask = (event: BeforeUnloadEvent) => event.preventDefault()
        window.addEventListener("beforeunload", ask)
        return () => window.removeEventListener("beforeunload", ask)
    }, [isDirty])
}
