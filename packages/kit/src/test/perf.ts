import * as React from "react"

export const INTERACTION_BUDGET_MS = 1000 / 120
export const OVERLAY_BUDGET_MS = 1000 / 60
export const DIALOG_BUDGET_MS = 25
export const PICKER_BUDGET_MS = 1000 / 30

const WARMUP_RUNS = 3
// 100 runs make the p95 the 5th-worst run, not the 2nd-worst of 20.
const MEASURED_RUNS = 100
const P95 = 0.95

type Interaction = {
    prepare?: () => unknown
    run: () => unknown
}

const afterQueuedWork = () =>
    new Promise<void>((resolve) => {
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = () => resolve()
        port2.postMessage(null)
    })

/** Reads `offsetHeight` to force the style pass: the next `requestAnimationFrame` reads 16.7 ms in headless Chromium (60 Hz) for any interaction. */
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

async function untilGone(selector: string): Promise<void> {
    while (document.querySelector(selector)) await new Promise(requestAnimationFrame)
}

export async function closeWithEscape(selector: string): Promise<void> {
    if (!document.querySelector(selector)) return
    document.querySelector(selector)?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    await untilGone(selector)
}

/** Stories' instrumented `userEvent` costs more than the app does, so timed runs press with this. */
export function press(element: Element): void {
    const { left, top, width, height } = element.getBoundingClientRect()
    const init = { bubbles: true, cancelable: true, clientX: left + width / 2, clientY: top + height / 2, button: 0 }
    element.dispatchEvent(new PointerEvent("pointerdown", { ...init, pointerType: "mouse", isPrimary: true }))
    element.dispatchEvent(new MouseEvent("mousedown", init))
    element.dispatchEvent(new PointerEvent("pointerup", { ...init, pointerType: "mouse", isPrimary: true }))
    element.dispatchEvent(new MouseEvent("mouseup", init))
    element.dispatchEvent(new MouseEvent("click", init))
}

export function typeInto(input: HTMLInputElement, text: string): void {
    // React tracks the value it last wrote; the prototype's setter bypasses that, so React sees the change.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, input.value + text)
    input.dispatchEvent(new InputEvent("input", { bubbles: true, data: text, inputType: "insertText" }))
}
