import { type Hue, hueFor } from "@denrei/kit/components/app/initial-mark"
import { type Edge, MarkerType, type Node } from "@xyflow/react"
import { type BoardTool, boardToolTitles } from "@/commands/plan-board-commands"
import { DEVICE_SIZE, type Mockup } from "../design/design-types"
import type { PlanEpic, PlanIssue, PlanView } from "../plans-data"
import type { BoardItem, Point } from "./board-data"
import { blockerArrowId, heldFrames } from "./board-edits"
import { sizeOfScreen } from "./board-items"
import { type Box, CARD_SIZE, centerOf, roomOf } from "./geometry"
import type { IssuePlaces } from "./layout"

const FRAME_LAYER = -1000
const MARKER_SIZE = 16
export const ARROW_END_SIZE = 12
const LABEL_LENGTH = 60
const TWIN_WIDTHS = [DEVICE_SIZE.phone.width, DEVICE_SIZE.desktop.width]
/** Between the phone and the desktop of one screen. */
export const TWIN_GAP = 32
/** What a person drags a screen by. */
export const SCREEN_GRIP = "screen-grip"

export type ItemNode = Node<{ item: BoardItem }, "item">
/** `x` and `y` are where the card belongs, also while a person drags it. */
export type IssueNode = Node<Point & { issue: PlanIssue; epicTitle: string; hue: Hue }, "issue">
/** The end of an arrow that is not tied to an item. */
export type ArrowEndNode = Node<{ item: BoardItem; end: "from" | "to" }, "end">
/** A live screen, or an open component. `widths` has one width, or two side by side. */
export type ScreenNodeType = Node<{ item: BoardItem; mockup: Mockup; widths: readonly number[] }, "screen">
export type BoardNode = ItemNode | IssueNode | ArrowEndNode | ScreenNodeType
export type ArrowEdge = Edge<{ item?: BoardItem }, "arrow">

const KIND_LABELS = { arrow: "Arrow", ink: "Drawing", image: "Image", card: "Card", screen: "Screen" } as const

export function kindLabel({ kind, body }: BoardItem): string {
    if (kind === "shape") return boardToolTitles[body.shape ?? "box"]
    return kind in KIND_LABELS ? KIND_LABELS[kind as keyof typeof KIND_LABELS] : boardToolTitles[kind as BoardTool]
}

/** A few words that tell this item from the others. */
export function labelOf(item: BoardItem): string {
    const text = (item.body.target?.title ?? item.body.text ?? "").replaceAll("\n", " ").trim()
    if (!text) return kindLabel(item)
    return text.length > LABEL_LENGTH ? `${text.slice(0, LABEL_LENGTH).trimEnd()}…` : text
}

export const nameOfScreen = ({ key, name }: Mockup) => (key ? `${key} ${name}` : name)

const endId = (item: BoardItem, end: "from" | "to") => `${item.plan_item_id}/${end}`

/** An arrow end stands for its arrow. */
export const itemIdOf = (nodeId: string) => nodeId.split("/")[0] ?? nodeId

const epicHue = ({ plan_item_id, epic }: PlanEpic) => epic?.hue ?? hueFor(plan_item_id)

function screenNode(item: BoardItem, mockup: Mockup, isTwin: boolean): ScreenNodeType {
    const { w, h } = sizeOfScreen(mockup)
    const widths = isTwin ? TWIN_WIDTHS : [w]
    return {
        id: item.plan_item_id,
        type: "screen",
        position: { x: item.x, y: item.y },
        data: { item, mockup, widths },
        width: widths.reduce((sum, width) => sum + width, (widths.length - 1) * TWIN_GAP),
        initialHeight: h,
        dragHandle: `.${SCREEN_GRIP}`,
        zIndex: item.z,
        draggable: item.body.is_locked ? false : undefined,
        ariaLabel: `${mockup.key ? "Screen" : "Component"}: ${nameOfScreen(mockup)}${item.body.is_locked ? ", locked" : ""}`,
    }
}

