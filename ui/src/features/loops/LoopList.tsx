import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ErrorState } from "@denrei/kit/components/app/route-states"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Link } from "@tanstack/react-router"
import { ListFilter, Plus, Repeat2 } from "lucide-react"
import { type SyntheticEvent, useCallback, useDeferredValue, useMemo, useState } from "react"
import { usePageCommandContext } from "@/commands"
import { type GroupedItem, GroupedRows } from "@/features/releases"
import { LoopColumnsHeader, LoopRow } from "./LoopRow"
import type { LoopSummary } from "./loops-data"
import { filterLoops, groupLoops, type LoopsSearch, tabOf } from "./loops-search"
import type { LoopCommands } from "./use-loop-commands"

const SKELETON_ROWS = 6
const LOADING_ROW_KEYS = Array.from({ length: SKELETON_ROWS }, (_, row) => `loading-${row}`)

export type LoopListProps = {
    loops: readonly LoopSummary[]
    isLoading: boolean
    error?: string
    onRetry: () => void
    workspace: string
    viewerId: string
    search: LoopsSearch
    query: string
    onClearFilters: () => void
    onCreate: () => void
    onOpenLoop: (loop_id: string) => void
    getCommands: (loop: LoopSummary) => LoopCommands
}

export function LoopList({
    loops,
    isLoading,
    error,
    onRetry,
    workspace,
    viewerId,
    search,
    query,
    onClearFilters,
    onCreate,
    onOpenLoop,
    getCommands,
}: LoopListProps) {
    const deferredQuery = useDeferredValue(query.trim().toLowerCase())
    const items = useMemo(
        () =>
            groupLoops(filterLoops(loops, search, deferredQuery, viewerId)).flatMap(
                ({ group_id, project, loops: rows }): GroupedItem<LoopSummary>[] => [
                    { type: "band", key: `band:${group_id}`, label: project?.name ?? "Workspace" },
                    ...rows.map((loop) => ({ type: "row" as const, key: loop.loop_id, row: loop })),
                ],
            ),
        [loops, search, deferredQuery, viewerId],
    )

    const [cursor, setCursor] = useState<{ loop_id: string; isByKeyboard: boolean }>()
    const cursorId = cursor?.loop_id
    const rows = useMemo(() => items.flatMap((item) => (item.type === "row" ? [item.row] : [])), [items])
    const focused = rows.find((loop) => loop.loop_id === cursorId)
    const moveCursor = (step: 1 | -1) => {
        const index = rows.findIndex((loop) => loop.loop_id === cursorId)
        const next =
            rows[index < 0 ? (step > 0 ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, index + step))]
        if (!next) return
        setCursor({ loop_id: next.loop_id, isByKeyboard: true })
        // Focus moves with the cursor, so Enter and Space act on the row the cursor is on.
        if (document.activeElement?.closest("[data-loop-id]"))
            document.querySelector<HTMLElement>(`[data-loop-id="${next.loop_id}"] a`)?.focus()
    }
    usePageCommandContext({
        loopList: rows.length > 0 ? { moveCursor, open: () => focused && onOpenLoop(focused.loop_id) } : undefined,
        loop: focused && getCommands(focused),
    })

    const trackCursor = useCallback((event: SyntheticEvent<HTMLDivElement>) => {
        const { loopId } = event.currentTarget.dataset
        // Focus follows a keyboard move, so the same row keeps how it was reached.
        setCursor((current) =>
            loopId && current?.loop_id !== loopId ? { loop_id: loopId, isByKeyboard: false } : current,
        )
    }, [])

    if (error) {
        return (
            <ErrorState line={error} onReload={onRetry} home={<Link to="/$workspace/inbox" params={{ workspace }} />} />
        )
    }

    if (isLoading) {
        return (
            <div className="flex flex-col" role="status" aria-label="Loading loops">
                {LOADING_ROW_KEYS.map((rowKey) => (
                    <div key={rowKey} className="flex h-row items-center gap-3 px-4">
                        <Skeleton className="size-3.5 rounded-full" />
                        <Skeleton className="h-3 flex-1" />
                        <Skeleton className="h-3.5 w-6 rounded-full" />
                    </div>
                ))}
            </div>
        )
    }

    const newLoop = (
        <Button onClick={onCreate}>
            <Plus /> New loop
        </Button>
    )
    const isFiltered = deferredQuery !== "" || search.status !== undefined

    if (loops.length === 0) {
        return (
            <EmptyState
                icon={<Repeat2 />}
                title="No loops yet"
                description="A loop runs an agent on a schedule with the same instructions."
                action={newLoop}
            />
        )
    }

    if (items.length === 0 && !isFiltered && tabOf(search) === "mine") {
        return (
            <EmptyState
                icon={<Repeat2 />}
                title="You own no loops"
                description="Create one, or see every loop in the All tab."
                action={newLoop}
            />
        )
    }

    if (items.length === 0) {
        return (
            <EmptyState
                icon={<ListFilter />}
                title="No loops match"
                description="Try another word or clear the filters."
                action={
                    <Button variant="outline" onClick={onClearFilters}>
                        Clear filters
                    </Button>
                }
            />
        )
    }

    return (
        <>
            <LoopColumnsHeader />
            <GroupedRows
                label="Loops"
                items={items}
                activeKey={cursor?.isByKeyboard ? cursorId : undefined}
                renderRow={(loop, props) => (
                    <LoopRow
                        {...props}
                        data-loop-id={loop.loop_id}
                        onMouseEnter={trackCursor}
                        onFocus={trackCursor}
                        loop={loop}
                        workspace={workspace}
                        focused={loop.loop_id === cursorId && (cursor?.isByKeyboard ? "keyboard" : true)}
                        getCommands={getCommands}
                    />
                )}
            />
        </>
    )
}
