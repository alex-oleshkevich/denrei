import * as React from "react"
import { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import { cn } from "cn"

import { useIsMobile } from "../../hooks/use-is-mobile"

import {
  MobileSheetHeader,
  MobileSheetPortal,
  mobileSheetPopup,
  mobileSheetPositioner,
  SheetActions,
  useSheetActions,
} from "./mobile-sheet"

function Popover({ modal, actionsRef, ...props }: PopoverPrimitive.Root.Props) {
  // On phones a popover is a bottom sheet, so focus must stay inside it. Locking the page scroll too would restyle the page on each open.
  const isMobile = useIsMobile()
  const sheetActionsRef = useSheetActions(actionsRef)
  return (
    <SheetActions value={sheetActionsRef}>
      <PopoverPrimitive.Root
        data-slot="popover"
        modal={modal ?? (isMobile ? "trap-focus" : false)}
        actionsRef={sheetActionsRef}
        {...props}
      />
    </SheetActions>
  )
}

function PopoverTrigger({ ...props }: PopoverPrimitive.Trigger.Props) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />
}

// Base UI traps focus in a modal popover only when it holds a Close part.
function SheetClose() {
  return useIsMobile() && <PopoverPrimitive.Close className="sr-only">Close</PopoverPrimitive.Close>
}

function PopoverContent({
  className,
  align = "center",
  alignOffset = 0,
  side = "bottom",
  sideOffset = 4,
  sheetTitle,
  children,
  ...props
}: PopoverPrimitive.Popup.Props &
  Pick<
    PopoverPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset"
  > & { sheetTitle?: string }) {
  return (
    <MobileSheetPortal portal={PopoverPrimitive.Portal} backdrop={PopoverPrimitive.Backdrop}>
      <PopoverPrimitive.Positioner
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        className={cn("isolate z-50", mobileSheetPositioner)}
      >
        <PopoverPrimitive.Popup
          data-slot="popover-content"
          className={cn(
            "z-50 flex w-72 origin-(--transform-origin) flex-col gap-2.5 rounded-lg bg-popover p-2.5 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-hidden duration-100 max-md:px-4 max-md:[--sheet-title-inset:0px] data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-left-2 data-[side=inline-start]:slide-in-from-right-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
            mobileSheetPopup,
            className
          )}
          {...props}
        >
          <MobileSheetHeader title={sheetTitle ?? props["aria-label"]} />
          {children}
          <SheetClose />
        </PopoverPrimitive.Popup>
      </PopoverPrimitive.Positioner>
    </MobileSheetPortal>
  )
}

function PopoverHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="popover-header"
      className={cn("flex flex-col gap-0.5 text-sm", className)}
      {...props}
    />
  )
}

function PopoverTitle({ className, ...props }: PopoverPrimitive.Title.Props) {
  return (
    <PopoverPrimitive.Title
      data-slot="popover-title"
      className={cn("font-medium", className)}
      {...props}
    />
  )
}

function PopoverDescription({
  className,
  ...props
}: PopoverPrimitive.Description.Props) {
  return (
    <PopoverPrimitive.Description
      data-slot="popover-description"
      className={cn("text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
}
