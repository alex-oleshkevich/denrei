import type { NewPlanItem, PlanActions, PlanIssue, PlanItemChange } from "../plans-data"
import { makeStep, type PlanStep } from "./board-history"

/** Changes of the plan that the board makes, each with its way back for Undo. */
export function createPlanSteps(
    planId: string,
    planActions: PlanActions,
    issueOf: (id: string) => PlanIssue | undefined,
) {
    const addStep = (item: NewPlanItem) =>
        makeStep(
            item.plan_item_id,
            () => planActions.addItem(planId, item),
            () => planActions.restoreItem(planId, item.plan_item_id),
            () => planActions.removeItem(planId, item.plan_item_id),
        )
    const changeStep = (id: string, change: PlanItemChange): PlanStep => {
        const issue = issueOf(id)
        const before =
            issue && Object.fromEntries(Object.keys(change).map((field) => [field, issue[field as keyof PlanIssue]]))
        return {
            id,
            run: () => planActions.changeItem(planId, id, change),
            // An issue that this same edit adds is taken away whole.
            back: async () => !before || planActions.changeItem(planId, id, before),
        }
    }
    const removeStep = (id: string): PlanStep => ({
        id,
        run: () => planActions.removeItem(planId, id),
        back: () => planActions.restoreItem(planId, id),
    })

    return { addStep, changeStep, removeStep }
}
