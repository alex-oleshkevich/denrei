import { type RefObject, useEffect, useLayoutEffect, useRef } from "react"

/** When what had the focus leaves the page, the item that took its place gets it, or else the element of `ref`. */
export function useKeptFocus(ref: RefObject<HTMLElement | null>, itemSelector: string) {
    const last = useRef<{ element: Element; index: number }>(undefined)

    useEffect(() => {
        const root = ref.current
        const track = ({ target }: FocusEvent) => {
            if (!(target instanceof Element)) return
            const items = [...(root?.querySelectorAll(itemSelector) ?? [])]
            last.current = { element: target, index: items.findIndex((item) => item.contains(target)) }
        }
        root?.addEventListener("focusin", track)
        return () => root?.removeEventListener("focusin", track)
    }, [ref, itemSelector])

    useLayoutEffect(() => {
        if (!last.current || last.current.element.isConnected || document.activeElement !== document.body) return
        const items = ref.current?.querySelectorAll(itemSelector) ?? []
        const next = items[Math.min(Math.max(0, last.current.index), items.length - 1)]
        const target = next?.querySelector<HTMLElement>(":is(a, button):not([inert] *)") ?? ref.current
        target?.focus({ preventScroll: true })
    })
}
