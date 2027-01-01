import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { type ReactNode, useRef } from "react"
import { Dialog, DialogOverlay, DialogPortal } from "../ui/dialog"
import { mobileSheetBackdrop, SheetActions, SheetHandle } from "../ui/mobile-sheet"

export type BottomSheetProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    /** Called when the open or close animation has ended. */
    onOpenChangeComplete?: (open: boolean) => void
    title: string
    children: ReactNode
}

/** A controlled bottom sheet for phones: grab handle, one-line title, dimmed page; a tap on the backdrop closes it. */
export function BottomSheet({ open, onOpenChange, onOpenChangeComplete, title, children }: BottomSheetProps) {
    const actionsRef = useRef<DialogPrimitive.Root.Actions>(null)
    return (
        <SheetActions value={actionsRef}>
            <Dialog
                actionsRef={actionsRef}
                open={open}
                onOpenChange={onOpenChange}
                onOpenChangeComplete={onOpenChangeComplete}
            >
                <DialogPortal>
                    <DialogOverlay className={mobileSheetBackdrop} />
                    <DialogPrimitive.Popup
                        data-slot="bottom-sheet"
                        className="phone-sheet fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col rounded-t-xl bg-popover text-popover-foreground text-ui shadow-high outline-none ring-1 ring-foreground/10 duration-100 data-open:animate-in data-open:slide-in-from-bottom data-closed:animate-out data-closed:slide-out-to-bottom"
                    >
                        <div className="flex shrink-0 flex-col gap-1.5 px-4 pt-2 pb-2">
                            <SheetHandle />
                            <DialogPrimitive.Title className="truncate pt-1 font-medium text-fg-primary text-ui max-md:font-semibold max-md:text-heading">
                                {title}
                            </DialogPrimitive.Title>
                        </div>
                        <div className="@container/panel min-h-0 flex-1 overflow-y-auto px-2 pb-safe-keyboard">
                            {children}
                        </div>
                        <DialogPrimitive.Close className="sr-only">Close</DialogPrimitive.Close>
                    </DialogPrimitive.Popup>
                </DialogPortal>
            </Dialog>
        </SheetActions>
    )
}
