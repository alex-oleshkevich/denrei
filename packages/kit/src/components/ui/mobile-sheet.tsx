import {
    type ComponentType,
    type CSSProperties,
    createContext,
    type ReactElement,
    type ReactNode,
    type RefObject,
    useCallback,
    useContext,
    useLayoutEffect,
    useRef,
    useState,
} from "react"
import { MOBILE_QUERY } from "../../hooks/use-is-mobile"
import { useKeyboardInset } from "../../hooks/use-keyboard-inset"

const DRAG_SLOP_PX = 8
const CLOSE_AT_SHEET_FRACTION = 1 / 3
const FLICK_PX_PER_MS = 0.5
const FLICK_WINDOW_MS = 100
const FLICK_MAX_PAUSE_MS = 100
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)"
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

/** Keeps a menu that is built only while open: on phones until its sheet has slid away, elsewhere not at all. */
export function useSheetMenu() {
    const [phase, setPhase] = useState<"closed" | "open" | "closing">("closed")
    return {
        isOpen: phase === "open",
        isRendered: phase !== "closed",
        setOpen(next: boolean) {
            // Read once per close: a subscription here would cost every row of a list.
            const slides = !next && window.matchMedia(MOBILE_QUERY).matches
            setPhase((current) => (next ? "open" : slides && current !== "closed" ? "closing" : "closed"))
        },
        onOpenChangeComplete(next: boolean) {
            if (!next) setPhase("closed")
        },
    }
}

/** For `finalFocus`: a sliding menu unmounts late, when what its action opened may already hold the focus. */
export function isFocusInMenu() {
    const focused = document.activeElement
    return focused === document.body || Boolean(focused?.closest('[role="menu"]'))
}

// A copy stands in for the removed popup: inert, without ids or roles, and gone after the exit.
function slideAway(portal: HTMLElement) {
    const sheet = portal.querySelector(".phone-sheet[data-open]")
    if (!portal.isConnected || !sheet || !window.matchMedia(MOBILE_QUERY).matches) return

    const copy = portal.cloneNode(true) as HTMLElement
    const originals = portal.querySelectorAll("*")
    const moving: HTMLElement[] = []
    const scrolled: { element: HTMLElement; top: number; left: number }[] = []
    copy.querySelectorAll<HTMLElement>("*").forEach((element, index) => {
        const original = originals[index] as Element
        if (original.scrollTop || original.scrollLeft)
            scrolled.push({ element, top: original.scrollTop, left: original.scrollLeft })
        if (element.matches(".phone-sheet, .phone-backdrop")) {
            const { transform, opacity } = getComputedStyle(original)
            Object.assign(element.style, { transition: "none", transform, opacity })
            moving.push(element)
        }
        for (const name of ["id", "name", "role", "data-starting-style", "data-dragging"]) element.removeAttribute(name)
        if (element.hasAttribute("data-open")) {
            element.removeAttribute("data-open")
            element.style.animationFillMode = "forwards"
            element.setAttribute("data-closed", "")
        }
    })
    copy.removeAttribute("id")
    copy.inert = true
    copy.setAttribute("aria-hidden", "true")
    portal.after(copy)
    for (const { element, top, left } of scrolled) element.scrollTo({ top, left, behavior: "instant" })

    queueMicrotask(() => {
        // StrictMode and Suspense run the cleanup while the popup stays.
        if (sheet.isConnected) return copy.remove()
        // The exit starts from the styles flushed here.
        copy.getBoundingClientRect()
        for (const element of moving) {
            for (const property of ["transition", "transform", "opacity"]) element.style.removeProperty(property)
            element.setAttribute("data-ending-style", "")
        }
        const exits = moving.flatMap((element) => element.getAnimations())
        Promise.allSettled(exits.map((exit) => exit.finished)).then(() => copy.remove())
    })
}

/** For a popup portal's `ref`: a sheet that its owner unmounts while it is open still slides away. */
export function useSlideAway() {
    const portal = useRef<HTMLDivElement>(null)
    // A layout cleanup of the portal's parent runs before React takes any of the popup out of the document.
    useLayoutEffect(
        () => () => {
            if (portal.current) slideAway(portal.current)
        },
        [],
    )
    return portal
}

