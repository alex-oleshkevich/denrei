import { getViewportForBounds, type ReactFlowInstance, type Viewport } from "@xyflow/react"
import type { RefObject } from "react"
import type { Point, TextSize } from "./board-data"
import type { BoardUi } from "./board-ui"
import { type ArrowEdge, type BoardNode, boxOfNode, itemIdOf, mergeNodes, roomOfNode } from "./flow-nodes"
import { type Box, boundsOf, centerOf, inReadingOrder, snap, TEXT_SCALE } from "./geometry"

export const MIN_ZOOM = 0.02
const VIEW_MS = 150
/** Leaves room for the tools and the zoom buttons. */
const FIT_PADDING = { top: 40, right: 40, bottom: 64, left: 80 }
const NARROW_PADDING = 24
const NARROW_WIDTH = 576
/** A whole board that is smaller than this cannot be read, so it opens at its top left. */
const READABLE_ZOOM = 0.5
const START_ZOOM = 0.7
const EMPTY_VIEW = { x: 0, y: 0, zoom: 1 }
const REVEAL_EDGE_PX = 64
/** The panel and the space beside it. */
const PANEL_ROOM = 268
/** On a narrow board the panel covers this much of the height, as in `BoardPanels`. */
const NARROW_PANEL_SHARE = 0.46

// Outside the pane, so a person comes back from another tab to the same place.
const viewports = new Map<string, Viewport>()

const viewMs = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : VIEW_MS)

