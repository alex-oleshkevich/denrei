import type { CriterionEdit, PlanIssue, PlanItemChange, PlanView } from "./plans-data"

type Item = { plan_item_id: string }

export const issuesIn = (plan: Pick<PlanView, "issues">, epic_item_id: string, is_later: boolean) =>
    plan.issues.filter((issue) => issue.epic_item_id === epic_item_id && issue.is_later === is_later)

/** Puts an item at a place among its peers, or leaves it where it is when no place is given. */
function place<Row extends Item>(rows: readonly Row[], row: Row, isPeer: (other: Row) => boolean, position?: number) {
    if (position === undefined)
        return rows.map((other) => (other.plan_item_id === row.plan_item_id ? { ...other, ...row } : other))
    const others = rows.filter((other) => other.plan_item_id !== row.plan_item_id)
    const next = others.filter(isPeer)[position]
    const index = next ? others.indexOf(next) : others.length
    return [...others.slice(0, index), row, ...others.slice(index)]
}

/** A changed text waits for the server, so its field keeps what the person typed if the server refuses. */
function withCriterion(criteria: string[], { was, text }: CriterionEdit) {
    if (was === undefined) return text === undefined ? criteria : [...criteria, text]
    if (text !== undefined) return criteria
    const at = criteria.indexOf(was)
    return criteria.filter((_, index) => index !== at)
}

export function changeItem(plan: PlanView, plan_item_id: string, change: PlanItemChange): PlanView {
    const { position, criterion, blockers, ...fields } = change
    const issue = plan.issues.find((item) => item.plan_item_id === plan_item_id)
    if (issue) {
        const next = { ...issue, ...fields }
        if (criterion) next.criteria = withCriterion(issue.criteria, criterion)
        if (blockers) {
            const left = issue.blocked_by.filter((id) => !blockers.remove.includes(id))
            next.blocked_by = [...left, ...blockers.add.filter((id) => !left.includes(id))]
        }
        const isPeer = (other: PlanIssue) =>
            other.epic_item_id === next.epic_item_id && other.is_later === next.is_later
        const end = isPeer(issue) ? undefined : plan.issues.length
        return { ...plan, issues: place(plan.issues, next, isPeer, position ?? end) }
    }

    const epic = plan.epics.find((item) => item.plan_item_id === plan_item_id)
    return epic ? { ...plan, epics: place(plan.epics, { ...epic, ...fields }, () => true, position) } : plan
}

/** An epic takes its issues along, and nothing waits for an issue that is gone. */
export function removeItem(plan: PlanView, plan_item_id: string): PlanView {
    const issues = plan.issues.filter(
        (issue) => issue.plan_item_id !== plan_item_id && issue.epic_item_id !== plan_item_id,
    )
    const left = new Set(issues.map((issue) => issue.plan_item_id))
    return {
        ...plan,
        epics: plan.epics.filter((epic) => epic.plan_item_id !== plan_item_id),
        issues: issues.map((issue) => ({ ...issue, blocked_by: issue.blocked_by.filter((id) => left.has(id)) })),
    }
}

/** Between two created issues their relation counts, which changes on the issues. */
export const isRealLink = (from: Pick<PlanIssue, "issue">, to: Pick<PlanIssue, "issue">) =>
    from.issue !== null && to.issue !== null

/** The issue itself and every issue that waits for it, directly or through others. */
export function waitingFor(issues: readonly PlanIssue[], plan_item_id: string): ReadonlySet<string> {
    const waiting = new Set([plan_item_id])
    // A set visits what is added while it is read.
    for (const id of waiting) {
        for (const issue of issues) if (issue.blocked_by.includes(id)) waiting.add(issue.plan_item_id)
    }
    return waiting
}

export function createBlockerOf({ issues }: Pick<PlanView, "issues">): string | undefined {
    const drafts = issues.filter(({ issue }) => issue === null)
    if (drafts.some(({ is_later }) => !is_later)) return undefined
    if (drafts.length > 0) return "Move an issue to Now first."
    return issues.length > 0 ? "Every issue is already created." : "Add an issue first."
}

export type DropTarget =
    | { kind: "issue"; plan_item_id: string; edge: "before" | "after" }
    | { kind: "top" | "bottom"; epic_item_id: string; is_later: boolean }

/** The change that puts a dragged issue at a drop target, or nothing when it is already there. */
export function dropChange(plan: PlanView, plan_item_id: string, target: DropTarget): PlanItemChange | undefined {
    const issue = plan.issues.find((item) => item.plan_item_id === plan_item_id)
    const over = target.kind === "issue" ? plan.issues.find((i) => i.plan_item_id === target.plan_item_id) : target
    if (!issue || !over || (target.kind === "issue" && target.plan_item_id === plan_item_id)) return undefined

    const { epic_item_id, is_later } = over
    const list = issuesIn(plan, epic_item_id, is_later)
    const others = list.filter((other) => other !== issue)
    const position =
        target.kind === "issue"
            ? others.findIndex((other) => other.plan_item_id === target.plan_item_id) + Number(target.edge === "after")
            : target.kind === "top"
              ? 0
              : others.length
    return list.indexOf(issue) === position ? undefined : { epic_item_id, is_later, position }
}
