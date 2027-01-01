import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { List, positionStyle } from "@denrei/kit/components/app/list"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { copyToClipboard } from "@denrei/kit/lib/clipboard"
import {
    type ClientRect,
    DndContext,
    type DragMoveEvent,
    DragOverlay,
    MeasuringStrategy,
    PointerSensor,
    pointerWithin,
    useDraggable,
    useDroppable,
    useSensor,
    useSensors,
} from "@dnd-kit/core"
import { useRouter } from "@tanstack/react-router"
import { useVirtualizer } from "@tanstack/react-virtual"
import { FileText, ListFilter, Plus, TriangleAlert } from "lucide-react"
import { memo, type ReactNode, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import { commandActions, usePageCommandContext } from "@/commands"
import { TrashEmpty } from "@/features/trash"
import { pageLink } from "@/lib/page-path"
import { MoveToPicker, type MoveToPickerProps } from "./MoveToPicker"
import { PageIcon } from "./PageIcon"
import { PageRow, type PageRowProps, TrashedPageRow, type TrashedPageRowProps, trashedPageContext } from "./PageRow"
import {
    afterPageIdAt,
    type DropZone,
    flatRows,
    groupByParent,
    moveTargetsOf,
    type PageMove,
    pageMove,
    parentPath,
    subtreeIds,
    visibleRows,
} from "./page-tree"
import type { PageChange, PageSummaryData } from "./pages-data"

const ROW_ESTIMATE_PX = 40
const PHONE_ROW_ESTIMATE_PX = 64
const OVERSCAN_ROWS = 12
const SKELETON_ROWS = 6
const DRAG_DISTANCE_PX = 5
const EDGE_BAND = 0.25
const AUTO_EXPAND_MS = 600
const measureRow = (row: HTMLElement): ClientRect => {
    const { top, left, width, height } = row.getBoundingClientRect()
    return { top, left, width, height, bottom: top + height, right: left + width }
}
const ROW_MEASURING = {
    draggable: { measure: measureRow },
    droppable: { strategy: MeasuringStrategy.WhileDragging, measure: measureRow },
}
const LOADING_ROW_KEYS = Array.from({ length: SKELETON_ROWS }, (_, row) => `loading-${row}`)
const PAGE_ROW_MENU_IDS = [
    "new-subpage",
    "page-move-up",
    "page-move-down",
    "duplicate-page",
    "page-move-to",
    "copy-page-link",
    "page-trash",
]

type DropTarget = { page_id: string; zone: DropZone }

function zoneAt(pointerY: number, { top, height }: ClientRect): DropZone {
    const offset = (pointerY - top) / height
    if (offset < EDGE_BAND) return "before"
    return offset > 1 - EDGE_BAND ? "after" : "inside"
}

export type PageListProps = {
    pages: readonly PageSummaryData[]
    /** Every page of the home, also the ones a filter hides: a page can move under any of them. */
    homePages?: readonly PageSummaryData[]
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
    onMovePage?: (page_id: string, move: PageMove) => void
    onDuplicatePage: (page: PageSummaryData) => void
    onTrashPage: (page: PageSummaryData) => void
    homes?: MoveToPickerProps["homes"]
    onMovePageTo?: (page_id: string, change: Pick<PageChange, "project_id" | "parent_id">) => void
}

type RowFrameProps = PageRowProps & {
    top: number
    index: number
    disabled: boolean
    dropZone?: DropZone
    measure: (node: HTMLElement | null) => void
}

const RowFrame = memo(function RowFrame({ top, index, disabled, measure, ...rowProps }: RowFrameProps) {
    const id = rowProps.page.page_id
    const {
        setNodeRef: setDragRef,
        setActivatorNodeRef,
        listeners,
        attributes,
        isDragging,
    } = useDraggable({ id, disabled })
    const { setNodeRef: setDropRef } = useDroppable({ id, disabled })
    const ref = useCallback(
        (node: HTMLElement | null) => {
            setDragRef(node)
            setDropRef(node)
            measure(node)
        },
        [setDragRef, setDropRef, measure],
    )
    const dragHandle = useMemo(
        () => (disabled ? undefined : { ref: setActivatorNodeRef, ...attributes, ...listeners }),
        [disabled, setActivatorNodeRef, attributes, listeners],
    )
    return (
        <div ref={ref} data-index={index} style={positionStyle(top)}>
            <PageRow {...rowProps} dragging={isDragging} dragHandle={dragHandle} />
        </div>
    )
})

function FocusedTrashedPage(props: TrashedPageRowProps) {
    usePageCommandContext(trashedPageContext(props))
    return null
}

export function PageList({
    pages,
    homePages = pages,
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
    onMovePage,
    onDuplicatePage,
    onTrashPage,
    homes,
    onMovePageTo,
}: PageListProps) {
    const router = useRouter()
    const isMobile = useIsMobile()
    const [moving, setMoving] = useState<PageSummaryData>()
    const [deleting, setDeleting] = useState<PageSummaryData>()
    const [focusedId, setFocusedId] = useState<string>()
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
    const groups = useMemo(() => groupByParent(shown), [shown])
    const rows = useMemo(
        () => (isTree ? visibleRows(groups, expanded) : flatRows(shown)),
        [isTree, groups, shown, expanded],
    )
    const reservesExpander = useMemo(() => rows.some((row) => row.hasChildren), [rows])
    const rowById = useMemo(() => new Map(rows.map((row) => [row.page.page_id, row])), [rows])
    const byId = useMemo(() => new Map(pages.map((page) => [page.page_id, page])), [pages])
    const focusedTrashed = isTrash && focusedId ? rowById.get(focusedId)?.page : undefined
    const canReorder = isTree && !isMobile
    const moveTargets = useMemo(() => (moving ? moveTargetsOf(moving.page_id, homePages) : []), [moving, homePages])
    const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: DRAG_DISTANCE_PX } }))

    const rowsRef = useRef(rows)
    rowsRef.current = rows
    const onMove = useCallback(
        (page_id: string, delta: -1 | 1) => {
            const row = rowsRef.current.find((candidate) => candidate.page.page_id === page_id)
            if (row) onMovePage?.(page_id, { after_page_id: afterPageIdAt(row, row.index + delta) })
        },
        [onMovePage],
    )

    const canMoveTo = isMobile && homes !== undefined && onMovePageTo !== undefined
    const latest = useRef({ workspace, onAddSubpage, onDuplicatePage, onTrashPage, canMoveTo })
    latest.current = { workspace, onAddSubpage, onDuplicatePage, onTrashPage, canMoveTo }
    const getActions = useCallback(
        (page: PageSummaryData) => {
            const row = rowsRef.current.find((candidate) => candidate.page.page_id === page.page_id)
            const { workspace, onAddSubpage, onDuplicatePage, onTrashPage, canMoveTo } = latest.current
            return commandActions(PAGE_ROW_MENU_IDS, {
                workspace,
                page: {
                    title: page.title,
                    isTrashed: false,
                    newSubpage: () => onAddSubpage?.(page.page_id),
                    moveUp: row && row.index > 0 ? () => onMove(page.page_id, -1) : undefined,
                    moveDown: row && row.index < row.siblings.length - 1 ? () => onMove(page.page_id, 1) : undefined,
                    duplicate: () => onDuplicatePage(page),
                    openPicker: canMoveTo ? () => setMoving(page) : undefined,
                    copyLink: () =>
                        void copyToClipboard(
                            new URL(router.buildLocation(pageLink(workspace, page)).href, location.origin).href,
                            "page link",
                        ),
                    trash: () => onTrashPage(page),
                },
            })
        },
        [onMove, router],
    )

    const [draggedId, setDraggedId] = useState<string>()
    const [drop, setDrop] = useState<DropTarget>()
    const blockedIds = useRef<ReadonlySet<string>>(new Set())
    const dropAt = ({ over, activatorEvent, delta }: DragMoveEvent): DropTarget | undefined => {
        if (!over || blockedIds.current.has(String(over.id))) return undefined
        const pointerY = (activatorEvent as PointerEvent).clientY + delta.y
        return { page_id: String(over.id), zone: zoneAt(pointerY, over.rect) }
    }
    const onDragMove = (event: DragMoveEvent) => {
        const next = dropAt(event)
        setDrop((current) => (current?.page_id === next?.page_id && current?.zone === next?.zone ? current : next))
    }
    const onDragEnd = (event: DragMoveEvent) => {
        const target = dropAt(event)
        const dragged = byId.get(String(event.active.id))
        const row = target && rowById.get(target.page_id)
        if (dragged && row && target) {
            onMovePage?.(dragged.page_id, pageMove(dragged, row, target.zone, groups))
            if (target.zone === "inside") setExpanded((current) => new Set(current).add(target.page_id))
        }
        setDraggedId(undefined)
        setDrop(undefined)
    }
    const onDragCancel = () => {
        setDraggedId(undefined)
        setDrop(undefined)
    }
    const dropId = drop?.page_id
    useEffect(() => {
        const target = dropId ? rowById.get(dropId) : undefined
        if (!target?.hasChildren || expanded.has(target.page.page_id)) return
        const timer = setTimeout(() => toggle(target.page.page_id), AUTO_EXPAND_MS)
        return () => clearTimeout(timer)
    }, [dropId, rowById, expanded, toggle])

    const scrollRef = useRef<HTMLDivElement>(null)
    const virtualizer = useVirtualizer({
        count: rows.length,
        getScrollElement: () => scrollRef.current,
        estimateSize: () => (isMobile ? PHONE_ROW_ESTIMATE_PX : ROW_ESTIMATE_PX),
        getItemKey: (index) => rows[index]?.page.page_id ?? index,
        overscan: OVERSCAN_ROWS,
    })

    const dragged = draggedId ? byId.get(draggedId) : undefined
    const tree = (list: ReactNode) =>
        canReorder ? (
            <DndContext
                sensors={sensors}
                collisionDetection={pointerWithin}
                measuring={ROW_MEASURING}
                onDragStart={({ active }) => {
                    setDraggedId(String(active.id))
                    blockedIds.current = subtreeIds(String(active.id), groups)
                }}
                onDragMove={onDragMove}
                onDragEnd={onDragEnd}
                onDragCancel={onDragCancel}
            >
                {list}
                <DragOverlay dropAnimation={null}>
                    {dragged && (
                        <span className="flex w-fit translate-x-8 translate-y-8 items-center gap-1.5 rounded-md bg-band px-2 py-1 text-fg-primary text-ui shadow-medium">
                            <PageIcon icon={dragged.icon} />
                            {dragged.title || "Untitled"}
                        </span>
                    )}
                </DragOverlay>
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
            ) : pages.length === 0 && !(isTrash && homePages.length > 0) ? (
                isTrash ? (
                    <TrashEmpty />
                ) : (
                    <EmptyState
                        icon={<FileText />}
                        title="No pages yet"
                        description="Create the first page for this project."
                        action={
                            !isMobile && (
                                <Button onClick={onCreate}>
                                    <Plus /> New page
                                </Button>
                            )
                        }
                    />
                )
            ) : shown.length === 0 ? (
                <EmptyState icon={<ListFilter />} title="No pages match these filters." action={clearAction} />
            ) : (
                <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto pb-4 max-md:pb-create-button">
                    {tree(
                        <List
                            aria-label={isTrash ? "Trashed pages" : "Pages"}
                            className="relative"
                            style={{ height: virtualizer.getTotalSize() }}
                        >
                            {virtualizer.getVirtualItems().map((virtualItem) => {
                                const row = rows[virtualItem.index]
                                if (!row) return null
                                const { page } = row
                                const top = virtualItem.start
                                if (isTrash) {
                                    return (
                                        <div
                                            key={virtualItem.key}
                                            ref={virtualizer.measureElement}
                                            data-index={virtualItem.index}
                                            style={positionStyle(top)}
                                        >
                                            <TrashedPageRow
                                                page={page}
                                                onRestore={onRestore}
                                                onDeleteForever={setDeleting}
                                                setFocusedId={setFocusedId}
                                            />
                                        </div>
                                    )
                                }
                                return (
                                    <RowFrame
                                        key={virtualItem.key}
                                        index={virtualItem.index}
                                        top={top}
                                        disabled={!canReorder}
                                        dropZone={drop?.page_id === page.page_id ? drop.zone : undefined}
                                        measure={virtualizer.measureElement}
                                        page={page}
                                        reservesExpander={reservesExpander}
                                        workspace={workspace}
                                        depth={row.depth}
                                        hasChildren={row.hasChildren}
                                        expanded={expanded.has(page.page_id)}
                                        parentPath={isTree ? undefined : parentPath(page, byId)}
                                        onToggleExpand={toggle}
                                        onAddSubpage={onAddSubpage}
                                        getActions={getActions}
                                    />
                                )
                            })}
                        </List>,
                    )}
                </div>
            )}
            {focusedTrashed && (
                <FocusedTrashedPage page={focusedTrashed} onRestore={onRestore} onDeleteForever={setDeleting} />
            )}
            {canMoveTo && (
                <MoveToPicker
                    title="Move to"
                    homes={homes}
                    pages={moveTargets}
                    value={moving?.project_id ?? null}
                    parent_id={moving?.parent_id}
                    open={moving !== undefined}
                    onOpenChange={(open) => !open && setMoving(undefined)}
                    onChange={(project_id) => moving && onMovePageTo(moving.page_id, { project_id, parent_id: null })}
                    onChangeParent={(parent_id) => moving && onMovePageTo(moving.page_id, { parent_id })}
                >
                    <button type="button" tabIndex={-1} aria-hidden className="absolute size-0 overflow-hidden" />
                </MoveToPicker>
            )}
            <ConfirmDialog
                open={deleting !== undefined}
                onOpenChange={(open) => !open && setDeleting(undefined)}
                title={`Delete ${deleting?.title || "Untitled"} forever?`}
                description="It is removed for everyone and cannot be restored."
                confirmLabel="Delete forever"
                onConfirm={() => deleting && onDeleteForever(deleting.page_id)}
            />
        </div>
    )
}
