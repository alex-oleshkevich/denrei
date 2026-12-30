import { isRealLink, waitingFor } from "../plan-order"
import {
    type BlockersEdit,
    type NewPlanItem,
    type PlanActions,
    type PlanIssue,
    type PlanItemChange,
    type PlanView,
    withItem,
} from "../plans-data"
import { makeStep, type PlanStep } from "./board-history"

type IssueText = Pick<PlanIssue, "title" | "description" | "criteria">
type FieldName = keyof IssueText | "is_later" | "epic_item_id"
type IssueFields = Partial<Pick<PlanIssue, FieldName>>
type Turn = { from: IssueFields; to: IssueFields; add: readonly string[]; drop: readonly string[] }

const NO_BLOCKERS: BlockersEdit = { add: [], remove: [] }

const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

const hasText = (issue: PlanIssue, { title, description, criteria }: IssueText) =>
    isSame([issue.title, issue.description, issue.criteria], [title, description, criteria])

/**
 * Changes of the plan that the board makes, each with its way back for Undo. A step can run after its board has closed,
 * and right after another step of the same edit, so it never reads what a board has drawn.
 */
export function createPlanSteps(planId: string, planActions: PlanActions) {
    const plan = (): Pick<PlanView, "issues" | "epics"> => planActions.shown(planId) ?? { issues: [], epics: [] }
    const issueOf = (id: string) => plan().issues.find(({ plan_item_id }) => plan_item_id === id)
    const epicOf = (id: string) => plan().epics.find(({ plan_item_id }) => plan_item_id === id)
    const isThere = (id: string) => issueOf(id) !== undefined || epicOf(id) !== undefined
    const removeNow = async (id: string) => !isThere(id) || planActions.removeItem(planId, id)

    /** An issue that Create made real, or that someone wrote in, is not taken away. */
    const isIssueKept = (id: string, text: IssueText) => {
        const issue = issueOf(id)
        return issue !== undefined && (issue.issue !== null || !hasText(issue, text))
    }

    /** `description` is what the same edit writes in the new issue. */
    const addStep = (item: NewPlanItem, description = "") => {
        const { plan_item_id: id, title } = item
        return makeStep(
            id,
            () => planActions.addItem(planId, item),
            () => planActions.restoreItem(planId, id, (now) => (isThere(id) ? now : withItem(now, item))),
            () => removeNow(id),
            (direction, { ids, keptIds }) => {
                if (direction === "forward") return false
                if (item.kind === "issue") return isIssueKept(id, { title, description, criteria: [] })
                const isLeft = ({ plan_item_id }: PlanIssue) => !ids.has(plan_item_id) || keptIds.has(plan_item_id)
                const hasMore = plan().issues.some((issue) => issue.epic_item_id === id && isLeft(issue))
                return hasMore || Boolean(epicOf(id)?.epic)
            },
        )
    }

    /**
     * What is still to change. It leaves the fields and the blockers that someone else changed since. `isComing` says
     * that another step of the same edit brings an issue back.
     */
    const changeNow = (
        id: string,
        { from, to, add, drop }: Turn,
        isComing: (other_id: string) => boolean = () => false,
    ): PlanItemChange => {
        const issue = issueOf(id)
        if (!issue) return {}
        // The text of a created issue is changed on its own page.
        const names = (Object.keys(to) as FieldName[]).filter((name) => !issue.issue && isSame(issue[name], from[name]))
        const change: PlanItemChange = Object.fromEntries(names.map((name) => [name, to[name]]))

        const canLink = (other_id: string) => {
            const other = issueOf(other_id)
            return other ? !isRealLink(other, issue) : isComing(other_id)
        }
        const waiting = waitingFor(plan().issues, id)
        const added = add.filter(
            (other_id) => canLink(other_id) && !waiting.has(other_id) && !issue.blocked_by.includes(other_id),
        )
        const remove = drop.filter((other_id) => canLink(other_id) && issue.blocked_by.includes(other_id))
        return added.length + remove.length > 0 ? { ...change, blockers: { add: added, remove } } : change
    }

    const changeStep = (id: string, change: PlanItemChange): PlanStep => {
        const issue = issueOf(id)
        // An issue that this same edit adds is taken away whole, and comes back with its text.
        if (!issue) {
            const isDone = async () => true
            return makeStep(id, () => planActions.changeItem(planId, id, change), isDone, isDone)
        }

        const { blockers = NO_BLOCKERS, ...to } = change
        const from: IssueFields = Object.fromEntries(
            (Object.keys(to) as FieldName[]).map((name) => [name, issue[name]]),
        )
        const add = blockers.add.filter((other_id) => !issue.blocked_by.includes(other_id))
        const drop = blockers.remove.filter((other_id) => issue.blocked_by.includes(other_id))
        const turns: Record<"forward" | "back", Turn> = {
            forward: { from, to, add, drop },
            back: { from: to, to: from, add: drop, drop: add },
        }
        const turn = async (direction: "forward" | "back") => {
            const now = changeNow(id, turns[direction])
            return Object.keys(now).length === 0 || planActions.changeItem(planId, id, now)
        }
        return {
            id,
            run: () => turn("forward"),
            back: () => turn("back"),
            isKept: (direction, { ids, keptIds }) => {
                const isComing = (other_id: string) => ids.has(other_id) && !keptIds.has(other_id)
                return Object.keys(changeNow(id, turns[direction], isComing)).length === 0
            },
        }
    }

    const removeStep = (id: string): PlanStep => {
        const issue = issueOf(id)
        return {
            id,
            run: () => removeNow(id),
            back: () =>
                planActions.restoreItem(planId, id, (now) =>
                    isThere(id) || !issue ? now : { ...now, issues: [...now.issues, issue] },
                ),
            isKept: (direction) => direction === "forward" && issue !== undefined && isIssueKept(id, issue),
        }
    }

    return { addStep, changeStep, removeStep }
}
