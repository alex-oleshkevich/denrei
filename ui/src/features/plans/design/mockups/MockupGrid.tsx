import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { useVirtualizer } from "@tanstack/react-virtual"
import { memo, type SyntheticEvent, useCallback, useEffect, useRef, useState } from "react"
import { usePageCommandContext } from "@/commands"
import { MockupCard, type MockupCardProps } from "./MockupCard"
import type { MockupSummary } from "./mockup-cache"
import { useElementSize } from "./use-element-size"
import type { MockupCommands } from "./use-mockup-commands"

const CARD_MIN_WIDTH_PX = 270
const CARD_HEIGHT_PX = 268
/** Its name can take two lines. */
const PHONE_CARD_HEIGHT_PX = 296
const GAP_PX = 16
const OVERSCAN_CARDS = 4

export type MockupGridProps = {
    workspace: string
    mockups: readonly MockupSummary[]
    getCommands: (mockup: MockupSummary) => MockupCommands
}

export const MockupGrid = memo(function MockupGrid({ workspace, mockups, getCommands }: MockupGridProps) {
    const [scroll, width = 0] = useElementSize()
    const [cursorId, setCursorId] = useState<string>()
    const focusAfterScroll = useRef(false)
    const cardHeight = useIsMobile() ? PHONE_CARD_HEIGHT_PX : CARD_HEIGHT_PX
    const columns = Math.max(1, Math.floor((width - GAP_PX) / (CARD_MIN_WIDTH_PX + GAP_PX)))
    const cardWidth = (width - GAP_PX * (columns + 1)) / columns
    const virtualizer = useVirtualizer({
        count: width > 0 ? mockups.length : 0,
        lanes: columns,
        getScrollElement: () => scroll.current,
        getItemKey: (index) => mockups[index]?.mockup_id ?? index,
        estimateSize: () => cardHeight,
        gap: GAP_PX,
        paddingStart: GAP_PX,
        paddingEnd: GAP_PX,
        scrollPaddingStart: GAP_PX,
        scrollPaddingEnd: GAP_PX,
        overscan: OVERSCAN_CARDS,
    })

    const focused = mockups.find(({ mockup_id }) => mockup_id === cursorId)
    const moveCursor = (step: 1 | -1) => {
        const index = focused ? mockups.indexOf(focused) : -1
        const nextIndex = index < 0 && step < 0 ? mockups.length - 1 : Math.max(0, index + step)
        const next = mockups[nextIndex]
        if (!next) return
        focusAfterScroll.current = document.activeElement?.closest("[data-mockup-id]") !== null
        setCursorId(next.mockup_id)
        virtualizer.scrollToIndex(nextIndex, { align: "auto" })
    }
    usePageCommandContext({
        mockupsPage: { moveCursor },
        mockup: focused && getCommands(focused),
    })

    // Focus moves with the cursor, so Enter acts on the card the cursor is on.
    useEffect(() => {
        if (!focusAfterScroll.current) return
        focusAfterScroll.current = false
        scroll.current?.querySelector<HTMLElement>(`[data-mockup-id="${cursorId}"] a`)?.focus()
    }, [cursorId, scroll])

    const trackCursor = useCallback(
        (event: SyntheticEvent<HTMLDivElement>) => setCursorId(event.currentTarget.dataset.mockupId),
        [],
    )

    return (
        <div ref={scroll} className="min-h-0 flex-1 overflow-auto max-md:pb-create-button">
            {/* biome-ignore lint/a11y/useSemanticElements: only the cards in view are on the page, so it is no whole list */}
            <div role="group" aria-label="Mockups" className="relative" style={{ height: virtualizer.getTotalSize() }}>
                {virtualizer.getVirtualItems().map(({ index, key, lane, start }) => {
                    const mockup = mockups[index]
                    if (!mockup) return null
                    return (
                        <GridCard
                            key={key}
                            workspace={workspace}
                            mockup={mockup}
                            isFocused={mockup.mockup_id === cursorId}
                            getCommands={getCommands}
                            onTrack={trackCursor}
                            left={GAP_PX + lane * (cardWidth + GAP_PX)}
                            top={start}
                            width={cardWidth}
                            height={cardHeight}
                        />
                    )
                })}
            </div>
        </div>
    )
})

type GridCardProps = Pick<MockupCardProps, "workspace" | "mockup" | "isFocused" | "getCommands"> & {
    onTrack: (event: SyntheticEvent<HTMLDivElement>) => void
    left: number
    top: number
    width: number
    height: number
}

/** A move of the cursor draws only the card it leaves and the one it goes to. */
const GridCard = memo(function GridCard({ onTrack, left, top, width, height, ...card }: GridCardProps) {
    return (
        <MockupCard
            {...card}
            onMouseEnter={onTrack}
            onFocus={onTrack}
            className="absolute top-0"
            style={{ left, width, height, transform: `translateY(${top}px)` }}
        />
    )
})
