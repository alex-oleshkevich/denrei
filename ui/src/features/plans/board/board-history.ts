import { type BoardChange, invertChange } from "./board-data"
import type { BoardItems } from "./board-items"

const MAX_ENTRIES = 100

/** A change of an issue or a screen, `id` on the board. Both ways resolve false when it did not go through. */
export type PlanStep = { id: string; run: () => Promise<boolean>; back: () => Promise<boolean> }

/** Makes something once. Redo brings back the same one. */
export function makeStep(
    id: string,
    make: PlanStep["run"],
    restore: PlanStep["run"],
    back: PlanStep["back"],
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
    }
}

type Entry = { forward: BoardChange; back: BoardChange; plan: readonly PlanStep[] }
type Stacks = { done: Entry[]; undone: Entry[] }
type Direction = "forward" | "back"

// Outside the pane, so a person can still undo after a look at another tab.
const stacksOfPlans = new Map<string, Stacks>()

/** Resolves to the steps that went through. */
const runPlan = async (plan: readonly PlanStep[], direction: Direction) => {
    const isForward = direction === "forward"
    const steps = isForward ? plan : [...plan].reverse()
    const areDone = await Promise.all(steps.map((step) => (isForward ? step.run() : step.back())))
    return plan.filter((step) => areDone[steps.indexOf(step)])
}

export function createBoardHistory(
    key: string,
    { items, save }: Pick<BoardItems, "items" | "save">,
    onChange: (can: { canUndo: boolean; canRedo: boolean }) => void,
    /** Undo or Redo is about to touch these. */
    onMove: (ids: readonly string[], change: BoardChange) => void,
) {
    const stacks = stacksOfPlans.get(key) ?? { done: [], undone: [] }
    stacksOfPlans.set(key, stacks)
    const report = () => onChange({ canUndo: stacks.done.length > 0, canRedo: stacks.undone.length > 0 })

    const run = async (entry: Entry, direction: Direction) => {
        const done = runPlan(entry.plan, direction)
        const planSaved = done.then(({ length }) => length === entry.plan.length)
        const isSaved = await save(entry[direction], planSaved)
        if (!isSaved) await runPlan(await done, direction === "forward" ? "back" : "forward")
        return isSaved
    }

    const move = async (from: Entry[], to: Entry[], direction: Direction) => {
        const entry = from.pop()
        if (!entry) return
        to.push(entry)
        report()
        const { upsert, remove } = entry[direction]
        onMove(
            [...upsert.map(({ plan_item_id }) => plan_item_id), ...remove, ...entry.plan.map(({ id }) => id)],
            entry[direction],
        )
        if (await run(entry, direction)) return
        if (to.includes(entry)) to.splice(to.indexOf(entry), 1)
        from.push(entry)
        report()
    }

    return {
        report,
        edit: async (forward: BoardChange, plan: readonly PlanStep[] = []) => {
            const entry = { forward, back: invertChange(items(), forward), plan }
            stacks.done.push(entry)
            if (stacks.done.length > MAX_ENTRIES) stacks.done.shift()
            stacks.undone.length = 0
            report()
            const isSaved = await run(entry, "forward")
            if (!isSaved && stacks.done.includes(entry)) {
                stacks.done.splice(stacks.done.indexOf(entry), 1)
                report()
            }
            return isSaved
        },
        undo: () => move(stacks.done, stacks.undone, "back"),
        redo: () => move(stacks.undone, stacks.done, "forward"),
    }
}
