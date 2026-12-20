import { EmptyState } from "@denrei/kit/components/app/chrome"
import { GroupBand, List, virtualItemStyle } from "@denrei/kit/components/app/list"
import { HueDot } from "@denrei/kit/components/app/pills"
import { ErrorState } from "@denrei/kit/components/app/route-states"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Link } from "@tanstack/react-router"
import { useVirtualizer } from "@tanstack/react-virtual"
import { ListFilter, Plus, Repeat2 } from "lucide-react"
import { type SyntheticEvent, useCallback, useDeferredValue, useMemo, useRef, useState } from "react"
import { usePageCommandContext } from "@/commands"
import { useCollapsedGroups } from "@/lib/use-collapsed-groups"
import { useStickyBand } from "@/lib/use-sticky-band"
import { LoopColumnsHeader, LoopRow } from "./LoopRow"
import type { LoopSummary } from "./loops-data"
import { filterLoops, groupLoops, type LoopGroup, type LoopsSearch, tabOf } from "./loops-search"
import type { LoopCommands } from "./use-loop-commands"

const ROW_HEIGHT_PX = 40
const BAND_HEIGHT_PX = 36
const BAND_GAP_PX = 4
const OVERSCAN_ROWS = 12
const SKELETON_ROWS = 6
const LOADING_ROW_KEYS = Array.from({ length: SKELETON_ROWS }, (_, row) => `loading-${row}`)

type ListItem = { type: "band"; group: LoopGroup; collapsed: boolean } | { type: "row"; loop: LoopSummary }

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
    onCreate: (projectId?: string) => void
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
    const groups = useMemo(
        () => groupLoops(filterLoops(loops, search, deferredQuery, viewerId)),
        [loops, search, deferredQuery, viewerId],
    )
    const { collapsed, toggleGroup, setAllCollapsed } = useCollapsedGroups(groups)
    const items = useMemo(
        () =>
            groups.flatMap((group): ListItem[] => {
                const isCollapsed = collapsed.has(group.group_id)
                const rows = isCollapsed ? [] : group.loops.map((loop) => ({ type: "row" as const, loop }))
                return [{ type: "band", group, collapsed: isCollapsed }, ...rows]
            }),
        [groups, collapsed],
    )
    const bandIndexes = useMemo(() => items.flatMap((item, index) => (item.type === "band" ? [index] : [])), [items])
    const { rangeExtractor, groupStyle } = useStickyBand(bandIndexes)

    const scrollRef = useRef<HTMLDivElement>(null)
    const virtualizer = useVirtualizer({
        count: items.length,
        getScrollElement: () => scrollRef.current,
        estimateSize: (index) =>
            items[index]?.type === "band" ? BAND_HEIGHT_PX + (index === 0 ? 0 : BAND_GAP_PX) : ROW_HEIGHT_PX,
        getItemKey: (index) => {
            const item = items[index]
            if (!item) return index
            return item.type === "band" ? `band:${item.group.group_id}` : item.loop.loop_id
        },
        rangeExtractor,
        scrollPaddingStart: BAND_HEIGHT_PX,
        overscan: OVERSCAN_ROWS,
    })

    const [cursorId, setCursorId] = useState<string>()
    const rows = useMemo(() => items.flatMap((item) => (item.type === "row" ? [item.loop] : [])), [items])
    const focused = rows.find((loop) => loop.loop_id === cursorId)
    const moveCursor = (step: 1 | -1) => {
        const index = rows.findIndex((loop) => loop.loop_id === cursorId)
        const next =
            rows[index < 0 ? (step > 0 ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, index + step))]
        if (!next) return
        setCursorId(next.loop_id)
        virtualizer.scrollToIndex(
            items.findIndex((item) => item.type === "row" && item.loop.loop_id === next.loop_id),
            { align: "auto" },
        )
    }
    usePageCommandContext({
        loopList: rows.length > 0 ? { moveCursor, open: () => focused && onOpenLoop(focused.loop_id) } : undefined,
        loop: focused && getCommands(focused),
    })

    const trackCursor = useCallback((event: SyntheticEvent<HTMLDivElement>) => {
        setCursorId(event.currentTarget.dataset.loopId)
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
        <Button onClick={() => onCreate()}>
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
            <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto pb-4">
                <List aria-label="Loops" className="relative" style={{ height: virtualizer.getTotalSize() }}>
                    {virtualizer.getVirtualItems().map((virtualItem) => {
                        const item = items[virtualItem.index]
                        if (!item) return null
                        if (item.type === "band") {
                            const { group_id, project } = item.group
                            const label = project?.name ?? "Workspace"
                            const gap = virtualItem.index === 0 ? 0 : BAND_GAP_PX
                            return (
                                <div
                                    key={virtualItem.key}
                                    style={groupStyle(virtualizer, virtualItem.index, virtualItem.start + gap)}
                                >
                                    <GroupBand
                                        className="pointer-events-auto"
                                        icon={project && <HueDot hue={project.hue} />}
                                        label={label}
                                        collapsed={item.collapsed}
                                        onToggle={() => toggleGroup(group_id)}
                                        onToggleAll={setAllCollapsed}
                                        actions={
                                            <Button
                                                variant="ghost"
                                                size="icon-sm"
                                                aria-label={`New loop in ${label}`}
                                                onClick={() => onCreate(project?.project_id)}
                                            >
                                                <Plus />
                                            </Button>
                                        }
                                    />
                                </div>
                            )
                        }
                        const { loop } = item
                        return (
                            <LoopRow
                                key={virtualItem.key}
                                style={virtualItemStyle(virtualItem.start)}
                                data-index={virtualItem.index}
                                data-loop-id={loop.loop_id}
                                onMouseEnter={trackCursor}
                                onFocus={trackCursor}
                                loop={loop}
                                workspace={workspace}
                                focused={loop.loop_id === cursorId}
                                getCommands={getCommands}
                            />
                        )
                    })}
                </List>
            </div>
        </>
    )
}
