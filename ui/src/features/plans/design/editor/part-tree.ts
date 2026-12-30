import { catalogEntry, slotDirection } from "../catalog/catalog"
import type { Direction } from "../catalog/catalog-types"
import type { Part, PartPlace, Parts } from "../design-types"

export const MAIN_SLOT = "children"

export type Slot = Pick<PartPlace, "parent" | "slot">
export const SCREEN_SLOT: Slot = { parent: null, slot: MAIN_SLOT }

/** The ids in each slot, first to last. */
type PartTree = ReadonlyMap<string, readonly string[]>

const trees = new WeakMap<Parts, PartTree>()
const NO_PARTS: readonly string[] = []

const slotKey = ({ parent, slot }: Slot) => (parent === null ? "" : `${parent}/${slot}`)

function treeOf(parts: Parts): PartTree {
    const known = trees.get(parts)
    if (known) return known

    const tree = new Map<string, string[]>()
    for (const [part_id, { place }] of Object.entries(parts)) {
        const siblings = tree.get(slotKey(place))
        if (siblings) siblings.push(part_id)
        else tree.set(slotKey(place), [part_id])
    }
    // Two people can put a part in the same place, so equal orders need a second rule that is the same for both.
    for (const siblings of tree.values())
        siblings.sort((a, b) => (parts[a]?.place.order ?? 0) - (parts[b]?.place.order ?? 0) || (a < b ? -1 : 1))
    trees.set(parts, tree)
    return tree
}

export const idsIn = (parts: Parts, slot: Slot) => treeOf(parts).get(slotKey(slot)) ?? NO_PARTS

export const siblingsOf = (parts: Parts, part: Part) => idsIn(parts, part.place)

/** The slots of a part. One that the component has lost still shows its parts. */
export function slotsOf(parts: Parts, part_id: string): { name: string; label: string }[] {
    const known = catalogEntry(parts[part_id]?.type ?? "")?.slots ?? []
    const lost = [...treeOf(parts).keys()]
        .filter((key) => key.startsWith(`${part_id}/`))
        .map((key) => key.slice(part_id.length + 1))
        .filter((name) => !known.some((slot) => slot.name === name))
    return [...known, ...lost.map((name) => ({ name, label: name }))]
}

/** Every child, slot by slot. */
export const childrenOf = (parts: Parts, part_id: string) =>
    slotsOf(parts, part_id).flatMap(({ name }) => idsIn(parts, { parent: part_id, slot: name }))

/** Whether the part, the parts in it and their order are the same in both. */
export function isSameBranch(before: Parts, after: Parts, part_id: string): boolean {
    if (before === after) return true
    if (before[part_id] !== after[part_id]) return false
    const [old_ids, ids] = [childrenOf(before, part_id), childrenOf(after, part_id)]
    return ids.length === old_ids.length && ids.every((id, i) => id === old_ids[i] && isSameBranch(before, after, id))
}

export function directionIn(parts: Parts, { parent, slot }: Slot): Direction {
    if (parent === null) return "column"
    const part = parts[parent]
    const known = catalogEntry(part?.type ?? "")?.slots?.find(({ name }) => name === slot)
    return part && known ? slotDirection(known, part.props) : "column"
}

/** The part and what holds it, outermost first. */
export function pathTo(parts: Parts, part_id: string): string[] {
    const path: string[] = []
    let current: string | null = part_id
    while (current !== null && !path.includes(current)) {
        path.unshift(current)
        current = parts[current]?.place.parent ?? null
    }
    return path
}
