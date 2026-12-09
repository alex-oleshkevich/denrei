import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { GroupBand, List } from "@denrei/kit/components/app/list"
import { SearchField } from "@denrei/kit/components/app/search-field"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { defaultRangeExtractor, type Range, useVirtualizer } from "@tanstack/react-virtual"
import { Lightbulb } from "lucide-react"
import { type CSSProperties, useCallback, useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from "react"
import { MemoryFilters } from "./MemoryFilters"
import { MemoryRow } from "./MemoryRow"
import { MEMORY_KINDS, type MemoryData, type MemoryKind } from "./memories-data"
import { MEMORY_KIND_ICON, MEMORY_KIND_LABEL } from "./memory-kinds"
import type { MemorySearch } from "./memory-search"

const BAND_ESTIMATE_PX = 32
const ROW_ESTIMATE_PX = 40
const OVERSCAN_ROWS = 12
const SCROLLABLE_OVERFLOW = /auto|scroll/

type ListItem = { type: "band"; kind: MemoryKind } | { type: "row"; memory: MemoryData }

const positionStyle = (top: number): CSSProperties => ({
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    transform: `translateY(${top}px)`,
})
const stickyStyle: CSSProperties = { zIndex: 20 }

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

    const groups = useMemo(() => {
        const shown = memories.filter(
            (memory) =>
                (!search.kind || memory.kind === search.kind) &&
                (!search.pinned || memory.is_pinned) &&
                (search.replaced || memory.superseded_by === null) &&
                (!deferredQuery || memory.text.toLowerCase().includes(deferredQuery)),
        )
        return MEMORY_KINDS.map((groupKind) => ({
            kind: groupKind,
            memories: shown.filter((f) => f.kind === groupKind),
        })).filter((group) => group.memories.length > 0)
    }, [memories, search, deferredQuery])

    const items = useMemo(
        () =>
            groups.flatMap<ListItem>((group) => [
                { type: "band", kind: group.kind },
                ...group.memories.map((memory): ListItem => ({ type: "row", memory })),
            ]),
        [groups],
    )
    const bandIndexes = useMemo(() => items.flatMap((item, index) => (item.type === "band" ? [index] : [])), [items])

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

    const activeBand = useRef(-1)
    const rangeExtractor = useCallback(
        (range: Range) => {
            activeBand.current = bandIndexes.filter((index) => range.startIndex >= index).at(-1) ?? -1
            const indexes = defaultRangeExtractor(range)
            if (activeBand.current < 0 || indexes.includes(activeBand.current)) return indexes
            return [activeBand.current, ...indexes]
        },
        [bandIndexes],
    )
    const virtualizer = useVirtualizer({
        count: items.length,
        getScrollElement: () => scroller ?? null,
        scrollMargin,
        estimateSize: (index) => (items[index]?.type === "band" ? BAND_ESTIMATE_PX : ROW_ESTIMATE_PX),
        getItemKey: (index) => {
            const item = items[index]
            if (!item) return index
            return item.type === "band" ? `band:${item.kind}` : item.memory.memory_id
        },
        rangeExtractor,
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
            ) : groups.length === 0 ? (
                <EmptyState
                    icon={<Lightbulb />}
                    title="No matching memories"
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
                        const item = items[virtualItem.index]
                        if (!item) return null
                        const top = virtualItem.start - scrollMargin
                        if (item.type === "band") {
                            return (
                                <GroupBand
                                    key={virtualItem.key}
                                    ref={virtualizer.measureElement}
                                    data-index={virtualItem.index}
                                    style={virtualItem.index === activeBand.current ? stickyStyle : positionStyle(top)}
                                    icon={
                                        <span className="text-fg-tertiary [&_svg]:size-3.5">
                                            {MEMORY_KIND_ICON[item.kind]}
                                        </span>
                                    }
                                    label={MEMORY_KIND_LABEL[item.kind]}
                                />
                            )
                        }
                        return (
                            <div
                                key={virtualItem.key}
                                ref={virtualizer.measureElement}
                                data-index={virtualItem.index}
                                style={positionStyle(top)}
                            >
                                <MemoryRow memory={item.memory} onDelete={setDeleting} />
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
