import type { BoardItem, BoardItemKind, Point, TextSize } from "./board-data"

export const GRID = 16
export const STICKY_SIZE = 160
export const SHAPE_SIZE = { w: 176, h: 80 }
export const TEXT_SIZE = { w: 192, h: 32 }
export const FRAME_SIZE = { w: 480, h: 320 }
export const CARD_SIZE = { w: 240, h: 96 }
export const FRAME_HEAD = 40
export const FRAME_PADDING = 24
/** The name of a screen stands above it. */
export const SCREEN_HEAD = 48
export const SCREEN_GAP = 96
/** The least space between two cards at which the arrow between them still shows. */
const ARROW_ROOM = 48
/** How large each text is, and the note or shape around it, beside the medium one. */
export const TEXT_SCALE: Record<TextSize, number> = { small: 1, medium: 1, large: 1.25, title: 2.5, display: 5 }
/** At this zoom the medium text can just be read. */
const MEDIUM_ZOOM = 0.65
const GUIDE_OVERHANG = 8
const SAME_LINE = 0.5
const FREE_SPOT_TRIES = 200
/** Two items count as side by side, not stacked, while the sideways distance times this is the larger one. */
const SIDEWAYS = 0.6

export type Size = { w: number; h: number }
export type Box = Point & Size
export type Side = "left" | "right" | "top" | "bottom"
export type Guide = { from: Point; to: Point }

export const snap = (value: number) => Math.round(value / GRID) * GRID

export const centerOf = ({ x, y, w, h }: Box): Point => ({ x: x + w / 2, y: y + h / 2 })

export const isInside = ({ x, y }: Point, box: Box) =>
    x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h

export const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

export const contains = (outer: Box, inner: Box) =>
    isInside(inner, outer) && isInside({ x: inner.x + inner.w, y: inner.y + inner.h }, outer)

export function boxBetween(a: Point, b: Point): Box {
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }
}

export function boundsOf(boxes: readonly Box[]): Box {
    const x = Math.min(...boxes.map((box) => box.x))
    const y = Math.min(...boxes.map((box) => box.y))
    return {
        x,
        y,
        w: Math.max(...boxes.map((box) => box.x + box.w)) - x,
        h: Math.max(...boxes.map((box) => box.y + box.h)) - y,
    }
}

/** What an item takes up, with the name above it. */
export const roomOf = (kind: BoardItemKind, { x, y, w, h }: Box): Box =>
    kind === "screen" ? { x, y: y - SCREEN_HEAD, w, h: h + SCREEN_HEAD } : { x, y, w, h }

/** Row by row. What starts above the middle of the first one in a row is in that row. */
export function inReadingOrder<Item>(items: readonly Item[], boxOf: (item: Item) => Box): Item[] {
    const rows: { item: Item; box: Box }[][] = []
    for (const placed of items.map((item) => ({ item, box: boxOf(item) })).sort((a, b) => a.box.y - b.box.y)) {
        const row = rows.at(-1)
        if (row?.[0] && placed.box.y < centerOf(row[0].box).y) row.push(placed)
        else rows.push([placed])
    }
    return rows.flatMap((row) => row.sort((a, b) => a.box.x - b.box.x).map(({ item }) => item))
}

/** The smallest text from medium up that can be read at this zoom. */
export const readableSize = (zoom: number): TextSize =>
    (["medium", "large", "title"] as const).find((size) => TEXT_SCALE[size] * zoom >= MEDIUM_ZOOM) ?? "display"

export const scaled = ({ w, h }: Size, scale: number): Size => ({ w: snap(w * scale), h: snap(h * scale) })

/** The nearest place on one side of `box` where it covers nothing. */
export function freeSpot(box: Box, others: readonly Box[], side: "right" | "bottom" = "bottom"): Box {
    let spot = box
    for (let attempt = 0; attempt < FREE_SPOT_TRIES; attempt++) {
        const hit = others.find((other) => overlaps(spot, other))
        if (!hit) break
        spot =
            side === "right"
                ? { ...spot, x: snap(hit.x + hit.w) + SCREEN_GAP }
                : { ...spot, y: snap(hit.y + hit.h + GRID) }
    }
    return spot
}

/** For what an arrow ties to a card: `clearRight` then keeps room for the arrow above and below it too. */
export const withArrowRoom = (box: Box): Box => ({ ...box, y: box.y - ARROW_ROOM, h: box.h + 2 * ARROW_ROOM })

/** `box`, moved right until it covers none of `others` and an arrow has room beside each. */
export function clearRight(box: Box, others: readonly Box[]): Box {
    // The move lands exactly on the edge that is compared, so a fraction cannot make the same item hit again.
    const edgeOf = ({ x, w }: Box) => x + w + ARROW_ROOM
    const hit = others.find(
        (other) =>
            box.x < edgeOf(other) &&
            other.x - ARROW_ROOM < box.x + box.w &&
            box.y < other.y + other.h &&
            other.y < box.y + box.h,
    )
    return hit ? clearRight({ ...box, x: edgeOf(hit) }, others) : box
}