function isScrolled(target: Element, sheet: Element) {
    for (let element: Element | null = target; element; element = element.parentElement) {
        if (element.scrollTop > 0) return true
        if (element === sheet) break
    }
    return false
}

function listenForSwipe(sheet: HTMLElement, close: () => void) {
    let touched: {
        x: number
        y: number
        trail: { y: number; time: number }[]
        isDragging: boolean
        isStill: boolean
    } | null = null

    const release = () => {
        delete sheet.dataset.dragging
        sheet.style.removeProperty("--sheet-drag")
    }

    const start = (event: TouchEvent) => {
        // A second finger ends the drag of the first.
        if (touched?.isDragging) release()
        const touch = event.touches[0]
        const target = event.target as Element
        const canDrag =
            touch &&
            event.touches.length === 1 &&
            window.matchMedia(MOBILE_QUERY).matches &&
            !target.closest(NO_DRAG_SELECTOR) &&
            !isScrolled(target, sheet)
        touched = canDrag
            ? {
                  x: touch.clientX,
                  y: touch.clientY,
                  trail: [{ y: touch.clientY, time: event.timeStamp }],
                  isDragging: false,
                  isStill: window.matchMedia(REDUCED_MOTION_QUERY).matches,
              }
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
        const { trail } = touched
        trail.push({ y: touch.clientY, time: event.timeStamp })
        while (trail.length > 2 && event.timeStamp - (trail[0]?.time ?? 0) > FLICK_WINDOW_MS) trail.shift()
        if (!touched.isDragging && distance < DRAG_SLOP_PX) return
        touched.isDragging = true
        sheet.dataset.dragging = ""
        if (!touched.isStill) sheet.style.setProperty("--sheet-drag", `${Math.max(0, distance)}px`)
    }

    const end = (event: TouchEvent) => {
        const drag = touched
        touched = null
        if (!drag?.isDragging) return
        // A short drag is still a tap to the browser, which would pick the row under the finger.
        event.preventDefault()
        const [first] = drag.trail
        const last = drag.trail.at(-1)
        if (event.type === "touchcancel" || !first || !last) return release()
        const speed = (last.y - first.y) / Math.max(1, last.time - first.time)
        const isFlick = speed > FLICK_PX_PER_MS && event.timeStamp - last.time < FLICK_MAX_PAUSE_MS
        const isFar = last.y - drag.y > sheet.offsetHeight * CLOSE_AT_SHEET_FRACTION
        if (!(isFlick || isFar)) return release()
        // The dragged position stays, so the sheet closes from there; the closing style outranks it.
        delete sheet.dataset.dragging
        close()
    }

    // A sheet reopened while it closes is the same element, still at the dragged position.
    const reopening = new MutationObserver(() => sheet.hasAttribute("data-open") && release())
    reopening.observe(sheet, { attributeFilter: ["data-open"] })
    sheet.addEventListener("touchstart", start, { passive: true })
    sheet.addEventListener("touchmove", move, { passive: false })
    sheet.addEventListener("touchend", end)
    sheet.addEventListener("touchcancel", end)
    return () => {
        reopening.disconnect()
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
            {title && <p className="truncate px-(--sheet-title-inset,--spacing(4)) pt-1 font-semibold text-fg-primary text-heading">{title}</p>}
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
    portal: ComponentType<{ children?: ReactNode; render?: ReactElement; ref?: RefObject<HTMLDivElement | null> }>
    backdrop: ComponentType<{ className?: string }>
    landmarkLabel?: string
    children: ReactNode
}

/** Portals an anchored popup that opens as a bottom sheet on phones. A nested popup, such as a submenu, reuses its parent's backdrop. */
export function MobileSheetPortal({ portal: Portal, backdrop: Backdrop, landmarkLabel, children }: MobileSheetPortalProps) {
    const nested = useContext(InsideMobileSheet)
    const landmark = landmarkLabel ? <section aria-label={landmarkLabel} /> : undefined
    const portal = useSlideAway()
    return (
        <Portal ref={portal} render={landmark}>
            <InsideMobileSheet value={true}>
                {!nested && <Backdrop className={`fixed inset-0 z-50 touch-none md:hidden ${mobileSheetBackdrop}`} />}
                <KeyboardInset>{children}</KeyboardInset>
            </InsideMobileSheet>
        </Portal>
    )
}
