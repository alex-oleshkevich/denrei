import { cn } from "@denrei/kit/lib/utils"
import { type NodeProps, NodeResizer, type OnResizeEnd, useViewportStore } from "@xyflow/react"
import { Lock } from "lucide-react"
import { memo, useCallback } from "react"
import { zoomOf } from "../design/editor/FrameOverlay"
import { Anchor } from "./Anchor"
import type { BoardItem } from "./board-data"
import { useBoard, useBoardMarks, useBoardUi } from "./board-ui"
import type { ArrowEndNode, IssueNode, ItemNode } from "./flow-nodes"
import { ImageItem } from "./items/ImageItem"
import { IssueCard } from "./items/IssueCard"
import { FrameItem, InkItem, LinkCard } from "./items/OtherItems"
import { ShapeItem, TextItem } from "./items/ShapeItem"
import { type BoardItemProps, StickyNote } from "./items/StickyNote"
import { ScreenNodeView } from "./ScreenNode"

const MIN_FRAME = { minWidth: 160, minHeight: 96 }
const MIN_ITEM = { minWidth: 64, minHeight: 32 }
/** On a smaller item the handles would leave no place to drag it by. */
const MIN_RESIZABLE_PX = 48

function Resizer({ item: { plan_item_id, kind, w } }: { item: BoardItem }) {
    const board = useBoard()
    const isEditing = useBoardUi((ui) => ui.editingId === plan_item_id)
    const isAlone = useBoardUi((ui) => ui.selectedIds.length === 1)
    const hasRoom = useViewportStore((state) => w * zoomOf(state) >= MIN_RESIZABLE_PX)
    // A finger loses the handle when these change while it drags.
    const resize = useCallback(() => {
        // The least height of an item that grows with its text would keep it from getting smaller.
        if (board.rf.getNode(plan_item_id)?.style?.minHeight) board.rf.updateNode(plan_item_id, { style: {} })
    }, [board, plan_item_id])
    const endResize = useCallback<OnResizeEnd>(
        (_event, { x, y, width: w, height: h }) => board.resize(plan_item_id, { x, y, w, h }),
        [board, plan_item_id],
    )
    if (isEditing || !isAlone || !hasRoom) return null
    return (
        <NodeResizer
            {...(kind === "frame" ? MIN_FRAME : MIN_ITEM)}
            keepAspectRatio={kind === "image"}
            handleClassName="pointer-events-auto! size-2.5! rounded-xs! border! border-focus! bg-panel! after:absolute after:-inset-2 pointer-coarse:size-3.5!"
            lineClassName="pointer-events-auto! border-transparent! after:absolute after:-inset-1"
            onResize={resize}
            onResizeEnd={endResize}
        />
    )
}

function ItemBody({ item, isSelected }: BoardItemProps) {
    const props = { item, isSelected }
    switch (item.kind) {
        case "sticky":
            return <StickyNote {...props} />
        case "shape":
            return <ShapeItem {...props} />
        case "text":
            return <TextItem {...props} />
        case "ink":
            return <InkItem {...props} />
        case "image":
            return <ImageItem {...props} />
        case "card":
            return <LinkCard {...props} />
        case "frame":
            return <Frame {...props} />
        default:
            return null
    }
}

function Frame(props: BoardItemProps) {
    const isDropTarget = useBoardMarks((marks) => marks.dropFrameId === props.item.plan_item_id)
    return <FrameItem {...props} isDropTarget={isDropTarget} />
}

const ItemNodeView = memo(function ItemNodeView({ data: { item }, selected }: NodeProps<ItemNode>) {
    const isLocked = item.body.is_locked === true
    return (
        <>
            <ItemBody item={item} isSelected={selected} />
            {isLocked && (
                <span className="absolute -top-2 -right-2 grid size-5 place-items-center rounded-full bg-popover text-fg-tertiary shadow-card">
                    <Lock aria-label="Locked" className="size-3" />
                </span>
            )}
            {selected && !isLocked && <Resizer item={item} />}
            <Anchor />
        </>
    )
})

const IssueNodeView = memo(function IssueNodeView({ data, selected }: NodeProps<IssueNode>) {
    const { issue, epicTitle, hue } = data
    return (
        <>
            <IssueCard issue={issue} epicTitle={epicTitle} hue={hue} isSelected={selected} />
            <Anchor />
        </>
    )
})

const ArrowEndView = memo(function ArrowEndView({ selected }: NodeProps<ArrowEndNode>) {
    return (
        <>
            <span
                className={cn(
                    "size-3 rounded-full after:absolute after:-inset-2",
                    selected ? "bg-focus" : "bg-transparent hover:bg-focus",
                )}
            />
            <Anchor />
        </>
    )
})

export const nodeTypes = { item: ItemNodeView, issue: IssueNodeView, end: ArrowEndView, screen: ScreenNodeView }