type Line = { start: number; middle: number; end: number }

type Axis = "across" | "down"
/** Where the edges and the center of a box are. */
export type BoxLines = Record<Axis, Line>

export const linesOf = ({ x, y, w, h }: Box): BoxLines => ({
    across: { start: x, middle: x + w / 2, end: x + w },
    down: { start: y, middle: y + h / 2, end: y + h },
})

function nearestShift(box: BoxLines, others: readonly BoxLines[], axis: Axis, tolerance: number) {
    const moved = box[axis]
    let best: number | undefined
    for (const { [axis]: other } of others) {
        if (other.end < moved.start - tolerance || other.start > moved.end + tolerance) continue
        for (const from of [moved.start, moved.middle, moved.end])
            for (const to of [other.start, other.middle, other.end]) {
                const shift = to - from
                if (Math.abs(shift) <= tolerance && (best === undefined || Math.abs(shift) < Math.abs(best)))
                    best = shift
            }
    }
    return best
}

/** The lines of `box` that others share, each one time, from the first to the last of them. */
function sharedLines(box: BoxLines, others: readonly BoxLines[], axis: Axis, alongAxis: Axis) {
    const isOn = (line: number, { start, middle, end }: Line) =>
        Math.min(Math.abs(start - line), Math.abs(middle - line), Math.abs(end - line)) < SAME_LINE
    const { start, middle, end } = box[axis]
    return [start, middle, end].flatMap((line) => {
        const near = others.filter((other) => isOn(line, other[axis]))
        if (near.length === 0) return []
        const along = [box, ...near].map((lines) => lines[alongAxis])
        return {
            line,
            start: Math.min(...along.map((part) => part.start)) - GUIDE_OVERHANG,
            end: Math.max(...along.map((part) => part.end)) + GUIDE_OVERHANG,
        }
    })
}

/** Lines the box up with an edge or the center of another one that is near, or else with the grid. */
export function alignBox(box: Box, others: readonly BoxLines[], tolerance: number): { at: Point; guides: Guide[] } {
    const lines = linesOf(box)
    const shiftX = nearestShift(lines, others, "across", tolerance)
    const shiftY = nearestShift(lines, others, "down", tolerance)
    const at = {
        x: shiftX === undefined ? snap(box.x) : box.x + shiftX,
        y: shiftY === undefined ? snap(box.y) : box.y + shiftY,
    }
    const placed = linesOf({ ...box, ...at })
    const upright = shiftX === undefined ? [] : sharedLines(placed, others, "across", "down")
    const level = shiftY === undefined ? [] : sharedLines(placed, others, "down", "across")
    const guides: Guide[] = [
        ...upright.map(({ line, start, end }) => ({ from: { x: line, y: start }, to: { x: line, y: end } })),
        ...level.map(({ line, start, end }) => ({ from: { x: start, y: line }, to: { x: end, y: line } })),
    ]
    return { at, guides }
}

/** The sides of two boxes that look at each other. */
function facingSides(from: Box, to: Box): { from: Side; to: Side } {
    const a = centerOf(from)
    const b = centerOf(to)
    const isSideways = Math.abs(b.x - a.x) * SIDEWAYS >= Math.abs(b.y - a.y)
    if (isSideways) return b.x >= a.x ? { from: "right", to: "left" } : { from: "left", to: "right" }
    return b.y >= a.y ? { from: "bottom", to: "top" } : { from: "top", to: "bottom" }
}

function pointOnSide({ x, y, w, h }: Box, side: Side): Point {
    if (side === "left" || side === "right") return { x: side === "left" ? x : x + w, y: y + h / 2 }
    return { x: x + w / 2, y: side === "top" ? y : y + h }
}

/** Where an arrow between two boxes starts and ends, and the sides it does so on. */
export function arrowEnds(from: Box, to: Box) {
    const sides = facingSides(from, to)
    return { sides, from: pointOnSide(from, sides.from), to: pointOnSide(to, sides.to) }
}

/** A smooth line through the points of a drawing. */
export function inkPath(points: readonly Point[]): string {
    const [first, ...rest] = points
    if (!first) return ""
    const last = rest.pop() ?? { x: first.x, y: first.y + SAME_LINE }
    const curves = rest.map((point, index) => {
        const next = rest[index + 1] ?? last
        return `Q${point.x},${point.y} ${(point.x + next.x) / 2},${(point.y + next.y) / 2}`
    })
    return `M${first.x},${first.y}${curves.join("")}L${last.x},${last.y}`
}

/** Whether the pointer touches the line of a drawing, not only the box around it. */
export function touchesInk({ x, y, w, h, body }: BoardItem, at: Point, reach: number): boolean {
    const { points = [], drawn = { w, h } } = body
    return points.some(
        (point) => Math.hypot(x + (point.x * w) / drawn.w - at.x, y + (point.y * h) / drawn.h - at.y) <= reach,
    )
}
