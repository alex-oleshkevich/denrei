import { catalogEntry } from "../catalog/catalog"
import type { Direction, ExamplePart } from "../catalog/catalog-types"
import type { Part, PartEdit, PartPlace, Parts, PartValue } from "../design-types"
import { ownIdOf, ownType } from "../own-components"
import { addEdits, isInside, partIdsInside } from "./apply-edits"
import { directionIn, idsIn, MAIN_SLOT, pathTo, SCREEN_SLOT, type Slot, siblingsOf } from "./part-tree"

const ID_LENGTH = 8

/** Where a part goes. The index counts the other parts of the slot, without the one that moves. */
export type Spot = Slot & {
    index: number
    /** The slot runs the other way, so this part and the new one get a stack of their own. */
    wrap?: { part_id: string; direction: Direction; isBefore: boolean }
}

export type Side = "above" | "below" | "left" | "right"

/** What to save, and which part is selected after it. */
export type PartChange = { edits: PartEdit[]; select: string | null }

/** Parts that are not on a screen yet. */
export type Piece = { root_id: string; parts: Parts }

const newPartId = () => crypto.randomUUID().slice(0, ID_LENGTH)

function orderAt(parts: Parts, slot: Slot, index: number, moving_id?: string): number {
    const ids = idsIn(parts, slot).filter((id) => id !== moving_id)
    const before = parts[ids[index - 1] ?? ""]?.place.order
    const after = parts[ids[index] ?? ""]?.place.order
    if (before === undefined) return after === undefined ? 0 : after - 1
    return after === undefined ? before + 1 : (before + after) / 2
}

const stackPart = (place: PartPlace, direction: Direction): Part => ({
    type: "Stack",
    place,
    props: direction === "row" ? { direction } : {},
})

/** The place at a spot, and the edits that make it. */
export function openSpot(parts: Parts, spot: Spot, moving_id?: string): { edits: PartEdit[]; place: PartPlace } {
    const { parent, slot, index, wrap } = spot
    const wrapped = wrap && parts[wrap.part_id]
    if (!wrap || !wrapped) return { edits: [], place: { parent, slot, order: orderAt(parts, spot, index, moving_id) } }

    const stack_id = newPartId()
    return {
        edits: [
            { op: "add", part_id: stack_id, part: stackPart(wrapped.place, wrap.direction) },
            { op: "move", part_id: wrap.part_id, place: { parent: stack_id, slot: MAIN_SLOT, order: 1 } },
        ],
        place: { parent: stack_id, slot: MAIN_SLOT, order: wrap.isBefore ? 0 : 2 },
    }
}

export const endOf = (parts: Parts, slot: Slot): Spot => ({ ...slot, index: idsIn(parts, slot).length })

export function spotBeside(parts: Parts, part_id: string, side: Side, moving_id?: string): Spot {
    const part = parts[part_id]
    if (!part) return endOf(parts, SCREEN_SLOT)

    const { parent, slot } = part.place
    const index = siblingsOf(parts, part)
        .filter((id) => id !== moving_id)
        .indexOf(part_id)
    const isBefore = side === "above" || side === "left"
    const direction = side === "above" || side === "below" ? "column" : "row"
    if (directionIn(parts, part.place) === direction) return { parent, slot, index: isBefore ? index : index + 1 }
    return { parent, slot, index, wrap: { part_id, direction, isBefore } }
}

export const hasMainSlot = (part: Part | undefined) =>
    catalogEntry(part?.type ?? "")?.slots?.some(({ name }) => name === MAIN_SLOT) === true

/** Inside the selected part when it holds others, else right after it. */
export function spotAfterSelection(parts: Parts, part_id: string | null): Spot {
    const part = part_id === null ? undefined : parts[part_id]
    if (!part || part_id === null) return endOf(parts, SCREEN_SLOT)
    if (hasMainSlot(part)) return endOf(parts, { parent: part_id, slot: MAIN_SLOT })
    return { ...part.place, index: siblingsOf(parts, part).indexOf(part_id) + 1 }
}

function addExample(
    parts: Parts,
    { type, slot = MAIN_SLOT, props, children }: ExamplePart,
    parent: string | null,
    order: number,
) {
    const entry = catalogEntry(type)
    const part_id = newPartId()
    const written: Record<string, PartValue> = {}
    for (const [name, option] of Object.entries(entry?.options ?? {}))
        if (option.kind === "text" || option.kind === "list") written[name] = option.fallback

    parts[part_id] = { type, place: { parent, slot, order }, props: { ...written, ...props } }
    ;(children ?? entry?.example)?.forEach((child, index) => {
        addExample(parts, child, part_id, index)
    })
    return part_id
}

/** A component of the catalog with its example content. */
function newPiece(type: string): Piece {
    const parts: Parts = {}
    return { root_id: addExample(parts, { type }, null, 0), parts }
}

export function copyPiece(parts: Parts, part_id: string): Piece {
    const ids = new Map(partIdsInside(parts, part_id).map((id) => [id, newPartId()]))
    const copied: Parts = {}
    for (const [id, copy_id] of ids) {
        const part = parts[id]
        if (!part) continue
        const { parent } = part.place
        copied[copy_id] = { ...part, place: { ...part.place, parent: (parent && ids.get(parent)) ?? null } }
    }
    return { root_id: ids.get(part_id) ?? "", parts: copied }
}

