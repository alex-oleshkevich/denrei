import { type RefObject, useEffect, useRef } from "react"

const LONG_PRESS_MS = 500
const MAX_MOVE_PX = 10

/**
 * Calls back when a finger rests on the parent of `ref` beside its buttons and fields, and keeps the tap that ends it
 * from doing anything else. Of two parents, one in the other, the inner one gets the press.
 */
export function useLongPress(
    ref: RefObject<HTMLElement | null>,
    onLongPress: (clientX: number, clientY: number) => void,
) {
    const latest = useRef(onLongPress)
    latest.current = onLongPress

    useEffect(() => {
        const target = ref.current?.parentElement
        if (!target) return

        const stop = new AbortController()
        let timer = 0
        let start = { x: 0, y: 0 }
        let isPressed = false

        const cancel = () => clearTimeout(timer)
        const begin = (event: PointerEvent) => {
            cancel()
            isPressed = false
            if (event.pointerType !== "touch" || !event.isPrimary || !(event.target instanceof Element)) return
            if (event.target.closest("button, input, textarea, [data-long-press]") !== target) return
            start = { x: event.clientX, y: event.clientY }
            timer = window.setTimeout(() => {
                isPressed = true
                latest.current(start.x, start.y)
            }, LONG_PRESS_MS)
        }
        const move = (event: PointerEvent) => {
            if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > MAX_MOVE_PX) cancel()
        }

        const { signal } = stop
        target.dataset.longPress = ""
        target.addEventListener("pointerdown", begin, { signal })
        window.addEventListener("pointermove", move, { signal })
        window.addEventListener("pointerup", cancel, { signal })
        window.addEventListener("pointercancel", cancel, { signal })
        // Without this the browser turns the end of the touch into a click on what is under the finger now.
        target.addEventListener("touchend", (event) => isPressed && event.cancelable && event.preventDefault(), {
            signal,
            passive: false,
            capture: true,
        })
        // Android has its own event for a long press, and this one is answered already.
        target.addEventListener(
            "contextmenu",
            (event) => {
                if ((event as PointerEvent).pointerType !== "touch") return
                event.preventDefault()
                event.stopPropagation()
            },
            { signal },
        )
        return () => {
            cancel()
            stop.abort()
        }
    }, [ref])
}
