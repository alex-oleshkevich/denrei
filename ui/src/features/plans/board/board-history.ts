import { toast } from "@denrei/kit/components/ui/toast"
import { type BoardChange, type BoardItem, invertChange } from "./board-data"
import type { BoardItems } from "./board-items"

const MAX_ENTRIES = 100

type Direction = "forward" | "back"

/**
 * False when it did not go through, and `kept` when the server left what someone changed since. A deletion is
 * `unanswered` when nobody knows whether it did.
 */
type StepResult = boolean | "kept" | "unanswered"

/** A change of an issue or inside a screen, `id` on the board. */
export type PlanStep = {
    id: string
    run: () => Promise<StepResult>
    back: () => Promise<StepResult>
    /** The way that takes something out of the plan. */
    deletes?: Direction
    /** Undo and Redo skip a step that has nothing left to change. `ids` are of all steps that go together. */
    isKept?: (direction: Direction, ids: ReadonlySet<string>) => boolean
}

/** Does something once. Redo can differ from the first time. */
export function makeStep(id: string, first: PlanStep["run"], again: PlanStep["run"], back: PlanStep["back"]): PlanStep {
    let isDone = false
    return {
        id,
        run: () => {
            if (isDone) return again()
            isDone = true
            return first()
        },
        back,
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

const runPlan = async (plan: readonly PlanStep[], direction: Direction) => {
    const steps = direction === "forward" ? plan : [...plan].reverse()
    const results = await Promise.all(steps.map((step) => (direction === "forward" ? step.run() : step.back())))
    const resultOf = (step: PlanStep) => results[steps.indexOf(step)]
    return {
        /** What to take back when the board change fails. To restore what was not deleted after all changes nothing. */
        ran: plan.filter((step) => resultOf(step) === true || resultOf(step) === "unanswered"),
        /** The items that stay. Nothing when a step failed. */
        keptIds: results.some((result) => !result || result === "unanswered")
            ? undefined
            : new Set(plan.filter((step) => resultOf(step) === "kept").map(({ id }) => id)),
    }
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
        const ids = new Set(entry.plan.map(({ id }) => id))
        const plan = is_undo ? entry.plan.filter((step) => !step.isKept?.(direction, ids)) : entry.plan
        const change = { ...entry[direction], was: entry[otherWay(direction)].upsert, is_undo }

        stacks.saving += 1
        report()
        try {
            const planned = runPlan(plan, direction)
            const saved = await save(
                change,
                planned.then(({ keptIds }) => keptIds),
            )
            if (!saved || saved === "unanswered") {
                const way = otherWay(direction)
                // The board may have the change after all, and then the plan holds the only copy of what moved there.
                const steps = (await planned).ran.filter((step) => saved !== "unanswered" || step.deletes !== way)
                await runPlan(steps, way)
                return false
            }
            rememberRemoved(entry, direction, saved.removed)
            if (plan.length < entry.plan.length || saved.kept.length > 0)
                toast.add({ title: "Newer changes on the board were kept." })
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
