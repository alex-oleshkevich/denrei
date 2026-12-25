import { useSyncExternalStore } from "react"
import { useIsMobile } from "./use-is-mobile"

const listeners = new Set<() => void>()
let inset = 0

function measure() {
    const viewport = window.visualViewport
    // Zooming in shrinks the visual viewport too.
    if (!viewport || viewport.scale > 1) return 0
    return Math.max(0, Math.round(document.documentElement.clientHeight - viewport.height - viewport.offsetTop))
}

function update() {
    inset = measure()
    for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
    const viewport = window.visualViewport
    if (listeners.size === 0 && viewport) {
        inset = measure()
        viewport.addEventListener("resize", update)
        viewport.addEventListener("scroll", update)
    }
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
        if (listeners.size > 0 || !viewport) return
        viewport.removeEventListener("resize", update)
        viewport.removeEventListener("scroll", update)
    }
}

const subscribeNothing = () => () => undefined

/** Pixels the on-screen keyboard covers at the bottom of the layout viewport; 0 on desktop. */
export function useKeyboardInset(): number {
    const isMobile = useIsMobile()
    return useSyncExternalStore(
        isMobile ? subscribe : subscribeNothing,
        // Before the first subscriber the cached value may be stale, so measure directly.
        () => (isMobile ? (listeners.size > 0 ? inset : measure()) : 0),
        () => 0,
    )
}