/** A part and what is in it, under the same ids. */
export const branchPiece = (parts: Parts, part_id: string): Piece => ({
    root_id: part_id,
    parts: Object.fromEntries(Object.entries(parts).filter(([id]) => isInside(parts, id, part_id))),
})

/** The edits that add a piece at a place. */
export function placedEdits({ root_id, parts }: Piece, place: PartPlace): PartEdit[] {
    const root = parts[root_id]
    return root ? addEdits({ ...parts, [root_id]: { ...root, place } }, root_id) : []
}

export function insertPiece(parts: Parts, piece: Piece, spot: Spot): PartChange {
    const { edits, place } = openSpot(parts, spot)
    if (!piece.parts[piece.root_id]) return { edits: [], select: null }
    return { edits: [...edits, ...placedEdits(piece, place)], select: piece.root_id }
}

/** Nothing when the part would stay where it is, or would end inside itself. */
export function movePart(parts: Parts, part_id: string, spot: Spot): PartChange | undefined {
    const part = parts[part_id]
    if (!part || isInside(parts, spot.parent, part_id) || spot.wrap?.part_id === part_id) return undefined

    const isSameSlot = part.place.parent === spot.parent && part.place.slot === spot.slot
    if (isSameSlot && !spot.wrap && siblingsOf(parts, part).indexOf(part_id) === spot.index) return undefined

    const { edits, place } = openSpot(parts, spot, part_id)
    return { edits: [...edits, { op: "move", part_id, place }], select: part_id }
}

export type MoveStep = "back" | "forward" | "in" | "out"

/** Where one key press takes a part. */
export function stepSpot(parts: Parts, part_id: string, step: MoveStep): Spot | undefined {
    const part = parts[part_id]
    if (!part) return undefined
    const siblings = siblingsOf(parts, part)
    const index = siblings.indexOf(part_id)

    if (step === "back") return index > 0 ? { ...part.place, index: index - 1 } : undefined
    if (step === "forward") return index < siblings.length - 1 ? { ...part.place, index: index + 1 } : undefined

    if (step === "out") {
        const parent = part.place.parent === null ? undefined : parts[part.place.parent]
        if (!parent || part.place.parent === null) return undefined
        return { ...parent.place, index: siblingsOf(parts, parent).indexOf(part.place.parent) + 1 }
    }

    const holds = (id: string | undefined): id is string => id !== undefined && hasMainSlot(parts[id])
    const [previous, next] = [siblings[index - 1], siblings[index + 1]]
    if (holds(previous)) return endOf(parts, { parent: previous, slot: MAIN_SLOT })
    return holds(next) ? { parent: next, slot: MAIN_SLOT, index: 0 } : undefined
}

export function removePart(parts: Parts, part_id: string): PartChange {
    const part = parts[part_id]
    const siblings = part ? siblingsOf(parts, part) : []
    const index = siblings.indexOf(part_id)
    return {
        edits: [{ op: "remove", part_id }],
        select: siblings[index + 1] ?? siblings[index - 1] ?? part?.place.parent ?? null,
    }
}

export const duplicatePart = (parts: Parts, part_id: string) =>
    insertPiece(parts, copyPiece(parts, part_id), spotBeside(parts, part_id, sideAfter(parts, part_id)))

const sideAfter = (parts: Parts, part_id: string): Side => {
    const part = parts[part_id]
    return part && directionIn(parts, part.place) === "row" ? "right" : "below"
}

export function wrapPart(parts: Parts, part_id: string): PartChange | undefined {
    const part = parts[part_id]
    if (!part) return undefined
    const stack_id = newPartId()
    return {
        edits: [
            { op: "add", part_id: stack_id, part: stackPart(part.place, "column") },
            { op: "move", part_id, place: { parent: stack_id, slot: MAIN_SLOT, order: 0 } },
        ],
        select: stack_id,
    }
}

/** A copy of a component of the project. */
function ownPiece(type: string, props: Record<string, PartValue> = {}): Piece {
    const root_id = newPartId()
    return { root_id, parts: { [root_id]: { type, place: { ...SCREEN_SLOT, order: 0 }, props } } }
}

/** A new part of any type, also one that the project made. */
export const pieceOf = (type: string) => (ownIdOf(type) === undefined ? newPiece(type) : ownPiece(type))

/** Puts a copy of the component in the place of the part that it was made from. */
export function replaceWithOwn(parts: Parts, part_id: string, mockup_id: string): PartChange | undefined {
    const part = parts[part_id]
    if (!part) return undefined
    const { width, height } = part.props
    const sizes = { ...(width !== undefined && { width }), ...(height !== undefined && { height }) }
    const { root_id, parts: added } = ownPiece(ownType(mockup_id), sizes)
    const copy = added[root_id]
    if (!copy) return undefined
    return {
        edits: [
            { op: "add", part_id: root_id, part: { ...copy, place: part.place, opens_id: part.opens_id } },
            { op: "remove", part_id },
        ],
        select: root_id,
    }
}

/** The part to select when a person clicks: the outermost at first, then one level deeper with each click. */
export function pickPart(parts: Parts, hit_id: string, selected_id: string | null): string {
    const path = pathTo(parts, hit_id)
    const selectedPath = selected_id === null || !parts[selected_id] ? [] : pathTo(parts, selected_id)
    const shared = path.findIndex((id, level) => id !== selectedPath[level])
    return path[shared === -1 ? path.length - 1 : shared] ?? hit_id
}
