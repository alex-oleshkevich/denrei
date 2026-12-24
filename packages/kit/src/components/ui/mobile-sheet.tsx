import { type ComponentType, type CSSProperties, createContext, type ReactElement, type ReactNode, useContext } from "react"
import { useKeyboardInset } from "../../hooks/use-keyboard-inset"

// Base UI places anchored popups with inline styles, so on phones the bottom-sheet placement overrides them with !important.
export const mobileSheetPositioner =
    "max-md:fixed! max-md:top-auto! max-md:right-0! max-md:bottom-[var(--keyboard-inset,0px)]! max-md:left-0! max-md:transform-none!"

export const mobileSheetPopup =
    "max-md:w-full max-md:overflow-y-auto max-md:overscroll-contain max-md:max-w-none max-md:min-w-0 max-md:max-h-(--available-height) max-md:origin-bottom max-md:rounded-t-xl max-md:rounded-b-none max-md:pb-safe-keyboard max-md:[--available-height:min(85dvh,calc(100dvh_-_var(--keyboard-inset,0px)_-_2rem))]"

// Title, field text and rows start 16 px from the sheet's edge; --sheet-title-inset is what the popup's padding leaves.
export const mobileSheetMenu = "max-md:px-2 max-md:[--sheet-title-inset:--spacing(2)]"

/** The grab handle: a visual cue; the backdrop closes the sheet. */
export function SheetHandle() {
    return <span aria-hidden className="mx-auto h-1 w-9 rounded-full bg-fg-quaternary" />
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
                {!nested && <Backdrop className="fixed inset-0 z-50 touch-none bg-black/40 md:hidden dark:bg-black/60" />}
                <KeyboardInset>{children}</KeyboardInset>
            </InsideMobileSheet>
        </Portal>
    )
}
