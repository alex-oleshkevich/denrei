import { type ReactNode, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"

const GAP_PX = 8
const HEIGHT_PX = 44
const OVERLAYS = '[role="dialog"], [role="menu"]'

export type SelectionToolbarProps = {
    "aria-label": string
    /** A selection counts only inside one element that matches this selector. */
    within: string
    /** Told of each change. While a dialog or menu has the selection, the last one stays. */
    onSelectionChange: (text: string) => void
    children: ReactNode
}

/** A toolbar below the selected text. */
export function SelectionToolbar({
    within,
    onSelectionChange,
    children,
    "aria-label": ariaLabel,
}: SelectionToolbarProps) {
    const [position, setPosition] = useState<{ top: number; left: number }>()
    const toolbar = useRef<HTMLDivElement>(null)
    const report = useRef(onSelectionChange)
    report.current = onSelectionChange

    useEffect(() => {
        let isSelecting = false
        const isOnToolbar = (event: Event) => toolbar.current?.contains(event.target as Node) === true

        const update = () => {
            const selection = window.getSelection()
            const node = selection?.anchorNode
            const anchor = node instanceof Element ? node : node?.parentElement
            if (anchor?.closest(OVERLAYS)) return
            const area = anchor?.closest(within)
            const text = area?.contains(selection?.focusNode ?? null) ? (selection?.toString().trim() ?? "") : ""
            report.current(text)
            // Under a pointer that still selects, the toolbar would take the selection with it.
            if (!selection || !text || isSelecting) return setPosition(undefined)
            const box = selection.getRangeAt(0).getBoundingClientRect()
            setPosition({
                top: Math.min(box.bottom + GAP_PX, window.innerHeight - HEIGHT_PX),
                left: Math.max(box.left, GAP_PX),
            })
        }
        const press = (event: PointerEvent) => {
            if (isOnToolbar(event)) return
            isSelecting = true
            setPosition(undefined)
        }
        const release = () => {
            isSelecting = false
            update()
        }
        // A press on the toolbar must not take the selection away.
        const keepSelection = (event: MouseEvent) => isOnToolbar(event) && event.preventDefault()

        const listeners = [
            ["selectionchange", update],
            ["scroll", update],
            ["pointerdown", press],
            ["pointerup", release],
            ["pointercancel", release],
            ["mousedown", keepSelection],
        ] as [string, EventListener][]
        for (const [type, listener] of listeners) document.addEventListener(type, listener, true)
        return () => {
            for (const [type, listener] of listeners) document.removeEventListener(type, listener, true)
        }
    }, [within])

    if (!position) return null

    return createPortal(
        <div
            ref={toolbar}
            role="toolbar"
            aria-label={ariaLabel}
            style={{ top: position.top, left: `min(${position.left}px, calc(100vw - 14rem))` }}
            className="fixed z-30 flex select-none items-center gap-1 rounded-lg border border-line-secondary bg-popover p-1 shadow-high"
        >
            {children}
        </div>,
        document.body,
    )
}
