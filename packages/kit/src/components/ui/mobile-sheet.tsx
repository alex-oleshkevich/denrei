import {
    type ComponentType,
    type CSSProperties,
    createContext,
    type ReactElement,
    type ReactNode,
    type RefObject,
    useCallback,
    useContext,
    useRef,
} from "react"
import { MOBILE_QUERY } from "../../hooks/use-is-mobile"
import { useKeyboardInset } from "../../hooks/use-keyboard-inset"

const DRAG_SLOP_PX = 8
const CLOSE_AT_SHEET_FRACTION = 1 / 3
const FLICK_PX_PER_MS = 0.5
const FLICK_MAX_PAUSE_MS = 100
const NO_DRAG_SELECTOR = "input, textarea, [contenteditable]:not([contenteditable='false']), [role='slider']"

// Base UI places anchored popups with inline styles, so on phones the bottom-sheet placement overrides them with !important.
export const mobileSheetPositioner =
    "max-md:fixed! max-md:top-auto! max-md:right-0! max-md:bottom-[var(--keyboard-inset,0px)]! max-md:left-0! max-md:transform-none!"

export const mobileSheetPopup =
    "phone-sheet max-md:pt-0 max-md:w-full max-md:overflow-y-auto max-md:overscroll-contain max-md:max-w-none max-md:min-w-0 max-md:max-h-(--available-height) max-md:origin-bottom max-md:rounded-t-xl max-md:rounded-b-none max-md:pb-safe-keyboard max-md:[--available-height:min(85dvh,calc(100dvh_-_var(--keyboard-inset,0px)_-_2rem))]"

// Title, field text and rows start 16 px from the sheet's edge; --sheet-title-inset is what the popup's padding leaves.
export const mobileSheetMenu = "max-md:px-2 max-md:[--sheet-title-inset:--spacing(2)]"

export const mobileSheetBackdrop = "phone-backdrop max-md:bg-black/40 dark:max-md:bg-black/60"

export type SheetActionsRef = RefObject<{ close: () => void } | null>

/** How a swipe closes the sheet around it: the Base UI root's `actionsRef`. */
export const SheetActions = createContext<SheetActionsRef | null>(null)

/** The caller's `actionsRef`, or one of our own, for a Base UI root that opens as a sheet. */
export function useSheetActions<T extends { close: () => void }>(actionsRef: RefObject<T | null> | undefined) {
    const ownRef = useRef<T>(null)
    return actionsRef ?? ownRef
}

function isScrolled(target: Element, sheet: Element) {
    for (let element: Element | null = target; element; element = element.parentElement) {
        if (element.scrollTop > 0) return true
        if (element === sheet) break
    }
    return false
}

