// Story helper for interaction speed: how long the page takes to show the result of one user action.
// Only story files import this module.

import * as React from "react"

/** One frame at 120 Hz: the p95 of every interaction. */
export const INTERACTION_BUDGET_MS = 1000 / 120

const WARMUP_RUNS = 3
const MEASURED_RUNS = 20
const P95 = 0.95

type Interaction = {
    /** Puts the page back where `run` starts (close the menu, clear the field). Not timed. */
    prepare?: () => unknown
    /** The user action, resolved once its events are dispatched. Timed. */
    run: () => unknown
}

/** Resolves in a task queued now: after the work the event started, including React's scheduled renders. */
const afterQueuedWork = () =>
    new Promise<void>((resolve) => {
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = () => resolve()
        port2.postMessage(null)
    })

/**
 * The p95 of the time from dispatching an event until the work it caused is done: handlers, React's renders, and the
 * style and layout pass the next frame would run (forced by reading `offsetHeight`). The raw time to the next
 * `requestAnimationFrame` callback would not do: headless Chromium runs frames at 60 Hz, so it reads 16.7 ms for any
 * interaction however cheap. Painting is not included. 20 runs follow 3 warm-up runs that let JIT and lazy chunks settle.
 */
export async function p95ToFrameReady({ prepare, run }: Interaction): Promise<number> {
    // Only React's development build exports `captureOwnerStack`. Timings from it say nothing about what users run.
    if ("captureOwnerStack" in React) throw new Error("Perf stories time production React: run `just ui-perf`")
    const durations: number[] = []
    for (let i = 0; i < WARMUP_RUNS + MEASURED_RUNS; i++) {
        await prepare?.()
        const start = performance.now()
        await run()
        await afterQueuedWork()
        void document.body.offsetHeight
        const duration = performance.now() - start
        if (i >= WARMUP_RUNS) durations.push(duration)
    }
    durations.sort((a, b) => a - b)
    return durations[Math.ceil(durations.length * P95) - 1] as number
}

/**
 * A mouse press on `element` as the browser dispatches it. Stories' instrumented `userEvent` serializes every call for
 * the interactions panel, which costs more than the app does, so timed runs press with this instead.
 */
export function press(element: Element): void {
    const { left, top, width, height } = element.getBoundingClientRect()
    const init = { bubbles: true, cancelable: true, clientX: left + width / 2, clientY: top + height / 2, button: 0 }
    element.dispatchEvent(new PointerEvent("pointerdown", { ...init, pointerType: "mouse", isPrimary: true }))
    element.dispatchEvent(new MouseEvent("mousedown", init))
    element.dispatchEvent(new PointerEvent("pointerup", { ...init, pointerType: "mouse", isPrimary: true }))
    element.dispatchEvent(new MouseEvent("mouseup", init))
    element.dispatchEvent(new MouseEvent("click", init))
}

/** Types `text` into `input` as one input event, like a keystroke that changes the value (see `press`). */
export function typeInto(input: HTMLInputElement, text: string): void {
    // React tracks the value it last wrote; the prototype's setter bypasses that, so React sees the change.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, input.value + text)
    input.dispatchEvent(new InputEvent("input", { bubbles: true, data: text, inputType: "insertText" }))
}
