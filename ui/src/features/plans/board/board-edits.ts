import type { BoardShape, BoardTool } from "@/commands/plan-board-commands"
import type { PlanIssue } from "../plans-data"
import type { BoardBody, BoardChange, BoardItem, BoardItemKind, Point, TextSize } from "./board-data"
import {
    type Box,
    boundsOf,
    boxBetween,
    contains,
    FRAME_HEAD,
    FRAME_PADDING,
    FRAME_SIZE,
    freeSpot,
    GRID,
    SHAPE_SIZE,
    type Side,
    type Size,
    STICKY_SIZE,
    scaled,
    snap,
    TEXT_SCALE,
    TEXT_SIZE,
} from "./geometry"

const STEP_GAP = 80
const MAX_PASTED_STICKIES = 20
const STICKY_MAX_TEXT = 2000
const STICKIES_PER_ROW = 5
const STICKY_GAP = 32

export type ItemTool = "sticky" | "text" | "frame" | BoardShape

/** An end of an arrow: an item, or a place on the board. */
export type ArrowEnd = { id: string } | { at: Point }

export const SHAPES: readonly BoardShape[] = ["box", "step", "ellipse", "decision", "actor", "triangle", "io", "data"]

export const isShape = (tool: string): tool is BoardShape => (SHAPES as readonly string[]).includes(tool)

export const isItemTool = (tool: BoardTool): tool is ItemTool =>
    tool === "sticky" || tool === "text" || tool === "frame" || isShape(tool)

/** A press or Enter puts one of these on the board. */
export const isPlaceTool = (tool: BoardTool) => tool === "issue" || isItemTool(tool)

export const topOf = (items: readonly BoardItem[]) => Math.max(0, ...items.map(({ z }) => z)) + 1
const bottomOf = (items: readonly BoardItem[]) => Math.min(0, ...items.map(({ z }) => z)) - 1

export const newItem = (kind: BoardItemKind, body: BoardBody, box: Box, z: number): BoardItem => ({
    plan_item_id: crypto.randomUUID(),
    kind,
    body,
    ...box,
    z,
    frame_id: null,
    from_id: null,
    to_id: null,
    file_id: null,
    mockup_id: null,
    page_id: null,
    sort_order: null,
})

export function sizeOfTool(tool: ItemTool, size: TextSize): Size {
    if (tool === "frame") return FRAME_SIZE
    const medium = tool === "text" ? TEXT_SIZE : tool === "sticky" ? { w: STICKY_SIZE, h: STICKY_SIZE } : SHAPE_SIZE
    return scaled(medium, TEXT_SCALE[size])
}

export function itemForTool(tool: ItemTool, box: Box, z: number, { hue, size }: BoardBody = {}): BoardItem {
    if (tool === "frame") return newItem("frame", { text: "Frame" }, box, z)
    if (isShape(tool)) return newItem("shape", { shape: tool, hue, size }, box, z)
    return newItem(tool, { hue: hue ?? (tool === "sticky" ? "amber" : undefined), size }, box, z)
}

export function newArrow(from: ArrowEnd, to: ArrowEnd, z: number, body: BoardBody = {}): BoardItem {
    const start = "at" in from ? from.at : "at" in to ? to.at : { x: 0, y: 0 }
    const end = "at" in to ? to.at : start
    return {
        ...newItem(
            "arrow",
            { line: "elbow", heads: "end", ...body },
            { ...start, w: end.x - start.x, h: end.y - start.y },
            z,
        ),
        from_id: "id" in from ? from.id : null,
        to_id: "id" in to ? to.id : null,
    }
}

export const otherEndOf = (arrow: BoardItem, end: "from" | "to") => arrow[end === "from" ? "to_id" : "from_id"]

/** Ties one end of an arrow to an item, or leaves it at a place. */
export function withArrowEnd(arrow: BoardItem, end: "from" | "to", target: ArrowEnd): BoardItem {
    const start = { x: arrow.x, y: arrow.y }
    const finish = { x: arrow.x + arrow.w, y: arrow.y + arrow.h }
    const place = "at" in target ? target.at : end === "from" ? start : finish
    const [from, to] = end === "from" ? [place, finish] : [start, place]
    return {
        ...arrow,
        ...from,
        w: to.x - from.x,
        h: to.y - from.y,
        [`${end}_id`]: "id" in target ? target.id : null,
    }
}

