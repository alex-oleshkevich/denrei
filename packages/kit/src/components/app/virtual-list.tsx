import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { useVirtualizer } from "@tanstack/react-virtual"
import {
    type ComponentProps,
    type CSSProperties,
    type Key,
    type ReactElement,
    type ReactNode,
    useLayoutEffect,
    useRef,
    useState,
} from "react"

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

export type VirtualListProps<Item> = Omit<ComponentProps<"div">, "children" | "ref"> & {
    items: readonly Item[]
    /** First guess of a row's height in pixels; each shown row is then measured. */
    estimateSize: number
    getKey: (item: Item) => Key
    renderItem: (item: Item) => ReactNode
    /** The container to render, such as a List or a SettingsBox. Defaults to a div. */
    render?: ReactElement
}

/** Renders only the rows in view of the nearest scrolling ancestor. */
export function VirtualList<Item>({
    items,
    estimateSize,
    getKey,
    renderItem,
    render,
    ...props
}: VirtualListProps<Item>) {
    const listRef = useRef<HTMLDivElement>(null)
    const [scroller, setScroller] = useState<HTMLElement>()
    const [scrollMargin, setScrollMargin] = useState(0)
    useLayoutEffect(() => {
        const list = listRef.current
        if (!list) return
        const parent = scrollParentOf(list)
        const measure = () => {
            const parentTop = parent === document.documentElement ? 0 : parent.getBoundingClientRect().top
            // React skips the render when the rounded margin is unchanged.
            setScrollMargin(Math.round(list.getBoundingClientRect().top - parentTop + parent.scrollTop))
        }
        setScroller(parent)
        measure()
        // Content above the list resizes one of the scroller's children, which moves the list.
        const observer = new ResizeObserver(measure)
        for (const child of parent.children) observer.observe(child)
        return () => observer.disconnect()
    }, [])

    const virtualizer = useVirtualizer({
        count: items.length,
        getScrollElement: () => scroller ?? null,
        scrollMargin,
        estimateSize: () => estimateSize,
        getItemKey: (index) => getKey(items[index] as Item),
        overscan: OVERSCAN_ROWS,
    })

    return useRender({
        defaultTagName: "div",
        render,
        ref: listRef,
        props: mergeProps<"div">(
            {
                className: "relative",
                style: { height: virtualizer.getTotalSize() },
                children: virtualizer.getVirtualItems().map((virtualItem) => (
                    <div
                        key={virtualItem.key}
                        ref={virtualizer.measureElement}
                        data-index={virtualItem.index}
                        style={positionStyle(virtualItem.start - scrollMargin)}
                    >
                        {renderItem(items[virtualItem.index] as Item)}
                    </div>
                )),
            },
            props,
        ),
    })
}
