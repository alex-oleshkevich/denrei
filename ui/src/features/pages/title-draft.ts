const CAPTURE_WINDOW_MS = 5000

let typed = ""
let release: (() => void) | undefined

const isTypingInField = (target: EventTarget | null) =>
    target instanceof HTMLElement && target.closest("input, textarea, [contenteditable]") !== null

export function captureTitleKeys() {
    release?.()
    typed = ""
    const onKeyDown = (event: KeyboardEvent) => {
        const isPrintable = event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey
        if (isPrintable && !isTypingInField(event.target)) typed += event.key
    }
    const timer = window.setTimeout(() => release?.(), CAPTURE_WINDOW_MS)
    window.addEventListener("keydown", onKeyDown)
    release = () => {
        window.clearTimeout(timer)
        window.removeEventListener("keydown", onKeyDown)
        release = undefined
    }
}

export function takeTypedTitle() {
    const text = typed
    typed = ""
    release?.()
    return text
}
