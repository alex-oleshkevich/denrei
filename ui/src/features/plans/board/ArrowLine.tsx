import { cn } from "@denrei/kit/lib/utils"
import {
    BaseEdge,
    EdgeLabelRenderer,
    type EdgeProps,
    getBezierPath,
    getSmoothStepPath,
    getStraightPath,
    type InternalNode,
    type Position,
    useInternalNode,
} from "@xyflow/react"
import { memo, type PointerEvent } from "react"
import type { LineStyle, Point } from "./board-data"
import { useBoard, useBoardUi } from "./board-ui"
import { type ArrowEdge, type BoardNode, roomOfNode } from "./flow-nodes"
import { centerOf, facingSides, pointOnSide } from "./geometry"
import { trackArrow } from "./gestures"
import { InlineText } from "./items/InlineText"

/** Closer than this the line is drawn straight, without a tiny step in it. */
const LEVEL_PX = 8
const CORNER_RADIUS = 10
const LINE_WIDTH = 1.5
const SELECTED_LINE_WIDTH = 2.5
const TOUCH_WIDTH = 24
const LABEL_MAX_LENGTH = 120

function linePath(source: InternalNode<BoardNode>, target: InternalNode<BoardNode>, line: LineStyle) {
    const boxes = { from: roomOfNode(source.internals.userNode), to: roomOfNode(target.internals.userNode) }
    const sides = facingSides(boxes.from, boxes.to)
    const from = source.type === "end" ? centerOf(boxes.from) : pointOnSide(boxes.from, sides.from)
    const to = target.type === "end" ? centerOf(boxes.to) : pointOnSide(boxes.to, sides.to)
    const isSideways = sides.from === "left" || sides.from === "right"
    const isLevel = Math.abs(isSideways ? from.y - to.y : from.x - to.x) <= LEVEL_PX
    const points = {
        sourceX: from.x,
        sourceY: from.y,
        targetX: to.x,
        targetY: to.y,
        sourcePosition: sides.from as Position,
        targetPosition: sides.to as Position,
    }
    const [path, x, y] =
        line === "straight" || isLevel
            ? getStraightPath(points)
            : line === "curved"
              ? getBezierPath(points)
              : getSmoothStepPath({ ...points, borderRadius: CORNER_RADIUS })
    return { path, middle: { x, y }, from, to }
}

/** An arrow of the board, or the one that shows which issue blocks which. */
const ArrowLine = memo(function ArrowLine({
    id,
    source,
    target,
    data,
    selected,
    markerStart,
    markerEnd,
}: EdgeProps<ArrowEdge>) {
    const sourceNode = useInternalNode<BoardNode>(source)
    const targetNode = useInternalNode<BoardNode>(target)
    const isEditing = useBoardUi((ui) => ui.editingId === id)
    if (!sourceNode || !targetNode) return null

    const item = data?.item
    const { line = "curved", hue, text = "", is_locked } = item?.body ?? {}
    const { path, middle, from, to } = linePath(sourceNode, targetNode, line)
    const color = hue ? `var(--hue-${hue}-solid)` : "var(--fg-tertiary)"

    return (
        <>
            <BaseEdge
                id={id}
                path={path}
                markerStart={markerStart}
                markerEnd={markerEnd}
                interactionWidth={TOUCH_WIDTH}
                style={{
                    stroke: selected ? "var(--focus)" : color,
                    strokeWidth: selected ? SELECTED_LINE_WIDTH : LINE_WIDTH,
                    strokeDasharray: item ? undefined : "5 4",
                }}
            />
            {item && (text || isEditing || selected) && (
                <EdgeLabelRenderer>
                    {(text || isEditing) && (
                        <div
                            className="nodrag nopan absolute max-w-48 rounded-sm bg-panel px-1.5 text-center text-fg-secondary text-meta"
                            style={{
                                transform: `translate(-50%, -50%) translate(${middle.x}px, ${middle.y}px)`,
                                zIndex: item.z,
                            }}
                        >
                            <InlineText
                                id={id}
                                text={text}
                                label="Text of the arrow"
                                placeholder="Label"
                                maxLength={LABEL_MAX_LENGTH}
                                className="min-w-12 text-center"
                            />
                        </div>
                    )}
                    {selected && !is_locked && (
                        <>
                            {item.from_id && <ArrowGrip id={id} end="from" at={from} other={{ at: to, id: target }} />}
                            {item.to_id && <ArrowGrip id={id} end="to" at={to} other={{ at: from, id: source }} />}
                        </>
                    )}
                </EdgeLabelRenderer>
            )}
        </>
    )
})

type ArrowGripProps = { id: string; end: "from" | "to"; at: Point; other: { at: Point; id: string } }

/** Drag it to tie the arrow to another item, or to let it go. */
function ArrowGrip({ id, end, at, other }: ArrowGripProps) {
    const board = useBoard()
    return (
        <span
            aria-hidden
            onPointerDown={(event: PointerEvent) => {
                event.stopPropagation()
                trackArrow(board, event, { from: other.at, ownId: other.id }, (target) =>
                    board.moveArrowEnd(id, end, target),
                )
            }}
            className={cn(
                "nodrag nopan pointer-events-auto absolute z-1000 size-3 cursor-crosshair touch-none rounded-full border-2 border-focus bg-panel",
                "after:absolute after:-inset-2",
            )}
            style={{ transform: `translate(-50%, -50%) translate(${at.x}px, ${at.y}px)` }}
        />
    )
}

export const edgeTypes = { arrow: ArrowLine }
