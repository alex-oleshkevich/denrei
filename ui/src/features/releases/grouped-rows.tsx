import { GroupBand, List, positionStyle } from "@denrei/kit/components/app/list"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { useVirtualizer } from "@tanstack/react-virtual"
import { type CSSProperties, Fragment, type ReactNode, useCallback, useEffect, useMemo, useRef } from "react"
import { stickyStyle, useStickyBand } from "@/lib/use-sticky-band"

const BAND_HEIGHT_PX = 36
const ROW_ESTIMATE_PX = 40
const PHONE_BAND_HEIGHT_PX = 44
const PHONE_ROW_ESTIMATE_PX = 56
const OVERSCAN_ROWS = 12

export type GroupedItem<Row> =
    | { type: "band"; key: string; label: string; collapsed?: boolean; onToggle?: () => void }
    | { type: "row"; key: string; row: Row }

export type VirtualRowProps = { ref: (node: Element | null) => void; "data-index": number; style: CSSProperties }

export type GroupedRowsProps<Row> = {
    label: string
    items: readonly GroupedItem<Row>[]
    renderRow: (row: Row, props: VirtualRowProps) => ReactNode
    /** The key of an item to scroll into view when it changes, such as the row the keyboard moved to. */
    activeKey?: string
}

/** A virtualized list of rows under group bands; the band of the group in view sticks to the top. */
export function GroupedRows<Row>({ label, items, renderRow, activeKey }: GroupedRowsProps<Row>) {
    const isMobile = useIsMobile()
    const bandHeight = isMobile ? PHONE_BAND_HEIGHT_PX : BAND_HEIGHT_PX
    const rowHeight = isMobile ? PHONE_ROW_ESTIMATE_PX : ROW_ESTIMATE_PX
    const bandIndexes = useMemo(() => items.flatMap((item, index) => (item.type === "band" ? [index] : [])), [items])
    const { activeBand, rangeExtractor } = useStickyBand(bandIndexes)
    const getItemKey = useCallback((index: number) => items[index]?.key ?? index, [items])
    const scrollRef = useRef<HTMLDivElement>(null)
    const virtualizer = useVirtualizer({
        count: items.length,
        getScrollElement: () => scrollRef.current,
        estimateSize: (index) => (items[index]?.type === "band" ? bandHeight : rowHeight),
        getItemKey,
        rangeExtractor,
        scrollPaddingStart: bandHeight,
        overscan: OVERSCAN_ROWS,
    })
    // biome-ignore lint/correctness/useExhaustiveDependencies: a change of the items alone must not scroll
    useEffect(() => {
        const activeIndex = items.findIndex((item) => item.key === activeKey)
        if (activeIndex >= 0) virtualizer.scrollToIndex(activeIndex, { align: "auto" })
    }, [activeKey, virtualizer])

    return (
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto max-md:pb-create-button">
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
                            className={item.collapsed ? "border-panel border-b" : undefined}
                            label={item.label}
                            collapsed={item.collapsed}
                            onToggle={item.onToggle}
                        />
                    ) : (
                        <Fragment key={virtualItem.key}>{renderRow(item.row, props)}</Fragment>
                    )
                })}
            </List>
        </div>
    )
}
