import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { List, ListHeader } from "@denrei/kit/components/app/list"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import {
    closestCenter,
    DndContext,
    type DragEndEvent,
    MeasuringStrategy,
    PointerSensor,
    useSensor,
    useSensors,
} from "@dnd-kit/core"
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable"
import { useVirtualizer } from "@tanstack/react-virtual"
import { FileText, ListFilter, Plus, Trash2, TriangleAlert } from "lucide-react"
import {
    type CSSProperties,
    memo,
    type ReactNode,
    useCallback,
    useDeferredValue,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react"
import { PAGE_ACTIONS_COLUMN, PAGE_UPDATED_COLUMN, PageRow, type PageRowProps, TrashedPageRow } from "./PageRow"
import { afterPageIdAt, flatRows, groupByParent, type PageTreeRow, parentPath, visibleRows } from "./page-tree"
import type { PageSummaryData } from "./pages-data"

const ROW_ESTIMATE_PX = 40
const OVERSCAN_ROWS = 12
const SKELETON_ROWS = 6
const DRAG_DISTANCE_PX = 5
const NO_LAYOUT_ANIMATION = () => false
const DROPPABLE_MEASURING = { droppable: { strategy: MeasuringStrategy.WhileDragging } }
const LOADING_ROW_KEYS = Array.from({ length: SKELETON_ROWS }, (_, row) => `loading-${row}`)
const SCROLLABLE_OVERFLOW = /auto|scroll/
const TRASH_RETENTION_DAYS = 30

const positionStyle = (top: number, offset: number): CSSProperties => ({
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    transform: `translate3d(0, ${top + offset}px, 0)`,
})

function scrollParentOf(element: HTMLElement): HTMLElement {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (SCROLLABLE_OVERFLOW.test(getComputedStyle(parent).overflowY)) return parent
    }
    return document.documentElement
}

export type PageListProps = {
    pages: readonly PageSummaryData[]
    isLoading: boolean
    error?: Error
    onRetry: () => void
    query: string
    isTrash: boolean
    onClearFilters: () => void
    onCreate: () => void
    workspace: string
    onRestore: (page_id: string) => void
    onDeleteForever: (page_id: string) => void
    nested?: boolean
    onAddSubpage?: (page_id: string) => void
    onReorder?: (page_id: string, after_page_id: string | null) => void
}

type RowFrameProps = PageRowProps & {
    top: number
    index: number
    disabled: boolean
    measure: (node: HTMLElement | null) => void
}

const RowFrame = memo(function RowFrame({ top, index, disabled, measure, ...rowProps }: RowFrameProps) {
    const { setNodeRef, setActivatorNodeRef, listeners, attributes, transform, transition, isDragging } = useSortable({
        id: rowProps.page.page_id,
        disabled,
        animateLayoutChanges: NO_LAYOUT_ANIMATION,
    })
    const ref = useCallback(
        (node: HTMLElement | null) => {
            setNodeRef(node)
            measure(node)
        },
        [setNodeRef, measure],
    )
    const dragHandle = useMemo(
        () => (disabled ? undefined : { ref: setActivatorNodeRef, ...attributes, ...listeners }),
        [disabled, setActivatorNodeRef, attributes, listeners],
    )
    return (
        <div ref={ref} data-index={index} style={{ ...positionStyle(top, transform?.y ?? 0), transition }}>
            <PageRow {...rowProps} dragging={isDragging} dragHandle={dragHandle} />
        </div>
    )
})

