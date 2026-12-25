import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { List, positionStyle } from "@denrei/kit/components/app/list"
import { SearchField } from "@denrei/kit/components/app/search-field"
import { SettingsToolbar } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { Lightbulb, ListFilter } from "lucide-react"
import { useDeferredValue, useMemo, useState } from "react"
import { usePageVirtualizer } from "@/lib/use-page-virtualizer"
import { MemoryFilters } from "./MemoryFilters"
import { MemoryRow } from "./MemoryRow"
import type { MemoryData } from "./memories-data"
import type { MemorySearch } from "./memory-search"

const ROW_ESTIMATE_PX = 54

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

    const { virtualizer, listRef, scrollMargin } = usePageVirtualizer({
        count: shown.length,
        rowEstimatePx: ROW_ESTIMATE_PX,
        getItemKey: (index) => shown[index]?.memory_id ?? index,
    })

    const clearFilters = () => {
        setQuery("")
        onSearchChange({})
    }

    return (
        <div className="flex flex-col gap-3">
            <SettingsToolbar
                className="mb-0 md:px-4 md:[&>label]:w-80"
                search={
                    <SearchField
                        label="Search memories"
                        placeholder="Search memories"
                        value={query}
                        onValueChange={setQuery}
                    />
                }
                tools={<MemoryFilters search={search} onChange={onSearchChange} />}
            />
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
                <div className="max-md:-mx-4 max-md:overflow-hidden max-md:bg-settings-card max-md:shadow-settings-card">
                    <List
                        ref={listRef}
                        aria-label="Memories"
                        className="relative"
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
                </div>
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
