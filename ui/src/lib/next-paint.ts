/** Resolves right after the browser paints. A hidden tab paints nothing, so it does not wait. */
export function nextPaint() {
    if (document.hidden) return Promise.resolve()
    return new Promise<void>((resolve) => {
        requestAnimationFrame(() => setTimeout(resolve))
    })
}
