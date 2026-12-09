import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { List } from "@denrei/kit/components/app/list"
import { SearchField } from "@denrei/kit/components/app/search-field"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Link } from "@tanstack/react-router"
import { useVirtualizer } from "@tanstack/react-virtual"
import { FileText, Trash2, TriangleAlert } from "lucide-react"
import { type CSSProperties, useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from "react"
import { pageLink } from "@/lib/page-path"
import { PageFilters } from "./PageFilters"
import { PageRow, TrashedPageRow } from "./PageRow"
import type { PageSummaryData } from "./pages-data"
import type { PagesSearch } from "./pages-search"

const ROW_ESTIMATE_PX = 40
const OVERSCAN_ROWS = 12
const SKELETON_ROWS = 6
const LOADING_ROW_KEYS = Array.from({ length: SKELETON_ROWS }, (_, row) => `loading-${row}`)
const SCROLLABLE_OVERFLOW = /auto|scroll/
const TRASH_RETENTION_DAYS = 30

const positionStyle = (top: number): CSSProperties => ({
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    transform: `translateY(${top}px)`,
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
    search: PagesSearch
    onSearchChange: (next: PagesSearch) => void
    workspace: string
    onRestore: (page_id: string) => void
    onDeleteForever: (page_id: string) => void
}

export function PageList({
    pages,
    isLoading,
    error,
    onRetry,
    search,
    onSearchChange,
    workspace,
    onRestore,
    onDeleteForever,
}: PageListProps) {
    const [query, setQuery] = useState("")
    const [deleting, setDeleting] = useState<PageSummaryData>()
    const deferredQuery = useDeferredValue(query.trim().toLowerCase())
    const isTrash = search.trashed === true

    const shown = useMemo(
        () => (deferredQuery ? pages.filter((page) => page.title.toLowerCase().includes(deferredQuery)) : pages),
        [pages, deferredQuery],
    )

    const listRef = useRef<HTMLDivElement>(null)
    const [scroller, setScroller] = useState<HTMLElement>()
    const [scrollMargin, setScrollMargin] = useState(0)
    useLayoutEffect(() => {
        const list = listRef.current
        if (!list) return
        const parent = scrollParentOf(list)
        const parentTop = parent === document.documentElement ? 0 : parent.getBoundingClientRect().top
        setScroller(parent)
        setScrollMargin(list.getBoundingClientRect().top - parentTop + parent.scrollTop)
    })
    const virtualizer = useVirtualizer({
        count: shown.length,
        getScrollElement: () => scroller ?? null,
        scrollMargin,
        estimateSize: () => ROW_ESTIMATE_PX,
        getItemKey: (index) => shown[index]?.page_id ?? index,
        overscan: OVERSCAN_ROWS,
    })

    const clearFilters = () => {
        setQuery("")
        onSearchChange({})
    }
    const clearAction = (
        <Button variant="outline" onClick={clearFilters}>
            Clear filters
        </Button>
    )

    return (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
            <div className="flex items-center gap-2 px-4">
                <SearchField
                    label="Search pages"
                    placeholder="Search pages"
                    value={query}
                    onValueChange={setQuery}
                    className="max-w-xs"
                />
                <PageFilters search={search} onSearchChange={onSearchChange} />
            </div>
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
                        action={clearAction}
                    />
                ) : (
                    <EmptyState icon={<FileText />} title="No pages yet" description="Create one with New page." />
                )
            ) : shown.length === 0 ? (
                <EmptyState
                    icon={<FileText />}
                    title="No pages match"
                    description="Try another word or clear the filters."
                    action={clearAction}
                />
            ) : (
                <List
                    ref={listRef}
                    aria-label={isTrash ? "Trashed pages" : "Pages"}
                    className="relative"
                    style={{ height: virtualizer.getTotalSize() }}
                >
                    {virtualizer.getVirtualItems().map((virtualItem) => {
                        const page = shown[virtualItem.index]
                        if (!page) return null
                        return (
                            <div
                                key={virtualItem.key}
                                ref={virtualizer.measureElement}
                                data-index={virtualItem.index}
                                style={positionStyle(virtualItem.start - scrollMargin)}
                            >
                                {isTrash ? (
                                    <TrashedPageRow page={page} onRestore={onRestore} onDeleteForever={setDeleting} />
                                ) : (
                                    <PageRow page={page} link={<Link {...pageLink(workspace, page)} />} />
                                )}
                            </div>
                        )
                    })}
                </List>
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
