import { defaultRangeExtractor, type Range } from "@tanstack/react-virtual"
import { type CSSProperties, useCallback, useRef } from "react"

export const stickyStyle: CSSProperties = { zIndex: 20 }

export function useStickyBand(bandIndexes: readonly number[]) {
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
    return { activeBand, rangeExtractor }
}
