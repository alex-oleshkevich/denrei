import type { Point } from "./measure"

const DRAG_START_PX = 5
const HOLD_MS = 200
const HOLD_REACH_PX = 8

type Press = { clientX: number; clientY: number }

type Gesture = {
    onMove: (at: Point, isDrag: boolean) => void
    /** `isDrag` is false for a plain click or tap. */
    onEnd: (at: Point, isDrag: boolean, event: PointerEvent) => void
    onCancel?: () => void
    /** A finger has to rest first. One that moves sooner scrolls what is under it. */
    isAfterHold?: boolean
}

/** The browser makes a click of a press that ends on the element where it began, also after a drag. */
function swallowClick() {
    const stop = new AbortController()
    window.addEventListener("click", (event) => event.stopPropagation(), { capture: true, signal: stop.signal })
    setTimeout(() => stop.abort())
}

/** Follows one press until it ends, also outside of the element. Escape cancels it. */
export function trackPointer(start: Press, { onMove, onEnd, onCancel, isAfterHold = false }: Gesture) {
    const stop = new AbortController()
    const { signal } = stop
    const pointOf = ({ clientX: x, clientY: y }: Press): Point => ({ x, y })
    const isFar = (event: Press, reach: number) =>
        Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) >= reach
    let isDrag = false

    const cancel = () => {
        stop.abort()
        onCancel?.()
    }
    if (isAfterHold) {
        const timer = setTimeout(() => {
            isDrag = true
            onMove(pointOf(start), isDrag)
        }, HOLD_MS)
        signal.addEventListener("abort", () => clearTimeout(timer))
        // The browser would scroll, or open its menu.
        for (const type of ["touchmove", "contextmenu"])
            window.addEventListener(type, (event) => isDrag && event.preventDefault(), { passive: false, signal })
    }

    window.addEventListener(
        "pointermove",
        (event) => {
            if (isAfterHold && !isDrag) return isFar(event, HOLD_REACH_PX) && cancel()
            isDrag ||= isFar(event, DRAG_START_PX)
            onMove(pointOf(event), isDrag)
        },
        { signal },
    )
    window.addEventListener(
        "pointerup",
        (event) => {
            stop.abort()
            if (isDrag) swallowClick()
            onEnd(pointOf(event), isDrag, event)
        },
        { signal },
    )
    window.addEventListener("pointercancel", cancel, { signal })
    window.addEventListener("keydown", ({ key }) => key === "Escape" && cancel(), { capture: true, signal })
}
