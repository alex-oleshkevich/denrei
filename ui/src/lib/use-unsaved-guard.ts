import { useEffect } from "react"

/** The browser asks before it closes or reloads a page that still has something to save. */
export function useUnsavedGuard(isDirty: boolean) {
    useEffect(() => {
        if (!isDirty) return
        const warn = (event: BeforeUnloadEvent) => event.preventDefault()
        window.addEventListener("beforeunload", warn)
        return () => window.removeEventListener("beforeunload", warn)
    }, [isDirty])
}
