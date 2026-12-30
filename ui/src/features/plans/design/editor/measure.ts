import type { Parts } from "../design-types"
import { isInside } from "./apply-edits"
import { endOf, type Side, type Spot, spotBeside } from "./part-changes"
import { directionIn, idsIn, SCREEN_SLOT, type Slot, slotsOf } from "./part-tree"

/** How near the edge of a part, in pixels on the screen, still means beside it and not in it. */
const EDGE_PX = 6
/** The outer share of a part that puts the new one on its side. */
const SIDE_SHARE = 0.2

/** In pixels of the drawn screen, before the zoom of the canvas. */
export type Box = { x: number; y: number; width: number; height: number }
export type Point = { x: number; y: number }

export const contains = (rect: DOMRect, { x, y }: Point) =>
    x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom

export const partElement = (frame: Element, part_id: string) =>
    frame.querySelector<HTMLElement>(`[data-part="${CSS.escape(part_id)}"]`)

/** The first of the frames that a screen is drawn in. */
export const frameOf = (root: Element | null, mockup_id: string) =>
    root?.querySelector<HTMLElement>(`[data-frame^="${CSS.escape(mockup_id)}:"]`)

/** The innermost part at a point. The screen is inert, so the browser cannot tell. */
export function partAt(frame: Element, point: Point, isAllowed: (part_id: string) => boolean = () => true) {
    let found: string | undefined
    let isFoundOnLayer = false
    for (const element of frame.querySelectorAll<HTMLElement>("[data-part]")) {
        const part_id = element.dataset.part ?? ""
        if (!contains(element.getBoundingClientRect(), point) || !isAllowed(part_id)) continue
        const isOnLayer = element.closest("[data-layer]") !== null
        if (isFoundOnLayer && !isOnLayer) continue
        found = part_id
        isFoundOnLayer = isOnLayer
    }
    return found
}

export function boxIn(frame: HTMLElement, rect: DOMRect): Box {
    const outer = frame.getBoundingClientRect()
    const zoom = outer.width / frame.offsetWidth
    return {
        x: (rect.left - outer.left) / zoom,
        y: (rect.top - outer.top) / zoom,
        width: rect.width / zoom,
        height: rect.height / zoom,
    }
}

export function partBox(frame: HTMLElement, part_id: string): Box | undefined {
    const element = partElement(frame, part_id)
    return element ? boxIn(frame, element.getBoundingClientRect()) : undefined
}

export type Drop = { spot: Spot; line: Box }

const lineRect = (rect: DOMRect, side: Side) => {
    if (side === "above") return new DOMRect(rect.left, rect.top, rect.width, 0)
    if (side === "below") return new DOMRect(rect.left, rect.bottom, rect.width, 0)
    return new DOMRect(side === "left" ? rect.left : rect.right, rect.top, 0, rect.height)
}

function sideOf(rect: DOMRect, { x, y }: Point, direction: "column" | "row"): Side {
    const across = (x - rect.left) / rect.width
    const down = (y - rect.top) / rect.height
    if (direction === "column") {
        if (across < SIDE_SHARE) return "left"
        if (across > 1 - SIDE_SHARE) return "right"
        return down < 1 / 2 ? "above" : "below"
    }
    if (down < SIDE_SHARE) return "above"
    if (down > 1 - SIDE_SHARE) return "below"
    return across < 1 / 2 ? "left" : "right"
}

const isNearEdge = (rect: DOMRect, { x, y }: Point) =>
    Math.min(x - rect.left, rect.right - x, y - rect.top, rect.bottom - y) < EDGE_PX

/** The element around the parts of a slot, or the mark that shows an empty one. */
function slotElement(frame: Element, parts: Parts, slot: Slot): Element | null {
    const first = idsIn(parts, slot)[0]
    if (first !== undefined) return partElement(frame, first)?.parentElement ?? null
    if (slot.parent === null) return frame
    const owner = partElement(frame, slot.parent)
    return owner?.querySelector(`[data-empty-slot="${CSS.escape(slot.slot)}"]`) ?? null
}

function slotAt(frame: Element, parts: Parts, part_id: string, point: Point): Slot | undefined {
    const slots = slotsOf(parts, part_id).map(({ name }) => ({ parent: part_id, slot: name }))
    const under = slots.find((slot) => {
        const element = slotElement(frame, parts, slot)
        return element !== null && contains(element.getBoundingClientRect(), point)
    })
    return under ?? slots.find((slot) => slot.slot === "children")
}

function dropInSlot(frame: HTMLElement, parts: Parts, slot: Slot, point: Point, moving_id?: string): Drop {
    const rects = idsIn(parts, slot)
        .filter((id) => id !== moving_id)
        .flatMap((id) => partElement(frame, id)?.getBoundingClientRect() ?? [])
    const isRow = directionIn(parts, slot) === "row"
    const isBefore = (rect: DOMRect) => {
        if (!isRow) return rect.top + rect.height / 2 < point.y
        // A row can wrap, so the line comes before the place in it.
        if (rect.bottom < point.y) return true
        return rect.top <= point.y && rect.left + rect.width / 2 < point.x
    }
    const index = rects.filter(isBefore).length
    const next = rects[index]
    const previous = rects[index - 1]
    const beside = next ?? previous
    if (!beside) {
        const owner = slot.parent === null ? frame : partElement(frame, slot.parent)
        const place = slotElement(frame, parts, slot) ?? owner ?? frame
        return { spot: endOf(parts, slot), line: boxIn(frame, place.getBoundingClientRect()) }
    }

    const side: Side = next ? (isRow ? "left" : "above") : isRow ? "right" : "below"
    return { spot: { ...slot, index }, line: boxIn(frame, lineRect(beside, side)) }
}

/** Where a part that is dropped at the point goes, with the line that shows it. */
export function dropAt(frame: HTMLElement, parts: Parts, point: Point, moving_id?: string): Drop {
    const hit_id = partAt(frame, point, (id) => moving_id === undefined || !isInside(parts, id, moving_id))
    const rect = hit_id === undefined ? undefined : partElement(frame, hit_id)?.getBoundingClientRect()
    if (hit_id === undefined || !rect) return dropInSlot(frame, parts, SCREEN_SLOT, point, moving_id)

    const inside = slotAt(frame, parts, hit_id, point)
    if (inside && !isNearEdge(rect, point)) return dropInSlot(frame, parts, inside, point, moving_id)

    const place = parts[hit_id]?.place ?? SCREEN_SLOT
    const side = sideOf(rect, point, directionIn(parts, place))
    return { spot: spotBeside(parts, hit_id, side, moving_id), line: boxIn(frame, lineRect(rect, side)) }
}