export function PageList({
    pages,
    isLoading,
    error,
    onRetry,
    query,
    isTrash,
    onClearFilters,
    onCreate,
    workspace,
    onRestore,
    onDeleteForever,
    nested = false,
    onAddSubpage,
    onReorder,
}: PageListProps) {
    const [deleting, setDeleting] = useState<PageSummaryData>()
    const deferredQuery = useDeferredValue(query.trim().toLowerCase())

    const shown = useMemo(
        () => (deferredQuery ? pages.filter((page) => page.title.toLowerCase().includes(deferredQuery)) : pages),
        [pages, deferredQuery],
    )

    const isTree = nested && !isTrash && deferredQuery === ""
    const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
    const toggle = useCallback(
        (page_id: string) =>
            setExpanded((current) => {
                const next = new Set(current)
                if (!next.delete(page_id)) next.add(page_id)
                return next
            }),
        [],
    )
    const rows = useMemo(
        () => (isTree ? visibleRows(groupByParent(shown), expanded) : flatRows(shown)),
        [isTree, shown, expanded],
    )
    const rowIds = useMemo(() => rows.map((row) => row.page.page_id), [rows])
    const byId = useMemo(() => new Map(pages.map((page) => [page.page_id, page])), [pages])
    const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: DRAG_DISTANCE_PX } }))

    const move = (row: PageTreeRow, toIndex: number) => onReorder?.(row.page.page_id, afterPageIdAt(row, toIndex))
    const rowsRef = useRef(rows)
    rowsRef.current = rows
    const onMove = useCallback(
        (page_id: string, delta: -1 | 1) => {
            const row = rowsRef.current.find((candidate) => candidate.page.page_id === page_id)
            if (row) onReorder?.(page_id, afterPageIdAt(row, row.index + delta))
        },
        [onReorder],
    )
    const onDragEnd = ({ active, over }: DragEndEvent) => {
        const from = rows.find((row) => row.page.page_id === active.id)
        const to = rows.find((row) => row.page.page_id === over?.id)
        if (from && to && from !== to && from.siblings === to.siblings) move(from, to.index)
    }

    const listRef = useRef<HTMLDivElement>(null)
    const [scroller, setScroller] = useState<HTMLElement>()
    const [scrollMargin, setScrollMargin] = useState(0)
    const hasList = !error && !isLoading && shown.length > 0
    // biome-ignore lint/correctness/useExhaustiveDependencies: measure once when the list mounts, not on every render
    useLayoutEffect(() => {
        const list = listRef.current
        if (!list) return
        const parent = scrollParentOf(list)
        const parentTop = parent === document.documentElement ? 0 : parent.getBoundingClientRect().top
        setScroller(parent)
        setScrollMargin(list.getBoundingClientRect().top - parentTop + parent.scrollTop)
    }, [hasList])
    const virtualizer = useVirtualizer({
        count: rows.length,
        getScrollElement: () => scroller ?? null,
        scrollMargin,
        estimateSize: () => ROW_ESTIMATE_PX,
        getItemKey: (index) => rows[index]?.page.page_id ?? index,
        overscan: OVERSCAN_ROWS,
    })

    const tree = (list: ReactNode) =>
        isTree ? (
            <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                measuring={DROPPABLE_MEASURING}
                onDragEnd={onDragEnd}
            >
                <SortableContext items={rowIds} strategy={verticalListSortingStrategy}>
                    {list}
                </SortableContext>
            </DndContext>
        ) : (
            list
        )

    const clearAction = (
        <Button variant="outline" onClick={onClearFilters}>
            Clear filters
        </Button>
    )

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            {error ? (
                <div role="alert" className="flex flex-1">
                    <EmptyState
                        icon={<TriangleAlert />}
                        title="Could not load pages"
                        description={error.message}
                        action={<Button onClick={onRetry}>Retry</Button>}
                    />
                </div>
            ) : isLoading ? (
                <div className="flex flex-col" role="status" aria-label="Loading pages">
                    {LOADING_ROW_KEYS.map((rowKey) => (
                        <div key={rowKey} className="flex h-row items-center gap-3 px-4">
                            <Skeleton className="size-4" />
                            <Skeleton className="h-3 flex-1" />
                            <Skeleton className="h-3 w-12" />
                        </div>
                    ))}
                </div>
            ) : pages.length === 0 ? (
                isTrash ? (
                    <EmptyState
                        icon={<Trash2 />}
                        title="The trash is empty"
                        description={`Pages in the trash are deleted after ${TRASH_RETENTION_DAYS} days.`}
                    />
                ) : (
                    <EmptyState
                        icon={<FileText />}
                        title="No pages yet"
                        description="Create the first page for this project."
                        action={
                            <Button onClick={onCreate}>
                                <Plus /> New page
                            </Button>
                        }
                    />
                )
            ) : shown.length === 0 ? (
                <EmptyState
                    icon={<ListFilter />}
                    title="No pages match"
                    description="Try another word or clear the filters."
                    action={clearAction}
                />
            ) : (
                <>
                    {!isTrash && (
                        <ListHeader className="sticky top-0 z-10 shrink-0 border-line-primary border-b bg-background">
                            <span className="mr-auto pl-8">Name</span>
                            <span className={PAGE_UPDATED_COLUMN}>Updated</span>
                            <span className={PAGE_ACTIONS_COLUMN} />
                        </ListHeader>
                    )}
                    {tree(
                        <List
                            ref={listRef}
                            aria-label={isTrash ? "Trashed pages" : "Pages"}
                            className="relative"
                            style={{ height: virtualizer.getTotalSize() }}
                        >
                            {virtualizer.getVirtualItems().map((virtualItem) => {
                                const row = rows[virtualItem.index]
                                if (!row) return null
                                const { page } = row
                                const top = virtualItem.start - scrollMargin
                                if (isTrash) {
                                    return (
                                        <div
                                            key={virtualItem.key}
                                            ref={virtualizer.measureElement}
                                            data-index={virtualItem.index}
                                            style={positionStyle(top, 0)}
                                        >
                                            <TrashedPageRow
                                                page={page}
                                                onRestore={onRestore}
                                                onDeleteForever={setDeleting}
                                            />
                                        </div>
                                    )
                                }
                                return (
                                    <RowFrame
                                        key={virtualItem.key}
                                        index={virtualItem.index}
                                        top={top}
                                        disabled={!isTree}
                                        measure={virtualizer.measureElement}
                                        page={page}
                                        workspace={workspace}
                                        depth={row.depth}
                                        hasChildren={row.hasChildren}
                                        expanded={expanded.has(page.page_id)}
                                        parentPath={isTree ? undefined : parentPath(page, byId)}
                                        canMoveUp={row.index > 0}
                                        canMoveDown={row.index < row.siblings.length - 1}
                                        onToggleExpand={toggle}
                                        onAddSubpage={onAddSubpage}
                                        onMove={onMove}
                                    />
                                )
                            })}
                        </List>,
                    )}
                </>
            )}
            <ConfirmDialog
                open={deleting !== undefined}
                onOpenChange={(open) => !open && setDeleting(undefined)}
                title="Delete this page forever?"
                description="It is removed for everyone and cannot be restored."
                confirmLabel="Delete forever"
                onConfirm={() => deleting && onDeleteForever(deleting.page_id)}
            />
        </div>
    )
}
