import { useLocation } from "@tanstack/react-router"
import { PanelLeft } from "lucide-react"
import { createContext, type ReactNode, use, useCallback, useEffect, useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { cn } from "@/lib/utils"

/** Viewport rule of the app shell: docked sidebar from `lg` (1024px), left drawer below. */
const DOCKED_QUERY = "(min-width: 1024px)"

const ShellDrawerContext = createContext<{ toggle: () => void } | undefined>(undefined)

/**
 * Provides the drawer's toggle and renders `drawer` in a left sheet. The drawer closes on route change and when the
 * viewport grows to the docked width.
 */
export function ShellDrawerProvider({ drawer, children }: { drawer: ReactNode; children: ReactNode }) {
    const [open, setOpen] = useState(false)
    const toggle = useCallback(() => setOpen((o) => !o), [])
    const value = useMemo(() => ({ toggle }), [toggle])
    const href = useLocation({ select: (l) => l.href })
    // biome-ignore lint/correctness/useExhaustiveDependencies: closing is keyed on navigation only
    useEffect(() => setOpen(false), [href])
    useEffect(() => {
        const mq = window.matchMedia(DOCKED_QUERY)
        const onChange = () => mq.matches && setOpen(false)
        mq.addEventListener("change", onChange)
        return () => mq.removeEventListener("change", onChange)
    }, [])
    return (
        <ShellDrawerContext value={value}>
            {children}
            <Sheet open={open} onOpenChange={setOpen}>
                <SheetContent
                    side="left"
                    showCloseButton={false}
                    className="gap-0 bg-frame p-0 data-[side=left]:w-[260px] data-[side=left]:max-w-[85vw] lg:hidden"
                >
                    <SheetTitle className="sr-only">Navigation</SheetTitle>
                    {drawer}
                </SheetContent>
            </Sheet>
        </ShellDrawerContext>
    )
}

/** Menu button that opens the sidebar drawer; shown only below `lg` and only inside an AppFrame. */
export function SidebarToggle({ className }: { className?: string }) {
    const context = use(ShellDrawerContext)
    if (!context) throw new Error("SidebarToggle must be used within a ShellDrawerProvider")
    return (
        <Button
            variant="ghost"
            size="icon"
            aria-label="Open sidebar"
            title="Open sidebar"
            onClick={context.toggle}
            className={cn("size-control text-fg-tertiary hover:text-fg-primary lg:hidden", className)}
        >
            <PanelLeft />
        </Button>
    )
}
