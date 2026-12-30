import { type RefObject, useLayoutEffect, useRef, useState } from "react"

/** The size of an element, and nothing before it is on the page. */
export function useElementSize(): [
    ref: RefObject<HTMLDivElement | null>,
    width: number | undefined,
    height: number | undefined,
] {
    const ref = useRef<HTMLDivElement>(null)
    const [width, setWidth] = useState<number>()
    const [height, setHeight] = useState<number>()

    useLayoutEffect(() => {
        const element = ref.current
        if (!element) return
        const measure = () => {
            setWidth(element.clientWidth)
            setHeight(element.clientHeight)
        }
        measure()
        const observer = new ResizeObserver(measure)
        observer.observe(element)
        return () => observer.disconnect()
    }, [])

    return [ref, width, height]
}
