import { cn } from "@denrei/kit/lib/utils"
import { useKeyPress, ViewportPortal } from "@xyflow/react"
import { type PointerEvent, type RefObject, useEffect, useRef, useState } from "react"
import type { BoardTool } from "@/commands/plan-board-commands"
import type { Board } from "./board"
import type { BoardItem, Point } from "./board-data"
import { type ArrowEnd, boxForTool, isItemTool, newItem, removeItems, topOf } from "./board-edits"
import { useBoard, useBoardUi } from "./board-ui"
import { type Box, boundsOf, centerOf, inkPath, readableSize, touchesInk } from "./geometry"
import { panByTouch, trackArrow, trackOnBoard } from "./gestures"
import { hueStyle } from "./items/item-style"

/** Points of a drawing that are closer than this say nothing new. */
const MIN_POINT_GAP = 3
/** The server refuses a longer drawing. */
const MAX_POINTS = 3000
const ERASER_REACH = 12
const RIGHT_BUTTON = 2

type Sketch = { points: readonly Point[] } | { box: Box } | { erased: readonly string[] }

function inkItem(board: Board, points: readonly Point[]): BoardItem {
    const { penWidth: pen_width, lastHues } = board.ui.get()
    const area = boundsOf(points.map((point) => ({ ...point, w: 1, h: 1 })))
    const own = points.map(({ x, y }) => ({ x: Math.round(x - area.x), y: Math.round(y - area.y) }))
    const body = { points: own, drawn: { w: area.w, h: area.h }, pen_width, hue: lastHues.ink }
    return newItem("ink", body, area, topOf(board.items()))
}

/** Lies over the board while a tool is picked, so a press draws in place of moving what is there. */
export function ToolLayer() {
    const pickedTool = useBoardUi((ui) => ui.tool)
    const tool = useKeyPress("Space") ? "hand" : pickedTool
    return (
        // It stays: an element that comes between others makes the browser style the whole board again.
        <div className="contents">
            {tool === "hand" && <PanLayer />}
            {tool !== "select" && tool !== "hand" && <DrawingLayer tool={tool} />}
        </div>
    )
}

/** React listens to the wheel passively, and the browser would zoom the page. */
function useWheelOnBoard(layer: RefObject<HTMLDivElement | null>) {
    const { root } = useBoard()
    useEffect(() => {
        const element = layer.current
        const passOn = (event: WheelEvent) => {
            event.preventDefault()
            root.current?.querySelector(".react-flow__pane")?.dispatchEvent(new WheelEvent("wheel", event))
        }
        element?.addEventListener("wheel", passOn, { passive: false })
        return () => element?.removeEventListener("wheel", passOn)
    }, [layer, root])
}

/** A press anywhere moves the board, like the middle button with every other tool. */
function PanLayer() {
    const { root } = useBoard()
    const layer = useRef<HTMLDivElement>(null)
    useWheelOnBoard(layer)

    return (
        <div
            ref={layer}
            onPointerDown={({ pointerType, button, clientX, clientY }) => {
                if (pointerType === "touch" || button === RIGHT_BUTTON) return
                const press = new window.MouseEvent("mousedown", { view: window, button: 1, clientX, clientY })
                root.current?.querySelector(".react-flow__renderer")?.dispatchEvent(press)
            }}
            onTouchStart={(event) => panByTouch(root.current?.querySelector(".react-flow__renderer"), event)}
            className="absolute inset-0 z-4 cursor-grab touch-none active:cursor-grabbing"
        />
    )
}