function nodesOfItem(item: BoardItem, isHeld: boolean): BoardNode[] {
    const { plan_item_id: id, kind, body, x, y, w, h, z } = item
    if (kind === "issue" || kind === "screen") return []
    if (kind === "arrow")
        return (["from", "to"] as const)
            .filter((end) => !item[`${end}_id`])
            .map((end) => {
                const at = end === "from" ? { x, y } : { x: x + w, y: y + h }
                const middle = ARROW_END_SIZE / 2
                return {
                    id: endId(item, end),
                    type: "end",
                    position: { x: at.x - middle, y: at.y - middle },
                    data: { item, end },
                    width: ARROW_END_SIZE,
                    height: ARROW_END_SIZE,
                    zIndex: z,
                    draggable: body.is_locked ? false : undefined,
                    ariaLabel: `${end === "from" ? "Start" : "End"} of arrow`,
                }
            })

    const isFixed = kind === "ink" || kind === "image" || kind === "frame"
    return [
        {
            id,
            type: "item",
            position: { x, y },
            data: { item },
            className: "flex",
            width: w,
            // Known before the browser measures it, so a new item can take the focus at once.
            initialHeight: h,
            ...(isFixed ? { height: h } : { style: { minHeight: h } }),
            // What is in a frame stays reachable: only the head and the border of the frame take the pointer.
            ...(kind === "frame" && { style: { pointerEvents: "none" }, dragHandle: ".frame-grip" }),
            zIndex: kind === "frame" ? FRAME_LAYER + z : z,
            draggable: body.is_locked || isHeld ? false : undefined,
            ariaLabel: `${kindLabel(item)}: ${labelOf(item)}${body.is_locked ? ", locked" : ""}`,
        },
    ]
}

export type ShownBoard = {
    plan: PlanView
    items: readonly BoardItem[]
    mockups: readonly Mockup[]
    showsBlockers: boolean
    /** The screen that is shown alone. */
    twinId?: string
}

export function buildNodes({ plan, items, mockups, twinId }: ShownBoard, places: IssuePlaces): BoardNode[] {
    const { issues, epics } = plan
    const mockupOf = new Map(mockups.map((mockup) => [mockup.mockup_id, mockup]))
    const screens = items.flatMap((item) => {
        const mockup = item.kind === "screen" && mockupOf.get(item.mockup_id ?? "")
        return mockup ? [screenNode(item, mockup, item.mockup_id === twinId)] : []
    })
    if (twinId) return screens.filter(({ data }) => data.item.mockup_id === twinId)

    const placed = new Map(items.map((item) => [item.plan_item_id, item]))
    const epicOf = new Map(epics.map((epic) => [epic.plan_item_id, epic]))
    const issueNodes = issues.flatMap((issue): IssueNode[] => {
        const epic = epicOf.get(issue.epic_item_id)
        const at: Point | undefined = placed.get(issue.plan_item_id) ?? places.places.get(issue.plan_item_id)
        if (!epic || !at) return []
        return [
            {
                id: issue.plan_item_id,
                type: "issue",
                position: { x: at.x, y: at.y },
                data: { x: at.x, y: at.y, issue, epicTitle: epic.title, hue: epicHue(epic) },
                className: "flex",
                width: CARD_SIZE.w,
                initialHeight: CARD_SIZE.h,
                style: { minHeight: CARD_SIZE.h },
                ariaLabel: `${issue.issue ? "Issue" : "Draft issue"}: ${issue.title}${issue.is_later ? ", later" : ""}`,
            },
        ]
    })
    const held = heldFrames(items)
    return [...items.flatMap((item) => nodesOfItem(item, held.has(item.plan_item_id))), ...screens, ...issueNodes]
}

const isSameData = (a: BoardNode["data"], b: BoardNode["data"]) =>
    Object.entries(a).every(
        ([name, value]) => name === "widths" || Object.is(value, (b as Record<string, unknown>)[name]),
    )

/**
 * Nodes that did not change stay the same objects, so they do not render again. One that a person moves or resizes, or
 * that is in `moving`, keeps the place and the size that are not saved yet.
 */
