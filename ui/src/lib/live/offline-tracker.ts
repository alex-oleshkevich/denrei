import type { SocketState } from "./socket"
import { OFFLINE_AFTER_MS } from "./sync"

export function createOfflineTracker(onChange: (offline: boolean) => void) {
    let timer: ReturnType<typeof setTimeout> | undefined

    function reset() {
        clearTimeout(timer)
        timer = undefined
        onChange(false)
    }

    return {
        reset,
        stop: reset,
        update(state: SocketState) {
            if (state === "open" || state === "forbidden") return reset()
            timer ??= setTimeout(() => onChange(true), OFFLINE_AFTER_MS)
        },
    }
}
