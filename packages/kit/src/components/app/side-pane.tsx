import type { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { PanelLeftClose } from "lucide-react"
import {
    type KeyboardEvent,
    type PointerEvent,
    type ReactNode,
    type Ref,
    useImperativeHandle,
    useLayoutEffect,
    useRef,
    useState,
} from "react"
import { cn } from "../../lib/utils"
import { Button } from "../ui/button"
import { SheetActions, SheetHandle } from "../ui/mobile-sheet"
import { Sheet, SheetClose, SheetContent, SheetTitle } from "../ui/sheet"
import { useStoredFlag } from "./responsive"

const MIN_WIDTH_PX = 300
const MAX_WIDTH_PX = 480
const DEFAULT_WIDTH_PX = 360
const KEY_STEP_PX = 16
// The `@4xl/panel` and `@2xl/panel` breakpoints: which side the sheet opens from is not a style, so it is measured.
const BESIDE_FROM_PX = 896
const LEFT_SHEET_FROM_PX = 672

type Placement = "beside" | "left" | "bottom"

const placementAt = (width: number): Placement =>
    width >= BESIDE_FROM_PX ? "beside" : width >= LEFT_SHEET_FROM_PX ? "left" : "bottom"

const clampWidth = (width: number) => Math.min(MAX_WIDTH_PX, Math.max(MIN_WIDTH_PX, Math.round(width)))

function useStoredWidth(key: string) {
    const [width, setWidth] = useState(() => {
        try {
            return clampWidth(Number(localStorage.getItem(key)) || DEFAULT_WIDTH_PX)
        } catch {
            return DEFAULT_WIDTH_PX
        }
    })
    const resize = (next: number) => {
        const clamped = clampWidth(next)
        setWidth(clamped)
        try {
            localStorage.setItem(key, String(clamped))
        } catch {
            // storage unavailable (private mode): the width lasts for this view only
        }
    }
    return [width, resize] as const
}

type ResizeHandleProps = { label: string; width: number; onResize: (width: number) => void }

function ResizeHandle({ label, width, onResize }: ResizeHandleProps) {
    const drag = useRef<{ x: number; width: number }>(undefined)

    const handle = {
        pointerDown(event: PointerEvent<HTMLDivElement>) {
            event.currentTarget.setPointerCapture(event.pointerId)
            drag.current = { x: event.clientX, width }
        },
        pointerMove(event: PointerEvent<HTMLDivElement>) {
            if (drag.current) onResize(drag.current.width + event.clientX - drag.current.x)
        },
        end() {
            drag.current = undefined
        },
        keyDown(event: KeyboardEvent<HTMLDivElement>) {
            const step = event.key === "ArrowRight" ? KEY_STEP_PX : event.key === "ArrowLeft" ? -KEY_STEP_PX : 0
            if (!step) return
            event.preventDefault()
            onResize(width + step)
        },
    }

    return (
        // biome-ignore lint/a11y/useSemanticElements: an <hr> takes neither focus nor keys
        <div
            role="separator"
            aria-orientation="vertical"
            aria-label={label}
            aria-valuemin={MIN_WIDTH_PX}
            aria-valuemax={MAX_WIDTH_PX}
            aria-valuenow={width}
            tabIndex={0}
            onPointerDown={handle.pointerDown}
            onPointerMove={handle.pointerMove}
            onPointerUp={handle.end}
            onPointerCancel={handle.end}
            onKeyDown={handle.keyDown}
            className="absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize touch-none outline-none transition-colors duration-150 hover:bg-brand/20 focus-visible:bg-brand/40"
        />
    )
}

export type SidePaneHandle = { toggle(): void; open(): void }

export type SidePaneProps = {
    label: string
    icon: ReactNode
    storageKey: string
    pane: ReactNode
    children: ReactNode
    /** In a narrow panel the pane is a sheet over the main content. */
    isSheetOpen: boolean
    onSheetOpenChange: (isOpen: boolean) => void
    /** Without its heading and rail. The caller shows a button for `toggle`. */
    isBare?: boolean
    ref?: Ref<SidePaneHandle>
}

/**
 * A resizable pane left of the main content. It collapses to a rail. In a narrow panel it is a sheet, from the left or,
 * at phone width, from the bottom; a button shown below `@4xl/panel` opens it with `toggle`.
 */
export function SidePane({
    label,
    icon,
    storageKey,
    pane,
    children,
    isSheetOpen,
    onSheetOpenChange,
    isBare,
    ref,
}: SidePaneProps) {
    const [placement, setPlacement] = useState<Placement>()
    const [isCollapsed, toggleCollapsed] = useStoredFlag(`${storageKey}.collapsed`, false)
    const [width, resize] = useStoredWidth(`${storageKey}.width`)
    const root = useRef<HTMLDivElement>(null)
    const sheetActionsRef = useRef<DialogPrimitive.Root.Actions>(null)
    const isBeside = placement === "beside"

    useLayoutEffect(() => {
        const element = root.current
        if (!element) return
        const measure = () => {
            const next = placementAt(element.clientWidth)
            setPlacement(next)
            if (next === "beside") onSheetOpenChange(false)
        }
        measure()
        const observer = new ResizeObserver(measure)
        observer.observe(element)
        return () => observer.disconnect()
    }, [onSheetOpenChange])

    useImperativeHandle(ref, () => ({
        toggle: () => (isBeside ? toggleCollapsed() : onSheetOpenChange(!isSheetOpen)),
        open: () => {
            if (!isBeside) onSheetOpenChange(true)
            else if (isCollapsed) toggleCollapsed()
        },
    }))

    return (
        <div ref={root} className="flex min-h-0 min-w-0 flex-1">
            {isBeside && isCollapsed && !isBare && (
                <div className="flex w-10 shrink-0 flex-col items-center border-line-secondary border-r pt-2">
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Show ${label}`}
                        title={`Show ${label}`}
                        onClick={toggleCollapsed}
                        className="text-fg-tertiary hover:text-fg-primary"
                    >
                        {icon}
                    </Button>
                </div>
            )}
            {isBeside && (
                <section
                    aria-label={label}
                    style={{ width }}
                    className={cn("relative flex shrink-0 border-line-secondary border-r", isCollapsed && "hidden")}
                >
                    <div className="@container/panel flex min-w-0 flex-1 flex-col">
                        {!isBare && (
                            <div className="flex h-band shrink-0 items-center justify-between pr-2 pl-4">
                                <span className="font-medium text-fg-secondary text-ui">{label}</span>
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label={`Hide ${label}`}
                                    title={`Hide ${label}`}
                                    onClick={toggleCollapsed}
                                    className="text-fg-tertiary hover:text-fg-primary"
                                >
                                    <PanelLeftClose />
                                </Button>
                            </div>
                        )}
                        {pane}
                    </div>
                    <ResizeHandle label={`Resize ${label}`} width={width} onResize={resize} />
                </section>
            )}
            <div className="@container/main flex min-w-0 flex-1 flex-col overflow-auto">{children}</div>
            {placement && !isBeside && (
                <SheetActions value={isSheetOpen ? sheetActionsRef : null}>
                    <Sheet actionsRef={sheetActionsRef} open={isSheetOpen} onOpenChange={onSheetOpenChange}>
                        <SheetContent
                            side={placement}
                            keepMounted
                            showCloseButton={placement === "left"}
                            className={cn(
                                "gap-0",
                                placement === "bottom"
                                    ? "phone-sheet rounded-t-xl data-[side=bottom]:h-[80svh]"
                                    : "data-[side=left]:w-[min(25rem,90vw)] data-[side=left]:sm:max-w-none",
                            )}
                        >
                            {placement === "bottom" && (
                                <div className="flex shrink-0 pt-2">
                                    <SheetHandle />
                                    <SheetClose className="sr-only">Close</SheetClose>
                                </div>
                            )}
                            <SheetTitle className="flex h-header shrink-0 items-center px-4 text-ui max-md:h-9 max-md:font-semibold max-md:text-heading">
                                {label}
                            </SheetTitle>
                            <div className="@container/panel flex min-h-0 flex-1 flex-col">{pane}</div>
                        </SheetContent>
                    </Sheet>
                </SheetActions>
            )}
        </div>
    )
}