export const patchItems = (
    items: readonly BoardItem[],
    ids: ReadonlySet<string>,
    patch: (item: BoardItem) => Partial<BoardItem>,
): BoardChange => ({
    upsert: items.filter(({ plan_item_id }) => ids.has(plan_item_id)).map((item) => ({ ...item, ...patch(item) })),
    remove: [],
})

export const patchBody = (items: readonly BoardItem[], ids: ReadonlySet<string>, body: BoardBody) =>
    patchItems(items, ids, (item) => ({ body: { ...item.body, ...body } }))

/** A larger text takes its note or shape along. */
export const resizeText = (items: readonly BoardItem[], ids: ReadonlySet<string>, size: TextSize) =>
    patchItems(items, ids, ({ w, h, body }) => ({
        body: { ...body, size },
        ...scaled({ w, h }, TEXT_SCALE[size] / TEXT_SCALE[body.size ?? "medium"]),
    }))

/** The arrows of a removed item go with it. What was in a removed frame stays. */
export function removeItems(items: readonly BoardItem[], ids: ReadonlySet<string>): BoardChange {
    const isTied = ({ from_id, to_id }: BoardItem) => (from_id && ids.has(from_id)) || (to_id && ids.has(to_id))
    const isRemoved = (item: BoardItem) => ids.has(item.plan_item_id) || isTied(item)
    return {
        remove: items.filter(isRemoved).map(({ plan_item_id }) => plan_item_id),
        upsert: items
            .filter((item) => item.frame_id && ids.has(item.frame_id) && !isRemoved(item))
            .map((item) => ({ ...item, frame_id: null })),
    }
}

/** The frames with something locked in them. They stay where they are, because what is in a frame moves along. */
export const heldFrames = (items: readonly BoardItem[]): ReadonlySet<string> =>
    new Set(items.flatMap(({ body, frame_id }) => (body.is_locked && frame_id) || []))

export function reorderItems(items: readonly BoardItem[], ids: ReadonlySet<string>, toFront: boolean): BoardChange {
    const moved = items.filter(({ plan_item_id }) => ids.has(plan_item_id)).sort((a, b) => a.z - b.z)
    const first = toFront ? topOf(items) : bottomOf(items) - moved.length + 1
    return { upsert: moved.map((item, index) => ({ ...item, z: first + index })), remove: [] }
}

/** The items with those in their frames, and the arrows between any two of them. */
export function withContents(items: readonly BoardItem[], ids: ReadonlySet<string>): BoardItem[] {
    const inFrame = ({ frame_id }: BoardItem) => frame_id !== null && ids.has(frame_id)
    const whole = new Set(
        items.filter((item) => ids.has(item.plan_item_id) || inFrame(item)).map(({ plan_item_id }) => plan_item_id),
    )
    const isBetween = ({ from_id, to_id }: BoardItem) =>
        from_id !== null && to_id !== null && whole.has(from_id) && whole.has(to_id)
    return items.filter((item) => item.kind !== "issue" && (whole.has(item.plan_item_id) || isBetween(item)))
}

/** New items like `copied`, in the same places, and tied to each other in the same way. */
export function copyItems(items: readonly BoardItem[], copied: readonly BoardItem[]): BoardItem[] {
    const copyIds = new Map(copied.map(({ plan_item_id }) => [plan_item_id, crypto.randomUUID()]))
    const own = (id: string | null) => (id && copyIds.get(id)) ?? null
    const top = topOf(items)
    return [...copied]
        .sort((a, b) => a.z - b.z)
        .map((item, index) => ({
            ...item,
            plan_item_id: copyIds.get(item.plan_item_id) ?? crypto.randomUUID(),
            z: top + index,
            frame_id: own(item.frame_id),
            from_id: own(item.from_id),
            to_id: own(item.to_id),
            page_id: null,
        }))
}

/** A few short lines become a sticky each. Any other text becomes one. */
export function stickiesFromText(text: string, at: Point, z: number, size: TextSize): BoardItem[] {
    const { w, h } = sizeOfTool("sticky", size)
    const lines = text.split("\n").flatMap((line) => line.trim() || [])
    const texts = lines.length > 1 && lines.length <= MAX_PASTED_STICKIES ? lines : [text.trim()]
    return texts.map((line, index) => {
        const column = index % STICKIES_PER_ROW
        const row = Math.floor(index / STICKIES_PER_ROW)
        const box = {
            x: snap(at.x + column * (w + STICKY_GAP)),
            y: snap(at.y + row * (h + STICKY_GAP)),
            w,
            h,
        }
        return newItem("sticky", { hue: "amber", size, text: line.slice(0, STICKY_MAX_TEXT) }, box, z + index)
    })
}

