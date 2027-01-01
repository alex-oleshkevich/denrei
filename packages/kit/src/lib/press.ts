const PRESS_SLOP_PX = 8
// Past the 150 ms fade in index.css.
const FADE_END_MS = 200

const PRESSABLE = ".press-row, .press-shrink"
// The nearest of these takes the press, so a control inside a row takes it from the row, unless it stands for the row.
const TARGET = `:is(${PRESSABLE}, a, button, input:not([aria-hidden="true"]), select, textarea, label, [tabindex]:not([aria-hidden="true"]), [role="checkbox"], [role="radio"], [role="switch"]):not([data-row-target])`
// Disabled, or a div that does nothing when tapped.
const UNPRESSABLE = `:disabled, [aria-disabled="true"], [data-disabled]:not([data-disabled="false"]), div:not([tabindex], [role="button"], [role="link"], [role^="menuitem"], [role="option"], [role="tab"], [role="treeitem"], :has([data-row-target]))`

/** Marks what a finger or pen is on with `data-press`, in the next frame: `:active` waits for about 190 ms. */
export function installPressFeedback() {
    const fadeTimers = new WeakMap<Element, number>()
    let pressed: Element | null = null
    let start = { x: 0, y: 0 }

    const release = () => {
        const element = pressed
        if (!element) return
        pressed = null
        element.setAttribute("data-press", "off")
        const timer = window.setTimeout(() => {
            fadeTimers.delete(element)
            element.removeAttribute("data-press")
        }, FADE_END_MS)
        fadeTimers.set(element, timer)
    }

    const press = (event: PointerEvent) => {
        if (!event.isPrimary) return
        release()
        if (event.pointerType === "mouse") return
        const target = (event.target as Element).closest(TARGET)
        if (!target?.matches(PRESSABLE) || target.matches(UNPRESSABLE)) return
        window.clearTimeout(fadeTimers.get(target))
        pressed = target
        start = { x: event.clientX, y: event.clientY }
        target.setAttribute("data-press", "on")
    }

    const move = (event: PointerEvent) => {
        if (!pressed || !event.isPrimary) return
        if (Math.hypot(event.clientX - start.x, event.clientY - start.y) >= PRESS_SLOP_PX) release()
    }

    // Capture, so a component that stops the event cannot hide it.
    const options = { capture: true, passive: true }
    document.addEventListener("pointerdown", press, options)
    document.addEventListener("pointermove", move, options)
    document.addEventListener("pointerup", release, options)
    document.addEventListener("pointercancel", release, options)
}
