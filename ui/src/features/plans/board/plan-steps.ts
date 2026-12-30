import { isRealLink, waitingFor } from "../plan-order"
import type { NewPlanItem, PlanActions, PlanIssue, PlanItemChange, PlanView } from "../plans-data"
import { makeStep, type PlanStep } from "./board-history"

type IssueText = Pick<PlanIssue, "title" | "description" | "criteria">
type FieldName = keyof IssueText | "is_later" | "epic_item_id"
type IssueFields = Partial<Pick<PlanIssue, FieldName>>
type Turn = { from: IssueFields; to: IssueFields; add: readonly string[]; drop: readonly string[] }

const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

const hasText = (issue: PlanIssue, { title, description, criteria }: IssueText) =>
    isSame([issue.title, issue.description, issue.criteria], [title, description, criteria])

/** Changes of the plan that the board makes, each with its way back for Undo. */
export function createPlanSteps(planId: string, planActions: PlanActions, plan: () => PlanView) {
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
            () => planActions.restoreItem(planId, id),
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

    /** What is still to change. It leaves the fields and the blockers that someone else changed since. */
    const changeNow = (id: string, { from, to, add, drop }: Turn): PlanItemChange => {
        const issue = issueOf(id)
        if (!issue) return {}
        // The text of a created issue is changed on its own page.
        const names = (Object.keys(to) as FieldName[]).filter((name) => !issue.issue && isSame(issue[name], from[name]))
        const change: PlanItemChange = Object.fromEntries(names.map((name) => [name, to[name]]))

        const canLink = (other_id: string) => {
            const other = issueOf(other_id)
            return other !== undefined && !isRealLink(other, issue)
        }
        const waiting = waitingFor(plan().issues, id)
        const added = add.filter(
            (other_id) => canLink(other_id) && !waiting.has(other_id) && !issue.blocked_by.includes(other_id),
        )
        const left = issue.blocked_by.filter((other_id) => !drop.includes(other_id) || !canLink(other_id))
        const isChanged = added.length > 0 || left.length < issue.blocked_by.length
        return isChanged ? { ...change, blocked_by: [...left, ...added] } : change
    }

    const changeStep = (id: string, change: PlanItemChange): PlanStep => {
        const issue = issueOf(id)
        // An issue that this same edit adds is taken away whole, and comes back with its text.
        if (!issue) {
            const isDone = async () => true
            return makeStep(id, () => planActions.changeItem(planId, id, change), isDone, isDone)
        }

        const { blocked_by = issue.blocked_by, ...to } = change
        const from: IssueFields = Object.fromEntries(
            (Object.keys(to) as FieldName[]).map((name) => [name, issue[name]]),
        )
        const add = blocked_by.filter((other_id) => !issue.blocked_by.includes(other_id))
        const drop = issue.blocked_by.filter((other_id) => !blocked_by.includes(other_id))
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
            isKept: (direction) => Object.keys(changeNow(id, turns[direction])).length === 0,
        }
    }

    const removeStep = (id: string): PlanStep => {
        const issue = issueOf(id)
        return {
            id,
            run: () => removeNow(id),
            back: () => planActions.restoreItem(planId, id),
            isKept: (direction) => direction === "forward" && issue !== undefined && isIssueKept(id, issue),
        }
    }

    return { addStep, changeStep, removeStep }
}