function DrawingLayer({ tool }: { tool: BoardTool }) {
    const board = useBoard()
    const [sketch, setSketch] = useState<Sketch>()
    const layer = useRef<HTMLDivElement>(null)

    useWheelOnBoard(layer)

    const finish = (event: globalThis.PointerEvent) => {
        setSketch(undefined)
        // With Shift the tool stays for the next one.
        if (!event.shiftKey) board.ui.set({ tool: "select" })
    }
    const cancel = () => setSketch(undefined)

    const draw = (event: PointerEvent, first: Point) => {
        let points = [first]
        setSketch({ points })
        trackOnBoard(board, event, {
            onMove: (at) => {
                if (points.length === MAX_POINTS) return
                const last = points.at(-1) ?? first
                if (Math.hypot(at.x - last.x, at.y - last.y) * board.rf.getZoom() < MIN_POINT_GAP) return
                points = [...points, at]
                setSketch({ points })
            },
            onEnd: () => {
                setSketch(undefined)
                void board.add([inkItem(board, points)], { select: [] })
            },
            onCancel: cancel,
        })
    }

    const erase = (event: PointerEvent, first: Point) => {
        const erased = new Set<string>()
        const touch = (at: Point) => {
            const reach = ERASER_REACH / board.rf.getZoom()
            for (const item of board.items())
                if (item.kind === "ink" && !item.body.is_locked && touchesInk(item, at, reach))
                    erased.add(item.plan_item_id)
            setSketch({ erased: [...erased] })
        }
        touch(first)
        trackOnBoard(board, event, {
            onMove: touch,
            onEnd: () => {
                setSketch(undefined)
                if (erased.size > 0) void board.edit(removeItems(board.items(), erased))
            },
            onCancel: cancel,
        })
    }

    const drawArrow = (event: PointerEvent, first: Point) => {
        const id = board.endAt(first)
        const box = id && board.boxOf(id)
        const from: ArrowEnd = id ? { id } : { at: first }
        trackArrow(board, event, { from: box ? centerOf(box) : first, ownId: id }, (target) => {
            board.ui.set({ tool: "select" })
            board.connect(from, target)
        })
    }

    const place = (event: PointerEvent, first: Point) => {
        // An issue card has one size, so only its center counts.
        const sized = isItemTool(tool) ? tool : undefined
        const size = readableSize(board.rf.getZoom())
        trackOnBoard(board, event, {
            onMove: (at) => sized && setSketch({ box: boxForTool(sized, size, first, at, true) }),
            onEnd: (at, isDrag, end) => {
                finish(end)
                board.placeTool(tool, boxForTool(sized ?? "sticky", size, first, at, isDrag && !!sized), isDrag)
            },
            onCancel: cancel,
        })
    }

    const onPointerDown = (event: PointerEvent) => {
        if (event.button !== 0 || !event.isPrimary) return
        event.preventDefault()
        board.root.current?.focus({ preventScroll: true })
        const first = board.rf.screenToFlowPosition({ x: event.clientX, y: event.clientY }, { snapToGrid: false })
        const start = { pen: draw, eraser: erase, arrow: drawArrow }[tool as string] ?? place
        start(event, first)
    }

    return (
        <>
            <div
                ref={layer}
                onPointerDown={onPointerDown}
                // The layer goes away before the finger lifts, and the menu would take that for a long press.
                onTouchStart={(event) => event.stopPropagation()}
                className={cn("absolute inset-0 z-4 touch-none", tool === "text" ? "cursor-text" : "cursor-crosshair")}
            />
            {sketch && <SketchView sketch={sketch} tool={tool} />}
        </>
    )
}

function SketchView({ sketch, tool }: { sketch: Sketch; tool: BoardTool }) {
    const board = useBoard()
    const penWidth = useBoardUi((ui) => ui.penWidth)
    const hue = useBoardUi((ui) => ui.lastHues.ink)
    if ("box" in sketch) {
        const { x, y, w, h } = sketch.box
        return (
            <ViewportPortal>
                <span
                    aria-hidden
                    className={cn("absolute border border-focus bg-focus/10", tool === "ellipse" && "rounded-full")}
                    style={{ transform: `translate(${x}px, ${y}px)`, width: w, height: h }}
                />
            </ViewportPortal>
        )
    }
    if ("erased" in sketch)
        return (
            <ViewportPortal>
                {sketch.erased.flatMap((id) => {
                    const box = board.boxOf(id)
                    return box ? (
                        <span
                            key={id}
                            aria-hidden
                            className="absolute rounded-xs bg-panel/70"
                            style={{ transform: `translate(${box.x}px, ${box.y}px)`, width: box.w, height: box.h }}
                        />
                    ) : (
                        []
                    )
                })}
            </ViewportPortal>
        )
    return (
        <ViewportPortal>
            <svg
                aria-hidden
                className={cn(
                    "absolute size-px overflow-visible fill-none",
                    hue ? "stroke-(--item-hue)" : "stroke-fg-primary",
                )}
                style={hueStyle(hue)}
            >
                <path d={inkPath(sketch.points)} strokeWidth={penWidth} strokeLinecap="round" strokeLinejoin="round" />
            </svg>
        </ViewportPortal>
    )
}