function listenForSwipe(sheet: HTMLElement, close: () => void) {
    let touched: { x: number; y: number; lastY: number; lastTime: number; speed: number; isDragging: boolean } | null = null

    const start = (event: TouchEvent) => {
        const touch = event.touches[0]
        const target = event.target as Element
        const canDrag =
            touch &&
            event.touches.length === 1 &&
            window.matchMedia(MOBILE_QUERY).matches &&
            !target.closest(NO_DRAG_SELECTOR) &&
            !isScrolled(target, sheet)
        touched = canDrag
            ? { x: touch.clientX, y: touch.clientY, lastY: touch.clientY, lastTime: event.timeStamp, speed: 0, isDragging: false }
            : null
    }

    const move = (event: TouchEvent) => {
        const touch = event.touches[0]
        if (!touched || !touch) return
        const distance = touch.clientY - touched.y
        const sideways = Math.abs(touch.clientX - touched.x)
        if (!touched.isDragging) {
            if (distance === 0 && sideways === 0) return
            if (!event.cancelable || distance <= 0 || sideways > distance) {
                touched = null
                return
            }
        }
        // Before the slop too: once the browser starts to scroll, the gesture cannot be taken back.
        event.preventDefault()
        touched.speed = (touch.clientY - touched.lastY) / Math.max(1, event.timeStamp - touched.lastTime)
        touched.lastY = touch.clientY
        touched.lastTime = event.timeStamp
        if (!touched.isDragging && distance < DRAG_SLOP_PX) return
        touched.isDragging = true
        sheet.dataset.dragging = ""
        sheet.style.setProperty("--sheet-drag", `${Math.max(0, distance)}px`)
    }

    const settle = () => {
        sheet.style.removeProperty("--sheet-drag")
    }

    const end = (event: TouchEvent) => {
        const drag = touched
        touched = null
        if (!drag?.isDragging) return
        // A short drag is still a tap to the browser, which would pick the row under the finger.
        event.preventDefault()
        delete sheet.dataset.dragging
        const isFlick = drag.speed > FLICK_PX_PER_MS && event.timeStamp - drag.lastTime < FLICK_MAX_PAUSE_MS
        const isFar = drag.lastY - drag.y > sheet.offsetHeight * CLOSE_AT_SHEET_FRACTION
        if (event.type === "touchcancel" || !(isFlick || isFar)) return settle()
        // The closing style outranks the dragged position, which is cleared once the sheet is out of view.
        sheet.addEventListener("transitionend", settle, { once: true })
        close()
    }

    sheet.addEventListener("touchstart", start, { passive: true })
    sheet.addEventListener("touchmove", move, { passive: false })
    sheet.addEventListener("touchend", end)
    sheet.addEventListener("touchcancel", end)
    return () => {
        sheet.removeEventListener("touchstart", start)
        sheet.removeEventListener("touchmove", move)
        sheet.removeEventListener("touchend", end)
        sheet.removeEventListener("touchcancel", end)
    }
}

/** The grab handle. On phones it lets a finger drag the sheet around it down to close it. */
export function SheetHandle() {
    const actionsRef = useContext(SheetActions)
    const listen = useCallback(
        (handle: HTMLSpanElement | null) => {
            const sheet = handle?.closest<HTMLElement>(".phone-sheet")
            if (sheet && actionsRef) return listenForSwipe(sheet, () => actionsRef.current?.close())
        },
        [actionsRef],
    )
    return <span ref={listen} aria-hidden className="mx-auto h-1 w-9 rounded-full bg-fg-quaternary" />
}

export type MobileSheetHeaderProps = { title?: string }

/** The grab handle and an optional one-line title, shown on phones only. */
export function MobileSheetHeader({ title }: MobileSheetHeaderProps) {
    return (
        <div className="sticky top-0 z-10 -mb-1 flex shrink-0 flex-col gap-1.5 bg-popover pt-2 pb-1 md:hidden">
            <SheetHandle />
            {title && <p className="truncate px-(--sheet-title-inset,--spacing(4)) pt-1 font-medium text-fg-primary text-ui">{title}</p>}
        </div>
    )
}

export type KeyboardInsetProps = { children: ReactNode }

/** Sets --keyboard-inset for its subtree; inside a portal it listens only while the popup is open. */
export function KeyboardInset({ children }: KeyboardInsetProps) {
    const inset = useKeyboardInset()
    return (
        <div className="contents" style={{ "--keyboard-inset": `${inset}px` } as CSSProperties}>
            {children}
        </div>
    )
}

const InsideMobileSheet = createContext(false)

export type MobileSheetPortalProps = {
    portal: ComponentType<{ children?: ReactNode; render?: ReactElement }>
    backdrop: ComponentType<{ className?: string }>
    landmarkLabel?: string
    children: ReactNode
}

/** Portals an anchored popup that opens as a bottom sheet on phones. A nested popup, such as a submenu, reuses its parent's backdrop. */
export function MobileSheetPortal({ portal: Portal, backdrop: Backdrop, landmarkLabel, children }: MobileSheetPortalProps) {
    const nested = useContext(InsideMobileSheet)
    const landmark = landmarkLabel ? <section aria-label={landmarkLabel} /> : undefined
    return (
        <Portal render={landmark}>
            <InsideMobileSheet value={true}>
                {!nested && <Backdrop className={`fixed inset-0 z-50 touch-none md:hidden ${mobileSheetBackdrop}`} />}
                <KeyboardInset>{children}</KeyboardInset>
            </InsideMobileSheet>
        </Portal>
    )
}
