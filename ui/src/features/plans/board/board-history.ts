import { toast } from "@denrei/kit/components/ui/toast"
import { type BoardChange, type BoardItem, invertChange } from "./board-data"
import type { BoardItems } from "./board-items"

const MAX_ENTRIES = 100

type Direction = "forward" | "back"

/** The items that the steps of one change touch, and the ones that Undo or Redo leaves. */
export type StepsTogether = { ids: ReadonlySet<string>; keptIds: ReadonlySet<string> }

/** A change of an issue or a screen, `id` on the board. Both ways resolve false when it did not go through. */
export type PlanStep = {
    id: string
    run: () => Promise<boolean>
    back: () => Promise<boolean>
    /** Undo and Redo skip a step that would lose what someone changed since. */
    isKept?: (direction: Direction, together: StepsTogether) => boolean
}

/** Makes something once. Redo brings back the same one. */
export function makeStep(
    id: string,
    make: PlanStep["run"],
    restore: PlanStep["run"],
    back: PlanStep["back"],
    isKept?: PlanStep["isKept"],
): PlanStep {
    let isMade = false
    return {
        id,
        run: () => {
            if (isMade) return restore()
            isMade = true
            return make()
        },
        back,
        isKept,
    }
}

type Entry = Record<Direction, BoardChange> & {
    order: number
    plan: readonly PlanStep[]
    /** Its last save. It resolves false when that did not go through. */
    saved: Promise<boolean>
}
type HistoryState = { canUndo: boolean; canRedo: boolean; isSaving: boolean }
type Stacks = {
    done: Entry[]
    undone: Entry[]
    /** The order of the last edit. */
    order: number
    saving: number
    /** Resolves when the last Undo or Redo has begun, so they begin in the order of the key presses. */
    begun: Promise<unknown>
    onChange: (state: HistoryState) => void
}

// Outside the pane, so a person can still undo after a look at another tab.
const stacksOfPlans = new Map<string, Stacks>()

const otherWay = (direction: Direction): Direction => (direction === "forward" ? "back" : "forward")
const inOrder = (plan: readonly PlanStep[], direction: Direction) =>
    direction === "forward" ? plan : [...plan].reverse()

/** Resolves to the steps that went through. */
const runPlan = async (plan: readonly PlanStep[], direction: Direction) => {
    const steps = inOrder(plan, direction)
    const areDone = await Promise.all(steps.map((step) => (direction === "forward" ? step.run() : step.back())))
    return plan.filter((step) => areDone[steps.indexOf(step)])
}

function keptSteps(plan: readonly PlanStep[], direction: Direction): ReadonlySet<PlanStep> {
    const ids = new Set(plan.map(({ id }) => id))
    const kept = new Set<PlanStep>()
    const keptIds = new Set<string>()
    for (const step of inOrder(plan, direction)) {
        if (!step.isKept?.(direction, { ids, keptIds })) continue
        kept.add(step)
        keptIds.add(step.id)
    }
    return kept
}

const take = (stack: Entry[], entry: Entry) => {
    const index = stack.indexOf(entry)
    if (index >= 0) stack.splice(index, 1)
}

/** What went also has what this browser did not know of, and the way back brings all of it. */
function rememberRemoved(entry: Entry, direction: Direction, removed: readonly BoardItem[]) {
    if (removed.length === 0) return
    const ids = new Set(removed.map(({ plan_item_id }) => plan_item_id))
    const [change, back] = [entry[direction], entry[otherWay(direction)]]
    entry[direction] = { ...change, remove: [...new Set([...change.remove, ...ids])] }
    entry[otherWay(direction)] = {
        ...back,
        upsert: [...back.upsert.filter(({ plan_item_id }) => !ids.has(plan_item_id)), ...removed],
    }
}

export function createBoardHistory(
    key: string,
    { items, save }: Pick<BoardItems, "items" | "save">,
    onChange: Stacks["onChange"],
    /** Undo or Redo is about to touch these. */
    onMove: (ids: readonly string[], change: BoardChange) => void,
) {
    const stacks: Stacks = stacksOfPlans.get(key) ?? {
        done: [],
        undone: [],
        order: 0,
        saving: 0,
        begun: Promise.resolve(),
        onChange,
    }
    stacksOfPlans.set(key, stacks)
    const report = () =>
        stacks.onChange({
            canUndo: stacks.done.length > 0,
            canRedo: stacks.undone.length > 0,
            isSaving: stacks.saving > 0,
        })

    const run = async (entry: Entry, direction: Direction, is_undo: boolean) => {
        const kept = is_undo ? keptSteps(entry.plan, direction) : new Set<PlanStep>()
        const keptIds = new Set([...kept].map(({ id }) => id))
        const plan = entry.plan.filter((step) => !kept.has(step))
        const { upsert, remove } = entry[direction]
        const change = {
            upsert,
            remove: remove.filter((id) => !keptIds.has(id)),
            was: entry[otherWay(direction)].upsert,
            is_undo,
        }

        stacks.saving += 1
        report()
        try {
            const done = runPlan(plan, direction)
            const saved = await save(
                change,
                done.then(({ length }) => length === plan.length),
            )
            if (!saved) {
                await runPlan(await done, otherWay(direction))
                return false
            }
            rememberRemoved(entry, direction, saved.removed)
            if (kept.size + saved.kept.length > 0) toast.add({ title: "Newer changes on the board were kept." })
            return true
        } finally {
            stacks.saving -= 1
            report()
        }
    }

    const move = async (from: Entry[], to: Entry[], direction: Direction) => {
        const entry = from.pop()
        if (!entry) return
        const { order } = stacks
        to.push(entry)
        report()

        // The save before this one still says what else went. When it failed, there is nothing to take back.
        const begun = Promise.all([entry.saved, stacks.begun]).then(([wasSaved]) => {
            if (!wasSaved) return undefined
            const { upsert, remove } = entry[direction]
            onMove(
                [...upsert.map(({ plan_item_id }) => plan_item_id), ...remove, ...entry.plan.map(({ id }) => id)],
                entry[direction],
            )
            return { saved: run(entry, direction, true) }
        })
        stacks.begun = begun.catch(() => undefined)
        const saved = begun.then((move) => move?.saved ?? false)
        entry.saved = saved
        if ((await saved) || !(await begun)) return

        // A press since then may have moved it on, and that one does nothing now.
        take(stacks.done, entry)
        take(stacks.undone, entry)
        entry.saved = Promise.resolve(true)
        // An edit since then has ended what could be redone.
        if (from === stacks.done || stacks.order === order) from.push(entry)
        // Several can fail at once, and each goes back to where it was.
        from.sort((a, b) => (from === stacks.done ? a.order - b.order : b.order - a.order))
        report()
    }

    return {
        /** The board that is open hears of the saves, also of the ones that began before it was. */
        attach: () => {
            stacks.onChange = onChange
            report()
        },
        edit: async (forward: BoardChange, plan: readonly PlanStep[] = []) => {
            stacks.order += 1
            const entry: Entry = {
                forward,
                back: invertChange(items(), forward),
                plan,
                order: stacks.order,
                saved: Promise.resolve(true),
            }
            stacks.done.push(entry)
            if (stacks.done.length > MAX_ENTRIES) stacks.done.shift()
            stacks.undone.length = 0
            entry.saved = run(entry, "forward", false)
            const isSaved = await entry.saved
            if (!isSaved) {
                take(stacks.done, entry)
                take(stacks.undone, entry)
                report()
            }
            return isSaved
        },
        undo: () => move(stacks.done, stacks.undone, "back"),
        redo: () => move(stacks.undone, stacks.done, "forward"),
    }
}
