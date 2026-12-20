import { defaultRangeExtractor, type Range, type Virtualizer } from "@tanstack/react-virtual"
import { type CSSProperties, useCallback } from "react"

// Each band sits in a box as tall as its group, so it stays stuck to the top until its group scrolls away.
export function useStickyBand(bandIndexes: readonly number[]) {
    const rangeExtractor = useCallback(
        (range: Range) => {
            const activeBand = bandIndexes.findLast((index) => range.startIndex >= index)
            const indexes = defaultRangeExtractor(range)
            if (activeBand === undefined || indexes.includes(activeBand)) return indexes
            return [activeBand, ...indexes]
        },
        [bandIndexes],
    )

    const groupStyle = (
        virtualizer: Virtualizer<HTMLDivElement, Element>,
        bandIndex: number,
        top: number,
    ): CSSProperties => {
        const nextBand = bandIndexes[bandIndexes.indexOf(bandIndex) + 1]
        const bottom =
            nextBand === undefined
                ? virtualizer.getTotalSize()
                : (virtualizer.measurementsCache[nextBand]?.start ?? top)
        return {
            position: "absolute",
            top,
            left: 0,
            width: "100%",
            height: bottom - top,
            zIndex: 10,
            pointerEvents: "none",
        }
    }

    return { rangeExtractor, groupStyle }
}