export function mergeNodes(
    built: BoardNode[],
    shown: BoardNode[],
    select?: ReadonlySet<string>,
    moving?: ReadonlySet<string>,
): BoardNode[] {
    const known = new Map(shown.map((node) => [node.id, node]))
    return built.map((next) => {
        const old = known.get(next.id)
        const isHeld = old && (old.dragging || old.resizing || moving?.has(old.id))
        const node = isHeld
            ? { ...next, position: old.position, width: old.width, height: old.height, style: old.style }
            : next
        const selected = select ? select.has(itemIdOf(node.id)) : (old?.selected ?? false)
        if (!old) return selected ? { ...next, selected } : next

        const isSame =
            isSameData(node.data, old.data) &&
            node.position.x === old.position.x &&
            node.position.y === old.position.y &&
            node.width === old.width &&
            node.height === old.height &&
            node.draggable === old.draggable &&
            selected === (old.selected ?? false)
        return isSame
            ? old
            : ({
                  ...node,
                  selected,
                  measured: old.measured,
                  dragging: old.dragging,
                  resizing: old.resizing,
              } as BoardNode)
    })
}

const marker = (color: string) => ({ type: MarkerType.ArrowClosed, width: MARKER_SIZE, height: MARKER_SIZE, color })

export function buildEdges({ plan: { issues }, items, showsBlockers, twinId }: ShownBoard): ArrowEdge[] {
    if (twinId) return []
    const arrows = items
        .filter(({ kind }) => kind === "arrow")
        .map((item): ArrowEdge => {
            const { plan_item_id: id, body, from_id, to_id, z } = item
            const head = marker(body.hue ? `var(--hue-${body.hue}-solid)` : "var(--fg-tertiary)")
            return {
                id,
                type: "arrow",
                source: from_id ?? endId(item, "from"),
                target: to_id ?? endId(item, "to"),
                data: { item },
                markerEnd: body.heads === "none" ? undefined : head,
                markerStart: body.heads === "both" ? { ...head, orient: "auto-start-reverse" } : undefined,
                zIndex: z,
                ariaLabel: body.text ? `Arrow: ${body.text}` : "Arrow",
            }
        })
    if (!showsBlockers) return arrows

    const issueOf = new Map(issues.map((issue) => [issue.plan_item_id, issue]))
    const blockers = issues.flatMap(({ plan_item_id: to, title, blocked_by, issue }) =>
        blocked_by.flatMap((id): ArrowEdge[] => {
            const from = issueOf.get(id)
            if (!from) return []
            // Between two created issues it is their real relation, which changes on the issues.
            const canEdit = !issue || !from.issue
            return [
                {
                    id: blockerArrowId(id, to),
                    type: "arrow",
                    source: id,
                    target: to,
                    data: {},
                    markerEnd: marker("var(--fg-tertiary)"),
                    selectable: canEdit,
                    focusable: canEdit,
                    ariaLabel: `“${from.title}” blocks “${title}”`,
                },
            ]
        }),
    )
    return [...arrows, ...blockers]
}

export function mergeEdges(built: ArrowEdge[], shown: ArrowEdge[], select?: ReadonlySet<string>): ArrowEdge[] {
    const known = new Map(shown.map((edge) => [edge.id, edge]))
    return built.map((edge) => {
        const old = known.get(edge.id)
        const selected = select ? select.has(edge.id) : (old?.selected ?? false)
        const isSame =
            old &&
            old.data?.item === edge.data?.item &&
            old.ariaLabel === edge.ariaLabel &&
            old.selectable === edge.selectable &&
            selected === (old.selected ?? false)
        return isSame ? old : { ...edge, selected }
    })
}

export function boxOfNode({ position, measured, width, height, initialHeight }: BoardNode): Box {
    return { ...position, w: width ?? measured?.width ?? 0, h: measured?.height ?? height ?? initialHeight ?? 0 }
}

/** What an item takes up on the board, which for a screen includes its name. */
export const roomOfNode = (node: BoardNode): Box => roomOf(node.type === "screen" ? "screen" : "text", boxOfNode(node))

/** What an arrow is drawn from or to. A loose end is a point. */
export function endBoxOf(node: BoardNode): Box {
    const room = roomOfNode(node)
    return node.type === "end" ? { ...centerOf(room), w: 0, h: 0 } : room
}
