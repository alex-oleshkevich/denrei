import { BlockState } from "@denrei/kit/components/app/block-state"
import { useStoredFlag } from "@denrei/kit/components/app/responsive"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { useMockups } from "../design/mockups/mockup-queries"
import type { PlanPaneProps } from "../plan-pane"
import { BoardCanvas } from "./BoardCanvas"
import { useBoardItems } from "./board-data"

export default function BoardPane(props: PlanPaneProps) {
    const { workspace, plan } = props
    const board = useBoardItems(workspace, plan.plan_id)
    const screens = useMockups(workspace, { planId: plan.plan_id })
    const [hasMinimap, toggleMinimap] = useStoredFlag("plan-board-minimap", false)
    const [hasBlockers, toggleBlockers] = useStoredFlag("plan-board-blockers", true)

    const [isPanelWanted, togglePanelWanted] = useStoredFlag("plan-board-panel", true)
    const failed = [board, screens].find(({ error }) => error)

    if (!board.items || !screens.mockups)
        return (
            <BlockState
                error={failed?.error}
                errorTitle="No board"
                onRetry={failed?.retry ?? board.retry}
                loadingLabel="Loading board"
            >
                <BoardSkeleton />
            </BlockState>
        )

    return (
        <BoardCanvas
            {...props}
            key={plan.plan_id}
            mockups={screens.mockups}
            view={{ hasMinimap, toggleMinimap, hasBlockers, toggleBlockers, isPanelWanted, togglePanelWanted }}
        />
    )
}

function BoardSkeleton() {
    return (
        <div
            role="status"
            aria-label="Loading board"
            className="flex flex-1 flex-wrap items-center justify-center gap-16 p-8"
        >
            <Skeleton className="h-20 w-44 rounded-full" />
            <Skeleton className="h-20 w-44 rounded-lg" />
            <Skeleton className="size-40 rounded-md" />
        </div>
    )
}
