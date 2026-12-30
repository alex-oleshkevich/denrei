import type { TouchEvent } from "react"
import { trackPointer } from "../design/editor/track-pointer"
import type { Board } from "./board"
import type { Point } from "./board-data"
import type { ArrowEnd } from "./board-edits"

type Press = { clientX: number; clientY: number }

type BoardGesture = {
    onMove: (at: Point) => void
    /** `isDrag` is false for a plain click or tap. */
    onEnd: (at: Point, isDrag: boolean, event: PointerEvent) => void
    onCancel: () => void
}

/** Follows a press with places on the board. */
export function trackOnBoard({ rf }: Board, start: Press, { onMove, onEnd, onCancel }: BoardGesture) {
    const placeOf = (at: Point) => rf.screenToFlowPosition(at, { snapToGrid: false })
    trackPointer(start, {
        onMove: (at) => onMove(placeOf(at)),
        onEnd: (at, isDrag, event) => onEnd(placeOf(at), isDrag, event),
        onCancel,
    })
}

/** Draws an arrow from `from` to the pointer and hands over the item, or the place, where the press ends. */
export function trackArrow(
    board: Board,
    start: Press,
    { from, ownId }: { from: Point; ownId?: string },
    onDraw: (target: ArrowEnd) => void,
) {
    const clear = () => board.marks.set({ link: undefined })
    trackOnBoard(board, start, {
        onMove: (at) => board.marks.set({ link: { from, to: at, overId: board.endAt(at, ownId) } }),
        onEnd: (at, isDrag) => {
            clear()
            const id = board.endAt(at, ownId)
            if (isDrag) onDraw(id ? { id } : { at })
        },
        onCancel: clear,
    })
}

/** Ends a drag that a finger began, while the finger still rests on the screen. */
export function cancelTouch(touch: Touch) {
    touch.target.dispatchEvent(new window.TouchEvent("touchcancel", { bubbles: true, changedTouches: [touch] }))
}

/** Starts a pan, or a pinch with two fingers, with a touch that something on the board took. */
export function panByTouch(renderer: Element | null | undefined, event: TouchEvent) {
    // The menu would take a pan for a long press: it does not see the finger move.
    event.stopPropagation()
    const { touches, targetTouches, changedTouches } = event.nativeEvent
    renderer?.dispatchEvent(
        new window.TouchEvent("touchstart", {
            cancelable: true,
            touches: [...touches],
            targetTouches: [...targetTouches],
            changedTouches: [...changedTouches],
        }),
    )
}
