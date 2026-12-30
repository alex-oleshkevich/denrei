import type { Part, PartEdit, Parts } from "../design-types"

export function isInside(parts: Parts, part_id: string | null, ancestor_id: string): boolean {
    let current = part_id
    while (current !== null) {
        if (current === ancestor_id) return true
        current = parts[current]?.place.parent ?? null
    }
    return false
}

export const partIdsInside = (parts: Parts, part_id: string) =>
    Object.keys(parts).filter((id) => isInside(parts, id, part_id))

function changeProps(part: Part, props: Extract<PartEdit, { op: "set" }>["props"]): Part {
    const next = { ...part.props }
    for (const [name, value] of Object.entries(props)) {
        if (value === null) delete next[name]
        else next[name] = value
    }
    return { ...part, props: next }
}

const hasParent = (parts: Parts, parent: string | null) => parent === null || parts[parent] !== undefined

/** Whether an edit leaves a part in place, as something is in it. */
export const isKept = (parts: Parts, edit: PartEdit) =>
    edit.op === "remove" &&
    edit.if_empty === true &&
    Object.values(parts).some(({ place }) => place.parent === edit.part_id)

function applyEdit(parts: Parts, edit: PartEdit): Parts {
    if (edit.op === "add")
        return hasParent(parts, edit.part.place.parent) ? { ...parts, [edit.part_id]: edit.part } : parts

    // Somebody else may have removed the part since this edit was made.
    const part = parts[edit.part_id]
    if (!part || isKept(parts, edit)) return parts

    if (edit.op === "set") return { ...parts, [edit.part_id]: changeProps(part, edit.props) }

    if (edit.op === "link") return { ...parts, [edit.part_id]: { ...part, opens_id: edit.opens_id ?? undefined } }

    if (edit.op === "move") {
        const { parent } = edit.place
        if (!hasParent(parts, parent) || isInside(parts, parent, edit.part_id)) return parts
        return { ...parts, [edit.part_id]: { ...part, place: edit.place } }
    }

    const removed = new Set(partIdsInside(parts, edit.part_id))
    return Object.fromEntries(Object.entries(parts).filter(([id]) => !removed.has(id)))
}

export const applyEdits = (parts: Parts, edits: readonly PartEdit[]): Parts => edits.reduce(applyEdit, parts)

/** Parents come before their children, so each one can be added in turn. */
export function addEdits(parts: Parts, root_id: string): PartEdit[] {
    const part = parts[root_id]
    if (!part) return []
    const children = Object.keys(parts).filter((id) => parts[id]?.place.parent === root_id)
    return [{ op: "add", part_id: root_id, part }, ...children.flatMap((id) => addEdits(parts, id))]
}

function invertEdit(parts: Parts, edit: PartEdit): PartEdit[] {
    if (edit.op === "add") return [{ op: "remove", part_id: edit.part_id, if_empty: true }]

    const part = parts[edit.part_id]
    if (!part) return []

    if (edit.op === "set") {
        const props = Object.fromEntries(Object.keys(edit.props).map((name) => [name, part.props[name] ?? null]))
        return [{ op: "set", part_id: edit.part_id, props }]
    }
    if (edit.op === "link") return [{ op: "link", part_id: edit.part_id, opens_id: part.opens_id ?? null }]
    if (edit.op === "move") return [{ op: "move", part_id: edit.part_id, place: part.place }]
    return addEdits(parts, edit.part_id)
}

/** The edits that take `parts` back to what it was before `edits`. */
export function invertEdits(parts: Parts, edits: readonly PartEdit[]): PartEdit[] {
    const inverse: PartEdit[] = []
    let current = parts
    for (const edit of edits) {
        const next = applyEdit(current, edit)
        if (next !== current) inverse.unshift(...invertEdit(current, edit))
        current = next
    }
    return inverse
}