/** The part of the board that is on the screen. */
export function createBoardView(
    /** Names the open page. */
    keyOf: () => string,
    rf: ReactFlowInstance<BoardNode, ArrowEdge>,
    root: RefObject<HTMLElement | null>,
    ui: BoardUi,
) {
    let beforeTwin: Viewport | undefined
    let nextFit: { ids?: readonly string[] } | undefined
    const boxOf = (id: string) => {
        const node = rf.getNode(id)
        return node && boxOfNode(node)
    }
    const isNarrow = () => (root.current?.clientWidth ?? 0) < NARROW_WIDTH
    /** What a person sees of the board, beside the open panel. */
    const roomInView = () => {
        const { clientWidth: w = 0, clientHeight: h = 0 } = root.current ?? {}
        if (!ui.get().isPanelOpen) return { w, h }
        return isNarrow() ? { w, h: h * (1 - NARROW_PANEL_SHARE) } : { w: w - PANEL_ROOM, h }
    }
    const viewOf = (nodes: readonly BoardNode[]): Viewport => {
        const { x, y, w, h } = boundsOf(nodes.map(roomOfNode))
        const room = roomInView()
        const padding = isNarrow() ? NARROW_PADDING : FIT_PADDING
        return getViewportForBounds({ x, y, width: w, height: h }, room.w, room.h, MIN_ZOOM, 1, padding)
    }

    const isAnySeen = (boxes: readonly Box[], { x, y, zoom }: Viewport) => {
        const room = roomInView()
        return boxes.some(
            (box) =>
                box.x * zoom + x < room.w &&
                (box.x + box.w) * zoom + x > 0 &&
                box.y * zoom + y < room.h &&
                (box.y + box.h) * zoom + y > 0,
        )
    }

    const centerOn = (box: Box, zoom: number) => {
        const { x, y } = centerOf(box)
        const room = roomInView()
        void rf.setViewport({ x: room.w / 2 - x * zoom, y: room.h / 2 - y * zoom, zoom }, { duration: viewMs() })
    }

    /** Moves the view only as far as it takes to see the whole box. */
    const revealBox = (box: Box) => {
        const size = roomInView()
        const { x, y, zoom } = rf.getViewport()
        const shiftInto = (start: number, length: number, room: number) =>
            start < REVEAL_EDGE_PX
                ? REVEAL_EDGE_PX - start
                : Math.min(0, Math.max(room - REVEAL_EDGE_PX - start - length, REVEAL_EDGE_PX - start))
        const dx = shiftInto(box.x * zoom + x, box.w * zoom, size.w)
        const dy = shiftInto(box.y * zoom + y, box.h * zoom, size.h)
        if (dx || dy) void rf.setViewport({ x: x + dx, y: y + dy, zoom }, { duration: viewMs() })
    }
    const reveal = (id: string) => {
        const box = boxOf(id)
        if (box) revealBox(box)
    }
    /** Comes closer when a text there would be too small to read. */
    const revealReadable = (box: Box, size: TextSize = "medium") => {
        if (rf.getZoom() * TEXT_SCALE[size] >= READABLE_ZOOM) return revealBox(box)
        centerOn(box, START_ZOOM / TEXT_SCALE[size])
    }

    const fit = (ids?: readonly string[], nodes = rf.getNodes()) => {
        const shown = nodes.filter(({ id }) => !ids || ids.includes(itemIdOf(id)))
        if (shown.length > 0) void rf.setViewport(viewOf(shown), { duration: viewMs() })
    }

    return {
        boxOf,
        reveal,
        revealBox,
        revealReadable,
        viewCenter: (): Point => {
            const { left, top } = root.current?.getBoundingClientRect() ?? new DOMRect()
            const { w, h } = roomInView()
            const at = rf.screenToFlowPosition({ x: left + w / 2, y: top + h / 2 }, { snapToGrid: false })
            return { x: snap(at.x), y: snap(at.y) }
        },
        fit: (ids?: readonly string[]) => fit(ids),
        /** Fits what the change that comes next draws. */
        fitNext: (ids?: readonly string[]) => {
            nextFit = { ids }
        },
        fitDrawn: (nodes: BoardNode[]) => {
            if (nextFit) fit(nextFit.ids, mergeNodes(nodes, rf.getNodes()))
            nextFit = undefined
        },
        fitBox: ({ x, y, w, h }: Box) =>
            void rf.fitBounds({ x, y, width: w, height: h }, { padding: 1, duration: viewMs() }),
        /** Goes there only when a person sees none of it. */
        bringIntoView: (boxes: readonly Box[]) => {
            const viewport = rf.getViewport()
            if (boxes.length > 0 && !isAnySeen(boxes, viewport)) centerOn(boundsOf(boxes), viewport.zoom)
        },
        /** Shows one screen alone, and later goes back to where the person was. */
        showTwin: (twinId: string) => {
            beforeTwin ??= rf.getViewport()
            ui.set({ twinId })
        },
        endTwin: () => {
            if (!beforeTwin) return
            void rf.setViewport(beforeTwin)
            beforeTwin = undefined
            ui.set({ twinId: undefined })
        },
        isNarrow,
        roomInView,
        zoomIn: () => void rf.zoomIn({ duration: viewMs() }),
        zoomOut: () => void rf.zoomOut({ duration: viewMs() }),
        zoomReset: () => void rf.zoomTo(1, { duration: viewMs() }),
        showAll: (nodes: readonly BoardNode[]) => void rf.setViewport(viewOf(nodes)),
        /** Opens where the person left the board while something is still there, or on all of it. */
        showStart: (nodes: readonly BoardNode[]) => {
            if (nodes.length === 0) return void rf.setViewport(EMPTY_VIEW)
            const left = viewports.get(keyOf())
            const boxes = nodes.map(roomOfNode)
            if (left && isAnySeen(boxes, left)) return void rf.setViewport(left)
            const whole = viewOf(nodes)
            if (whole.zoom >= READABLE_ZOOM) return void rf.setViewport(whole)
            const edge = isNarrow() ? NARROW_PADDING : FIT_PADDING.left
            const startAt = ({ x, y }: Point) => ({
                x: edge - x * START_ZOOM,
                y: FIT_PADDING.top - y * START_ZOOM,
                zoom: START_ZOOM,
            })
            const corner = startAt(boundsOf(boxes))
            const [first = EMPTY_VIEW] = inReadingOrder(boxes, (box) => box)
            void rf.setViewport(isAnySeen(boxes, corner) ? corner : startAt(first))
        },
        rememberViewport: () => viewports.set(keyOf(), beforeTwin ?? rf.getViewport()),
    }
}
