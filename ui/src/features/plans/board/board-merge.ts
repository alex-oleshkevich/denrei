import { applyChange, type BoardItem, type BoardSave } from "./board-data"

/** The server compares numbers this closely too, in `src/actions/plans/board/merge.rs`. */
const SAME_NUMBER = 0.001

type Fields = Record<string, unknown>

const blankAsNull = (value: unknown) => (value === "" || value === undefined ? null : value)

function isSame(one: unknown, two: unknown): boolean {
    const [a, b] = [blankAsNull(one), blankAsNull(two)]
    if (a === b) return true
    if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < SAME_NUMBER
    if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false
    const [left, right] = [a as Fields, b as Fields]
    return Object.keys({ ...left, ...right }).every((name) => isSame(left[name], right[name]))
}

function mergeFields(item: Fields, was: Fields, now: Fields, isUndo: boolean) {
    let isKept = false
    const fields = Object.fromEntries(
        Object.keys({ ...item, ...was, ...now }).map((name) => {
            const [next, before, current] = [item[name], was[name], now[name]]
            if (isSame(next, before)) return [name, current]
            const isTaken = isUndo && !isSame(current, before) && !isSame(current, next)
            isKept ||= isTaken
            return [name, isTaken ? current : next]
        }),
    )
    return { fields, isKept }
}

/** A field that the change leaves alone stays as it is now. Undo also leaves one that someone changed since. */
export function mergeItem(item: BoardItem, was: BoardItem, now: BoardItem, isUndo: boolean) {
    const body = mergeFields(item.body, was.body, now.body, isUndo)
    const all = mergeFields({ ...item, body: null }, { ...was, body: null }, { ...now, body: null }, isUndo)
    return { item: { ...all.fields, body: body.fields } as BoardItem, isKept: body.isKept || all.isKept }
}

/** What an item says and ties together, without its place. */
const contentOf = ({ body, file_id, from_id, to_id }: BoardItem) => ({
    ...body,
    target: body.target?.target_id,
    file_id,
    from_id,
    to_id,
})

const hasSameContent = (a: BoardItem | undefined, b: BoardItem | undefined) =>
    a !== undefined && b !== undefined && isSame(contentOf(a), contentOf(b))

const byId = (items: readonly BoardItem[]) => new Map(items.map((item) => [item.plan_item_id, item]))

/** The board after a save, by the rules of the server, and what of others the save leaves or takes along. */
export function applySave(items: readonly BoardItem[], { upsert, remove, was, is_undo }: BoardSave) {
    const [now, before] = [byId(items), byId(was)]
    const kept = new Set<string>()

    const saved = upsert.flatMap((item) => {
        const id = item.plan_item_id
        const [known, current] = [before.get(id), now.get(id)]
        if (!current) {
            // New words bring a deleted item back, a move does not.
            const staysGone = known && (is_undo || (item.kind !== "issue" && hasSameContent(item, known)))
            if (staysGone) kept.add(id)
            return staysGone ? [] : [item]
        }
        if (!known && !is_undo) return [item]
        const merged = mergeItem(item, known ?? { ...item, page_id: null, frame_id: null }, current, is_undo)
        if (merged.isKept) kept.add(id)
        return [merged.item]
    })

    const gone = new Set(
        remove.filter((id) => {
            const isChanged = is_undo && now.has(id) && !hasSameContent(now.get(id), before.get(id))
            if (isChanged) kept.add(id)
            return now.has(id) && !isChanged
        }),
    )
    const savedIds = byId(saved)
    const others = items.filter(({ plan_item_id }) => !savedIds.has(plan_item_id))
    if (is_undo) keepNeeded([...others, ...saved], gone, kept, now)
    else takeAlong(others, gone, now)

    return {
        items: applyChange(items, { upsert: saved, remove: [...gone] }),
        kept: [...kept],
        removed: items.filter(({ plan_item_id }) => gone.has(plan_item_id)),
    }
}

/** Undo leaves a page that something is still on, and an item that an arrow is still tied to. */
function keepNeeded(
    items: readonly BoardItem[],
    gone: Set<string>,
    kept: Set<string>,
    now: ReadonlyMap<string, BoardItem>,
) {
    const staying = items.filter(({ plan_item_id }) => !gone.has(plan_item_id))
    // An array visits what is added while it is read.
    for (const { page_id, from_id, to_id } of staying)
        for (const id of [page_id, from_id, to_id]) {
            const needed = id ? now.get(id) : undefined
            if (!needed || needed.kind === "issue" || !gone.delete(needed.plan_item_id)) continue
            kept.add(needed.plan_item_id)
            staying.push(needed)
        }
}

/** The items of a removed page go with it, and so do the arrows of a removed item. */
function takeAlong(others: readonly BoardItem[], gone: Set<string>, now: ReadonlyMap<string, BoardItem>) {
    const isGone = (id: string | null) => id !== null && gone.has(id) && now.get(id)?.kind !== "issue"
    for (const { plan_item_id, kind, page_id } of others)
        if (kind !== "issue" && isGone(page_id)) gone.add(plan_item_id)
    for (const { plan_item_id, from_id, to_id } of others) if (isGone(from_id) || isGone(to_id)) gone.add(plan_item_id)
}
