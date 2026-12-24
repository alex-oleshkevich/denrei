import { Button } from "@denrei/kit/components/ui/button"
import { Sheet, SheetContent, SheetTitle } from "@denrei/kit/components/ui/sheet"
import { useMediaQuery } from "@denrei/kit/hooks/use-is-mobile"
import { cn } from "@denrei/kit/lib/utils"
import { useLocation } from "@tanstack/react-router"
import { PanelLeft } from "lucide-react"
import { createContext, type ReactNode, use, useCallback, useEffect, useMemo, useState } from "react"
import { isOverlayActive, useActiveOverlay } from "@/commands"

const DOCKED_QUERY = "(min-width: 1024px)"

const ShellDrawerContext = createContext<{ toggle: () => void; isDocked: boolean } | undefined>(undefined)

export function ShellDrawerProvider({ drawer, children }: { drawer: ReactNode; children: ReactNode }) {
    const [open, setOpen] = useState(false)
    const toggle = useCallback(() => setOpen((o) => !o), [])
    const isDocked = useMediaQuery(DOCKED_QUERY)
    const value = useMemo(() => ({ toggle, isDocked }), [toggle, isDocked])
    const href = useLocation({ select: (l) => l.href })
    const isPaletteOpen = useActiveOverlay() === "command"
    // biome-ignore lint/correctness/useExhaustiveDependencies: closing is keyed on navigation only
    useEffect(() => setOpen(false), [href])
    useEffect(() => {
        if (isPaletteOpen) setOpen(false)
    }, [isPaletteOpen])
    useEffect(() => {
        if (isDocked) setOpen(false)
    }, [isDocked])
    return (
        <ShellDrawerContext value={value}>
            {children}
            <Sheet open={open} onOpenChange={setOpen}>
                <SheetContent
                    side="left"
                    data-shell-drawer
                    finalFocus={() => !isOverlayActive("command")}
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

export function useShellDrawer() {
    const context = use(ShellDrawerContext)
    if (!context) throw new Error("useShellDrawer must be used within a ShellDrawerProvider")
    return context
}

export function SidebarToggle({ className }: { className?: string }) {
    const { toggle } = useShellDrawer()
    return (
        <Button
            variant="ghost"
            size="icon"
            aria-label="Open sidebar"
            title="Open sidebar"
            onClick={toggle}
            className={cn("size-control text-fg-tertiary hover:text-fg-primary max-md:hidden lg:hidden", className)}
        >
            <PanelLeft />
        </Button>
    )
}