/** A frame around `boxes`, with the items of `ids` in it. */
export function frameAround(items: readonly BoardItem[], ids: ReadonlySet<string>, boxes: readonly Box[]): BoardItem[] {
    const { x, y, w, h } = boundsOf(boxes)
    const box = {
        x: snap(x - FRAME_PADDING),
        y: snap(y - FRAME_PADDING - FRAME_HEAD),
        w: snap(w + 2 * FRAME_PADDING),
        h: snap(h + 2 * FRAME_PADDING + FRAME_HEAD),
    }
    const frame = itemForTool("frame", box, topOf(items))
    const inside = patchItems(items, ids, ({ kind }) => (kind === "frame" ? {} : { frame_id: frame.plan_item_id }))
    return [frame, ...inside.upsert.filter(({ kind }) => kind !== "frame")]
}

export const itemsInside = (items: readonly BoardItem[], frame: BoardItem, boxOf: (item: BoardItem) => Box) =>
    items.filter(
        (item) =>
            item.kind !== "frame" &&
            item.kind !== "issue" &&
            !(item.from_id || item.to_id) &&
            item.frame_id === null &&
            contains(frame, boxOf(item)),
    )

/** A step beside `box` and the arrow that leads to it. */
export function connectedStep(
    items: readonly BoardItem[],
    from: { id: string; box: Box },
    side: Extract<Side, "right" | "bottom">,
    others: readonly Box[],
    size: TextSize,
    text?: string,
): [step: BoardItem, arrow: BoardItem] {
    const { box } = from
    const { w, h } = sizeOfTool("step", size)
    const spot =
        side === "right"
            ? { x: box.x + box.w + STEP_GAP, y: box.y + box.h / 2 - h / 2 }
            : { x: box.x + box.w / 2 - w / 2, y: box.y + box.h + STEP_GAP }
    const z = topOf(items)
    const step = itemForTool("step", freeSpot({ ...spot, w, h }, others), z, { size })
    return [step, newArrow({ id: from.id }, { id: step.plan_item_id }, z + 1, { text })]
}

/** Start, a step, a question with two answers, and the end. */
export function flowTemplate(at: Point, z: number): BoardItem[] {
    const left = snap(at.x)
    const middle = snap(at.y)
    const column = SHAPE_SIZE.w + STEP_GAP
    const shape = (kind: BoardShape, text: string, x: number, y: number) =>
        newItem("shape", { shape: kind, text }, { x: left + x * column, y: middle + y, ...SHAPE_SIZE }, z)
    const branch = SHAPE_SIZE.h + GRID
    const start = shape("actor", "Start", 0, 0)
    const step = shape("step", "First step", 1, 0)
    const question = shape("decision", "Question?", 2, 0)
    const yes = shape("step", "If yes", 3, -branch)
    const no = shape("step", "If no", 3, branch)
    const end = shape("actor", "End", 4, 0)
    const link = (from: BoardItem, to: BoardItem, text?: string) =>
        newArrow({ id: from.plan_item_id }, { id: to.plan_item_id }, z + 1, { text })
    return [
        start,
        step,
        question,
        yes,
        no,
        end,
        link(start, step),
        link(step, question),
        link(question, yes, "Yes"),
        link(question, no, "No"),
        link(yes, end),
        link(no, end),
    ]
}

/** The box of a dragged tool, or one of its usual size around the place that was pressed. */
export function boxForTool(tool: ItemTool, size: TextSize, from: Point, to: Point, isDrag: boolean): Box {
    if (isDrag) {
        const drawn = boxBetween(from, to)
        const { w, h } = drawn
        return { x: snap(drawn.x), y: snap(drawn.y), w: Math.max(snap(w), 4 * GRID), h: Math.max(snap(h), 2 * GRID) }
    }
    const { w, h } = sizeOfTool(tool, size)
    return { x: snap(from.x - w / 2), y: snap(from.y - h / 2), w, h }
}

export const blockerArrowId = (from: string, to: string) => `blocker:${from}>${to}`

export function blockerOfArrow(id: string): { from: string; to: string } | undefined {
    const [from, to] = id.startsWith("blocker:") ? id.slice("blocker:".length).split(">") : []
    return from && to ? { from, to } : undefined
}

export const isDraft = ({ issue }: PlanIssue) => issue === null
