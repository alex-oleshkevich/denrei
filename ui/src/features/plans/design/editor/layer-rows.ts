import { catalogEntry } from "../catalog/catalog"
import type { Mockup, Part, Parts } from "../design-types"
import { endOf, hasMainSlot, type Spot } from "./part-changes"
import { childrenOf, idsIn, MAIN_SLOT, SCREEN_SLOT, type Slot, siblingsOf, slotsOf } from "./part-tree"

type RowBase = { id: string; mockup_id: string; level: number }
export type LayerRow = RowBase &
    (
        | { kind: "screen"; mockup: Mockup; isExpanded: boolean }
        | { kind: "part"; part_id: string; part: Part; hasChildren: boolean; isExpanded: boolean }
        /** A place other than the main one, such as the buttons of a dialog. */
        | { kind: "slot"; slot: Slot; label: string }
    )

type LayerRowsInput = {
    mockups: readonly Mockup[]
    /** The screen whose parts are listed. */
    open_id: string | undefined
    collapsed: ReadonlySet<string>
}

export const rowIdOf = (mockup_id: string, part_id: string | null) => (part_id ? `${mockup_id}/${part_id}` : mockup_id)

export function layerRows({ mockups, open_id, collapsed }: LayerRowsInput): LayerRow[] {
    return mockups.flatMap((mockup): LayerRow[] => {
        const { mockup_id, content } = mockup
        const isExpanded = mockup_id === open_id && content.parts !== null
        const row: LayerRow = { kind: "screen", id: mockup_id, mockup_id, level: 1, mockup, isExpanded }
        if (!isExpanded || !content.parts) return [row]
        return [row, ...partRows({ mockup_id, parts: content.parts, collapsed })]
    })
}

type PartRowsInput = Pick<LayerRowsInput, "collapsed"> & { mockup_id: string; parts: Parts }

function partRows({ mockup_id, parts, collapsed }: PartRowsInput): LayerRow[] {
    const rows: LayerRow[] = []

    const addSlot = (slot: Slot, level: number) => {
        for (const part_id of idsIn(parts, slot)) addPart(part_id, level)
    }
    const addPart = (part_id: string, level: number) => {
        const part = parts[part_id]
        if (!part) return
        const hasChildren = childrenOf(parts, part_id).length > 0
        // A part with nothing in it has no control to open it, so it stays open.
        const isExpanded = !hasChildren || !collapsed.has(part_id)
        rows.push({
            kind: "part",
            id: rowIdOf(mockup_id, part_id),
            mockup_id,
            level,
            part_id,
            part,
            hasChildren,
            isExpanded,
        })

        for (const { name, label } of slotsOf(parts, part_id)) {
            const slot = { parent: part_id, slot: name }
            if (!isExpanded) continue
            // The part's own row stands for its main place, also while that is empty.
            if (name === MAIN_SLOT) {
                addSlot(slot, level + 1)
                continue
            }
            rows.push({
                kind: "slot",
                id: `${rowIdOf(mockup_id, part_id)}/${name}`,
                mockup_id,
                level: level + 1,
                slot,
                label,
            })
            addSlot(slot, level + 2)
        }
    }

    addSlot(SCREEN_SLOT, 2)
    return rows
}

export type RowSide = "before" | "inside" | "after"

const EDGE_SHARE = 0.3

/** Where in a row the pointer is, from 0 at the top to 1. */
export function rowSide(parts: Parts, part_id: string | undefined, share: number): RowSide {
    if (part_id === undefined) return "inside"
    if (!hasMainSlot(parts[part_id])) return share < 1 / 2 ? "before" : "after"
    if (share < EDGE_SHARE) return "before"
    return share > 1 - EDGE_SHARE ? "after" : "inside"
}

export function rowSpot(
    parts: Parts,
    part_id: string | undefined,
    slot: string | undefined,
    side: RowSide,
    moving_id?: string,
): Spot {
    if (slot !== undefined) return endOf(parts, { parent: part_id ?? null, slot })
    const part = part_id === undefined ? undefined : parts[part_id]
    if (!part || part_id === undefined) return endOf(parts, SCREEN_SLOT)
    if (side === "inside") return endOf(parts, { parent: part_id, slot: MAIN_SLOT })
    const index = siblingsOf(parts, part)
        .filter((id) => id !== moving_id)
        .indexOf(part_id)
    return { parent: part.place.parent, slot: part.place.slot, index: side === "before" ? index : index + 1 }
}

export const iconOf = (part: Part) => catalogEntry(part.type)?.icon
