import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { List } from "@denrei/kit/components/app/list"
import { SearchField } from "@denrei/kit/components/app/search-field"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { useVirtualizer } from "@tanstack/react-virtual"
import { Lightbulb, ListFilter } from "lucide-react"
import { type CSSProperties, useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from "react"
import { MemoryFilters } from "./MemoryFilters"
import { MemoryRow } from "./MemoryRow"
import type { MemoryData } from "./memories-data"
import type { MemorySearch } from "./memory-search"

const ROW_ESTIMATE_PX = 40
const OVERSCAN_ROWS = 12
const SCROLLABLE_OVERFLOW = /auto|scroll/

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

const notifyFailure = (error: unknown) =>
    toast.add({ title: error instanceof Error ? error.message : "Something went wrong", type: "error" })

const report = (action: Promise<unknown>) => void action.catch(notifyFailure)

export type MemoriesPanelProps = {
    memories: readonly MemoryData[]
    search: MemorySearch
    onSearchChange: (next: MemorySearch) => void
    onDelete: (memory_id: string) => Promise<unknown>
}

export function MemoriesPanel({ memories, search, onSearchChange, onDelete }: MemoriesPanelProps) {
    const [query, setQuery] = useState("")
    const [deleting, setDeleting] = useState<MemoryData>()
    const deferredQuery = useDeferredValue(query.trim().toLowerCase())

    const shown = useMemo(
        () =>
            memories.filter(
                (memory) =>
                    (!search.kind || memory.kind === search.kind) &&
                    (!search.pinned || memory.is_pinned) &&
                    (search.replaced || memory.superseded_by === null) &&
                    (!deferredQuery || memory.text.toLowerCase().includes(deferredQuery)),
            ),
        [memories, search, deferredQuery],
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
        getItemKey: (index) => shown[index]?.memory_id ?? index,
        overscan: OVERSCAN_ROWS,
    })

    const clearFilters = () => {
        setQuery("")
        onSearchChange({})
    }

    return (
        <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
                <SearchField
                    label="Search memories"
                    placeholder="Search memories"
                    value={query}
                    onValueChange={setQuery}
                    className="max-w-xs"
                />
                <MemoryFilters search={search} onChange={onSearchChange} />
            </div>
            {memories.length === 0 ? (
                <EmptyState icon={<Lightbulb />} title="No memories yet" description="Agents record decisions here." />
            ) : shown.length === 0 ? (
                <EmptyState
                    icon={<ListFilter />}
                    title="No memories match"
                    description="Try another word or clear the filters."
                    action={
                        <Button variant="outline" onClick={clearFilters}>
                            Clear filters
                        </Button>
                    }
                />
            ) : (
                <List
                    ref={listRef}
                    aria-label="Memories"
                    className="relative -mx-4"
                    style={{ height: virtualizer.getTotalSize() }}
                >
                    {virtualizer.getVirtualItems().map((virtualItem) => {
                        const memory = shown[virtualItem.index]
                        if (!memory) return null
                        const top = virtualItem.start - scrollMargin
                        return (
                            <div
                                key={virtualItem.key}
                                ref={virtualizer.measureElement}
                                data-index={virtualItem.index}
                                style={positionStyle(top)}
                            >
                                <MemoryRow memory={memory} onDelete={setDeleting} />
                            </div>
                        )
                    })}
                </List>
            )}
            <ConfirmDialog
                open={deleting !== undefined}
                onOpenChange={(open) => !open && setDeleting(undefined)}
                title="Delete this memory?"
                description="It is removed for everyone, agents included."
                confirmLabel="Delete"
                onConfirm={() => deleting && report(onDelete(deleting.memory_id))}
            />
        </div>
    )
}
