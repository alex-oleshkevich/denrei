import { ResponsiveTabs } from "@denrei/kit/components/app/responsive"
import { Button } from "@denrei/kit/components/ui/button"
import { Maximize2, MessageSquare, Minimize2 } from "lucide-react"
import type { ReactNode } from "react"
import type { PlanTab } from "@/commands"
import { PLAN_TABS } from "./plan-tabs"

export type PlanToolbarProps = {
    tab: PlanTab
    onTabChange: (tab: PlanTab) => void
    /** The open pane portals its own controls in here. */
    controlsRef: (element: HTMLElement | null) => void
    references: ReactNode
    isZen: boolean
    onZenChange: (isZen: boolean) => void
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
    const zenLabel = isZen ? "Leave zen mode" : "Zen mode"

    return (
        <div className="flex h-toolbar shrink-0 items-center gap-2 border-line-secondary border-b px-3">
            {isZen && (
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
            <ResponsiveTabs items={PLAN_TABS} value={tab} onChange={onTabChange} aria-label="Plan view" />
            <div ref={controlsRef} className="ml-auto flex items-center gap-1" />
            {references}
            <Button
                variant="ghost"
                size="icon-sm"
                aria-label={zenLabel}
                title={zenLabel}
                onClick={() => onZenChange(!isZen)}
            >
                {isZen ? <Minimize2 /> : <Maximize2 />}
            </Button>
        </div>
    )
}
