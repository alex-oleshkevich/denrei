import { cn } from "@denrei/kit/lib/utils"
import { useInternalNode, useViewportStore, ViewportPortal } from "@xyflow/react"
import { Plus } from "lucide-react"
import type { CSSProperties } from "react"
import { useEditorState } from "../design/editor/editor-state"
import { zoomOf } from "../design/editor/FrameOverlay"
import type { BoardItemKind } from "./board-data"
import { useBoard, useBoardMarks, useBoardUi } from "./board-ui"
import { type BoardNode, boxOfNode } from "./flow-nodes"
import type { Box } from "./geometry"
import { boxBetween, centerOf } from "./geometry"
import { trackArrow } from "./gestures"
import type { IssueColumn } from "./layout"

const at = ({ x, y }: { x: number; y: number }) => ({ transform: `translate(${x}px, ${y}px)` })

/** The lines a dragged item snaps to, and the arrow that is being drawn. */
export function DragMarks() {
    const board = useBoard()
    const guides = useBoardMarks((marks) => marks.guides)
    const link = useBoardMarks((marks) => marks.link)
    const over = link?.overId && board.boxOf(link.overId)
    return (
        <ViewportPortal>
            {guides.map(({ from, to }) => {
                const { x, y, w, h } = boxBetween(from, to)
                return (
                    <span
                        key={`${x},${y},${w},${h}`}
                        aria-hidden
                        className="pointer-events-none absolute z-10 bg-brand"
                        style={{ ...at({ x, y }), width: Math.max(w, 1), height: Math.max(h, 1) }}
                    />
                )
            })}
            {over && (
                <span
                    aria-hidden
                    className="pointer-events-none absolute z-10 rounded-lg ring-2 ring-focus"
                    style={{ ...at(over), width: over.w, height: over.h }}
                />
            )}
            {link && (
                <svg aria-hidden className="pointer-events-none absolute z-10 size-px overflow-visible stroke-focus">
                    <line x1={link.from.x} y1={link.from.y} x2={link.to.x} y2={link.to.y} strokeWidth={2} />
                </svg>
            )}
        </ViewportPortal>
    )
}

export type ColumnHeadsProps = { columns: readonly IssueColumn[] }

/** Over the issues that nobody has moved yet: what can start now, and what comes after it. */
export function ColumnHeads({ columns }: ColumnHeadsProps) {
    return (
        <ViewportPortal>
            {columns.map(({ title, x, y }) => (
                <h3
                    key={title}
                    className="pointer-events-none absolute whitespace-nowrap font-medium text-fg-secondary text-ui"
                    style={at({ x, y })}
                >
                    {title}
                </h3>
            ))}
        </ViewportPortal>
    )
}

const PLUS_GAP = 14
/** Below this zoom the touch area gets smaller with the board, so it does not cover the next items. */
const MIN_TOUCH_ZOOM = 0.5
const STEP_KINDS: readonly BoardItemKind[] = ["sticky", "shape", "screen"]

/** Beside a selected step: a click adds the next one, a drag draws an arrow. */
export function AddStepButtons() {
    const id = useBoardUi((ui) => (ui.selectedIds.length === 1 ? ui.selectedIds[0] : undefined))
    const isHidden = useBoardUi(
        (ui) => ui.isDragging || ui.editingId !== undefined || ui.tool !== "select" || ui.twinId !== undefined,
    )
    const hasPart = useEditorState(({ selected }) => selected?.part_id != null)
    const node = useInternalNode<BoardNode>(id ?? "")?.internals.userNode
    if (!node || isHidden || hasPart || node.type === "end") return null
    const { item } = node.type === "issue" ? {} : node.data
    if (item && (item.body.is_locked || !STEP_KINDS.includes(item.kind))) return null

    const box = boxOfNode(node)
    return (
        <ViewportPortal>
            <PlusButton id={node.id} box={box} side="right" isStep={item !== undefined} />
            {item && <PlusButton id={node.id} box={box} side="bottom" isStep />}
        </ViewportPortal>
    )
}

type PlusButtonProps = { id: string; box: Box; side: "right" | "bottom"; isStep: boolean }

function PlusButton({ id, box, side, isStep }: PlusButtonProps) {
    const board = useBoard()
    const zoom = useViewportStore((state) => Math.max(zoomOf(state), MIN_TOUCH_ZOOM))
    const isRight = side === "right"
    const label = !isStep ? "Drag to the issue that has to wait" : isRight ? "Add step to the right" : "Add step below"
    const spot = isRight
        ? { x: box.x + box.w + PLUS_GAP, y: box.y + box.h / 2 }
        : { x: box.x + box.w / 2, y: box.y + box.h + PLUS_GAP }
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            tabIndex={isStep ? 0 : -1}
            onPointerDown={(event) =>
                trackArrow(board, event, { from: centerOf(box), ownId: id }, (target) => {
                    if ("id" in target) board.connect({ id }, target)
                    else if (isStep) board.addConnectedStep(id, side)
                })
            }
            onClick={() => isStep && board.addConnectedStep(id, side)}
            className={cn(
                "press-shrink max-md:before:hidden nodrag nopan pointer-events-auto absolute z-10 grid size-5 cursor-pointer touch-none place-items-center rounded-full bg-brand text-on-solid shadow-card outline-none",
                "-translate-1/2 after:absolute after:-inset-1.5 hover:brightness-110 focus-visible:ring-2 focus-visible:ring-focus",
                // Away from the item, so that its edge can still be dragged.
                "pointer-coarse:after:inset-auto pointer-coarse:after:size-[calc(var(--spacing-touch)/var(--zoom))]",
                isRight
                    ? "after:left-0 pointer-coarse:after:top-1/2 pointer-coarse:after:-left-1 pointer-coarse:after:-translate-y-1/2"
                    : "after:top-0 pointer-coarse:after:-top-1 pointer-coarse:after:left-1/2 pointer-coarse:after:-translate-x-1/2",
            )}
            style={{ left: spot.x, top: spot.y, "--zoom": zoom } as CSSProperties}
        >
            <Plus aria-hidden className="size-3.5" />
        </button>
    )
}
