import { useSyncExternalStore } from "react"

export type OverlayName = "command" | "shortcuts"

let active: OverlayName | null = null
const listeners = new Set<() => void>()

function setActive(next: OverlayName | null) {
    active = next
    for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
    listeners.add(listener)
    return () => listeners.delete(listener)
}

export const openOverlay = (name: OverlayName) => setActive(name)
export const closeOverlay = () => setActive(null)
export const toggleOverlay = (name: OverlayName) => setActive(active === name ? null : name)

export function useActiveOverlay(): OverlayName | null {
    return useSyncExternalStore(subscribe, () => active)
}
