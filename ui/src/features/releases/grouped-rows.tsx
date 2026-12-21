import { GroupBand, List, positionStyle } from "@denrei/kit/components/app/list"
import { useVirtualizer } from "@tanstack/react-virtual"
import { type CSSProperties, Fragment, type ReactNode, useCallback, useEffect, useMemo, useRef } from "react"
import { stickyStyle, useStickyBand } from "@/lib/use-sticky-band"

const ROW_ESTIMATE_PX = 40
const OVERSCAN_ROWS = 12

export type GroupedItem<Row> = { type: "band"; key: string; label: string } | { type: "row"; key: string; row: Row }

export type VirtualRowProps = { ref: (node: Element | null) => void; "data-index": number; style: CSSProperties }

export type GroupedRowsProps<Row> = {
    label: string
    items: readonly GroupedItem<Row>[]
    renderRow: (row: Row, props: VirtualRowProps) => ReactNode
    /** The key of the item to keep in view, such as the row under the keyboard cursor. */
    activeKey?: string
}

/** A virtualized list of rows under group bands; the band of the group in view sticks to the top. */
export function GroupedRows<Row>({ label, items, renderRow, activeKey }: GroupedRowsProps<Row>) {
    const bandIndexes = useMemo(() => items.flatMap((item, index) => (item.type === "band" ? [index] : [])), [items])
    const { activeBand, rangeExtractor } = useStickyBand(bandIndexes)
    const getItemKey = useCallback((index: number) => items[index]?.key ?? index, [items])
    const scrollRef = useRef<HTMLDivElement>(null)
    const virtualizer = useVirtualizer({
        count: items.length,
        getScrollElement: () => scrollRef.current,
        estimateSize: () => ROW_ESTIMATE_PX,
        getItemKey,
        rangeExtractor,
        overscan: OVERSCAN_ROWS,
    })
    const activeIndex = activeKey === undefined ? -1 : items.findIndex((item) => item.key === activeKey)
    useEffect(() => {
        if (activeIndex >= 0) virtualizer.scrollToIndex(activeIndex, { align: "auto" })
    }, [activeIndex, virtualizer])

    return (
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
            <List aria-label={label} className="relative" style={{ height: virtualizer.getTotalSize() }}>
                {virtualizer.getVirtualItems().map((virtualItem) => {
                    const item = items[virtualItem.index]
                    if (!item) return null
                    const props = {
                        ref: virtualizer.measureElement,
                        "data-index": virtualItem.index,
                        style: positionStyle(virtualItem.start),
                    }
                    return item.type === "band" ? (
                        <GroupBand
                            key={virtualItem.key}
                            {...props}
                            style={virtualItem.index === activeBand.current ? stickyStyle : props.style}
                            label={item.label}
                        />
                    ) : (
                        <Fragment key={virtualItem.key}>{renderRow(item.row, props)}</Fragment>
                    )
                })}
            </List>
        </div>
    )
}
