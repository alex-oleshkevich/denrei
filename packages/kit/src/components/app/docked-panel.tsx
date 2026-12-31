import { X } from "lucide-react"
import type { ReactNode } from "react"
import { useIsMobile } from "../../hooks/use-is-mobile"
import { Button } from "../ui/button"
import { SheetHandle } from "../ui/mobile-sheet"
import { Sheet, SheetContent, SheetTitle } from "../ui/sheet"

export type DockedPanelProps = {
    title: string
    icon: ReactNode
    /** Buttons before Close. */
    actions?: ReactNode
    onClose: () => void
    children: ReactNode
}

/**
 * A panel at the right of the content, over it when the `@container/panel` around them is narrow, and a bottom sheet on
 * a phone. Hotkeys keep working inside it.
 */
export function DockedPanel({ title, icon, actions, onClose, children }: DockedPanelProps) {
    const isMobile = useIsMobile()
    const Title = isMobile ? SheetTitle : "h2"

    const content = (
        <>
            <div className="flex h-band shrink-0 items-center gap-1 pr-2 pl-4">
                <span aria-hidden className="grid shrink-0 place-items-center pr-1 text-fg-tertiary [&_svg]:size-4">
                    {icon}
                </span>
                <Title className="min-w-0 flex-1 truncate font-medium text-fg-primary text-ui">{title}</Title>
                {actions}
                <Button variant="ghost" size="icon-sm" aria-label="Close" title="Close" onClick={onClose}>
                    <X />
                </Button>
            </div>
            <div className="@container/panel flex min-h-0 flex-1 flex-col">{children}</div>
        </>
    )

    if (isMobile)
        return (
            <Sheet open onOpenChange={(open) => !open && onClose()}>
                <SheetContent
                    side="bottom"
                    showCloseButton={false}
                    className="gap-0 rounded-t-xl data-[side=bottom]:h-[85svh]"
                >
                    <div data-keys-pass className="flex min-h-0 flex-1 flex-col">
                        <div className="flex shrink-0 pt-2">
                            <SheetHandle />
                        </div>
                        {content}
                    </div>
                </SheetContent>
            </Sheet>
        )

    return (
        <aside
            aria-label={title}
            className="flex w-[clamp(340px,27vw,400px)] shrink-0 flex-col border-line-secondary border-l bg-panel @max-3xl/panel:absolute @max-3xl/panel:inset-y-0 @max-3xl/panel:right-0 @max-3xl/panel:z-20 @max-3xl/panel:shadow-high"
        >
            {content}
        </aside>
    )
}
