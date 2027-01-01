import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ErrorState } from "@denrei/kit/components/app/route-states"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Link } from "@tanstack/react-router"
import { ListFilter, Plus, Workflow } from "lucide-react"
import { type SyntheticEvent, useCallback, useDeferredValue, useMemo, useState } from "react"
import { usePageCommandContext } from "@/commands"
import { type ProjectData, ProjectPicker } from "@/features/projects"
import { GroupedRows } from "@/features/releases"
import { PlanColumnsHeader, PlanRow } from "./PlanRow"
import type { PlanSummary } from "./plans-data"
import type { PlanCommands } from "./use-plan-commands"

const SKELETON_ROWS = 6
const LOADING_ROW_KEYS = Array.from({ length: SKELETON_ROWS }, (_, row) => `loading-${row}`)

export type PlanListProps = {
    workspace: string
    plans: readonly PlanSummary[]
    projects: readonly ProjectData[]
    isLoading: boolean
    error?: string
    onRetry: () => void
    query: string
    onClearSearch: () => void
    onRename: (plan_id: string, title: string) => void
    onRemove: (plan: PlanSummary) => void
    onSetProject: (plan_id: string, project: ProjectData) => void
    onOpenPlan: (plan_id: string) => void
}

export function PlanList({
    workspace,
    plans,
    projects,
    isLoading,
    error,
    onRetry,
    query,
    onClearSearch,
    onRename,
    onRemove,
    onSetProject,
    onOpenPlan,
}: PlanListProps) {
    const [cursor, setCursor] = useState<{ plan_id: string; isByKeyboard: boolean }>()
    const [renamingId, setRenamingId] = useState<string>()
    const [pickingId, setPickingId] = useState<string>()
    const picking = plans.find(({ plan_id }) => plan_id === pickingId)
    const stopRenaming = useCallback(() => setRenamingId(undefined), [])
    const deferredQuery = useDeferredValue(query.trim().toLowerCase())
    const items = useMemo(
        () =>
            plans
                .filter((plan) => plan.title.toLowerCase().includes(deferredQuery))
                .map((plan) => ({ type: "row" as const, key: plan.plan_id, row: plan })),
        [plans, deferredQuery],
    )

    const getCommands = useCallback(
        (plan: PlanSummary): PlanCommands => ({
            plan_id: plan.plan_id,
            title: plan.title,
            rename: () => setRenamingId(plan.plan_id),
            pickProject: () => setPickingId(plan.plan_id),
            remove: () => onRemove(plan),
        }),
        [onRemove],
    )

    const focused = items.find(({ key }) => key === cursor?.plan_id)?.row
    const moveCursor = (step: 1 | -1) => {
        const index = items.findIndex(({ key }) => key === cursor?.plan_id)
        const next = items[index < 0 && step < 0 ? items.length - 1 : Math.max(0, index + step)]
        if (!next) return
        setCursor({ plan_id: next.key, isByKeyboard: true })
        // Focus moves with the cursor, so Enter acts on the row the cursor is on.
        if (document.activeElement?.closest("[data-plan-id]"))
            document.querySelector<HTMLElement>(`[data-plan-id="${next.key}"] a`)?.focus()
    }
    usePageCommandContext({
        planList: items.length > 0 ? { moveCursor, open: () => focused && onOpenPlan(focused.plan_id) } : undefined,
        plan: focused && getCommands(focused),
    })

    const trackCursor = useCallback((event: SyntheticEvent<HTMLDivElement>) => {
        const { planId } = event.currentTarget.dataset
        // Focus follows a keyboard move, so the same row keeps how it was reached.
        setCursor((current) =>
            planId && current?.plan_id !== planId ? { plan_id: planId, isByKeyboard: false } : current,
        )
    }, [])

    if (error)
        return (
            <ErrorState line={error} onReload={onRetry} home={<Link to="/$workspace/inbox" params={{ workspace }} />} />
        )

    if (isLoading)
        return (
            <div className="flex flex-col" role="status" aria-label="Loading plans">
                {LOADING_ROW_KEYS.map((rowKey) => (
                    <div key={rowKey} className="flex h-row items-center gap-3 px-4 max-md:h-14">
                        <Skeleton className="h-3 flex-1" />
                        <Skeleton className="h-3 w-20" />
                        <Skeleton className="h-3 w-10" />
                    </div>
                ))}
            </div>
        )

    if (plans.length === 0)
        return (
            <EmptyState
                icon={<Workflow />}
                title="No plans yet"
                description="Plan a feature with an agent, then create its epics and issues."
                action={
                    <Button nativeButton={false} render={<Link to="/$workspace/plans/new" params={{ workspace }} />}>
                        <Plus /> New plan
                    </Button>
                }
            />
        )

    if (items.length === 0)
        return (
            <EmptyState
                icon={<ListFilter />}
                title="No plans match"
                description="Try another word or clear the search."
                action={
                    <Button variant="outline" onClick={onClearSearch}>
                        Clear search
                    </Button>
                }
            />
        )

    return (
        <>
            <PlanColumnsHeader />
            <GroupedRows
                label="Plans"
                items={items}
                activeKey={cursor?.isByKeyboard ? cursor.plan_id : undefined}
                renderRow={(plan, props) => (
                    <PlanRow
                        {...props}
                        data-plan-id={plan.plan_id}
                        onMouseEnter={trackCursor}
                        onFocus={trackCursor}
                        plan={plan}
                        workspace={workspace}
                        focused={plan.plan_id === cursor?.plan_id}
                        isRenaming={plan.plan_id === renamingId}
                        onRename={onRename}
                        onRenameEnd={stopRenaming}
                        getCommands={getCommands}
                    />
                )}
            />
            <ProjectPicker
                projects={projects}
                value={picking?.project?.project_id ?? ""}
                open={picking !== undefined}
                onOpenChange={(isOpen) => !isOpen && setPickingId(undefined)}
                onChange={(projectId) => {
                    const project = projects.find(({ project_id }) => project_id === projectId)
                    if (picking && project) onSetProject(picking.plan_id, project)
                }}
            />
        </>
    )
}
