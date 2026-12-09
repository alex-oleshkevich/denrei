import { useEffect, useState } from "react"

export function useAfterPaint(): boolean {
    const [ready, setReady] = useState(false)
    useEffect(() => {
        let timer = 0
        // The frame callback runs before the paint it belongs to; the timeout task runs after it.
        const frame = requestAnimationFrame(() => {
            timer = window.setTimeout(() => setReady(true))
        })
        return () => {
            cancelAnimationFrame(frame)
            window.clearTimeout(timer)
        }
    }, [])
    return ready
}
