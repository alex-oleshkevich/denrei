import { ResponsiveTabs } from "@denrei/kit/components/app/responsive"
import { Button } from "@denrei/kit/components/ui/button"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { cn } from "@denrei/kit/lib/utils"
import { Maximize2, MessageSquare, Minimize2 } from "lucide-react"
import { type ReactNode, useEffect, useRef } from "react"
import type { PlanTab } from "@/commands"
import { PLAN_TABS } from "./plan-tabs"

const MENU_CLOSE_MS = 250

export type PlanToolbarProps = {
    tab: PlanTab
    onTabChange: (tab: PlanTab) => void
    /** The open pane portals its own controls in here. */
    controlsRef: (element: HTMLElement | null) => void
    references: ReactNode
    isZen: boolean
    onZenChange?: (isZen: boolean) => void
    onToggleChat: () => void
}

export function PlanToolbar({
    tab,
    onTabChange,
    controlsRef,
    references,
    isZen,
    onZenChange,
    onToggleChat,
}: PlanToolbarProps) {
    const isMobile = useIsMobile()
    const isPhoneZen = isMobile && isZen
    const bar = useRef<HTMLDivElement>(null)
    const wasZen = useRef(isZen)
    const zenLabel = isZen ? "Leave zen mode" : "Zen mode"

    // On a phone the menu that switches zen mode goes away with the header, and would leave the focus nowhere.
    useEffect(() => {
        if (wasZen.current === isZen) return
        wasZen.current = isZen
        const timer = window.setTimeout(() => {
            if (document.activeElement === document.body) bar.current?.focus()
        }, MENU_CLOSE_MS)
        return () => window.clearTimeout(timer)
    }, [isZen])

    return (
        <div
            ref={bar}
            tabIndex={-1}
            className={cn(
                "@container/toolbar flex h-toolbar shrink-0 items-center gap-2 border-line-secondary border-b px-3 outline-none max-md:h-header",
                isPhoneZen && "box-content pt-[env(safe-area-inset-top)]",
            )}
        >
            {isZen && !isMobile && (
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Toggle chat"
                    title="Toggle chat"
                    onClick={onToggleChat}
                >
                    <MessageSquare />
                </Button>
            )}
            {!isPhoneZen && (
                <ResponsiveTabs items={PLAN_TABS} value={tab} onChange={onTabChange} aria-label="Plan view" />
            )}
            <div ref={controlsRef} className="ml-auto flex items-center gap-1" />
            {!isPhoneZen && references}
            {onZenChange && (isZen || !isMobile) && (
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={zenLabel}
                    title={zenLabel}
                    onClick={() => onZenChange(!isZen)}
                >
                    {isZen ? <Minimize2 /> : <Maximize2 />}
                </Button>
            )}
        </div>
    )
}
