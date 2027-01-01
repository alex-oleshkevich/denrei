import {
    observeWindowOffset,
    observeWindowRect,
    type Range,
    useVirtualizer,
    type VirtualizerOptions,
    windowScroll,
} from "@tanstack/react-virtual"
import { useLayoutEffect, useState } from "react"

const OVERSCAN_ROWS = 12
const SCROLLABLE_OVERFLOW = /auto|scroll/

type PageScroll = { parent: HTMLElement; isDocument: boolean }

// The viewport fires scroll events on window, not on documentElement, so it needs the window observers.
const windowOptions = {
    observeElementRect: observeWindowRect,
    observeElementOffset: observeWindowOffset,
    scrollToFn: windowScroll,
} as unknown as Partial<VirtualizerOptions<HTMLElement, HTMLElement>>

function scrollParentOf(element: HTMLElement): HTMLElement {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (SCROLLABLE_OVERFLOW.test(getComputedStyle(parent).overflowY)) return parent
    }
    return document.documentElement
}

type PageVirtualizerOptions = {
    count: number
    rowEstimatePx: number
    getItemKey: (index: number) => string | number
    rangeExtractor?: (range: Range) => number[]
}

/**
 * Virtualizes a list that scrolls with its nearest scrolling ancestor, or with the page. Put `listRef` on the list.
 * The CSS scroll margin of the list is the gap that `scrollToIndex` leaves above a row.
 */
export function usePageVirtualizer({ count, rowEstimatePx, getItemKey, rangeExtractor }: PageVirtualizerOptions) {
    const [list, listRef] = useState<HTMLElement | null>(null)
    const [scroll, setScroll] = useState<PageScroll>()
    const [scrollMargin, setScrollMargin] = useState(0)
    const [scrollPaddingStart, setScrollPaddingStart] = useState(0)

    useLayoutEffect(() => {
        if (!list) return
        const parent = scrollParentOf(list)
        setScroll({ parent, isDocument: parent === document.documentElement })
    }, [list])

    // Content above the list can change height on any render, so the margin is re-measured each time; equal values do not re-render.
    useLayoutEffect(() => {
        if (!list || !scroll) return
        const parentTop = scroll.isDocument ? 0 : scroll.parent.getBoundingClientRect().top
        setScrollMargin(list.getBoundingClientRect().top - parentTop + scroll.parent.scrollTop)
        setScrollPaddingStart(Number.parseFloat(getComputedStyle(list).scrollMarginTop))
    })

    const virtualizer = useVirtualizer({
        ...(scroll?.isDocument && windowOptions),
        enabled: scroll !== undefined,
        count,
        getScrollElement: () => (scroll?.isDocument ? (window as unknown as HTMLElement) : (scroll?.parent ?? null)),
        initialOffset: () => scroll?.parent.scrollTop ?? 0,
        scrollMargin,
        scrollPaddingStart,
        estimateSize: () => rowEstimatePx,
        getItemKey,
        ...(rangeExtractor && { rangeExtractor }),
        overscan: OVERSCAN_ROWS,
    })

    return { virtualizer, listRef, scrollMargin }
}
