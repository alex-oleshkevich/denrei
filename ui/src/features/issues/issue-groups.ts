import type { IssueData, StatusData } from "./issues-data"
import { priorityRank } from "./issues-data"
import type { GroupBy, OrderBy } from "./view-search"

export const UNASSIGNED = "unassigned"
const NO_GROUP = "all"
const CLOSED_CATEGORIES: readonly StatusData["category"][] = ["completed", "canceled", "duplicate"]
const PRIORITY_GROUP_ORDER = [1, 2, 3, 4, 0]

export type IssueGroup = { group_id: string; issues: IssueData[] }

export type IssueGrouping = { groupBy?: GroupBy; orderBy?: OrderBy; completed?: false; keepEmpty?: boolean }

const byUpdated = (a: IssueData, b: IssueData) => b.updated_at.localeCompare(a.updated_at)
const byCreated = (a: IssueData, b: IssueData) => b.created_at.localeCompare(a.created_at) || b.number - a.number

const comparators: Record<OrderBy, (a: IssueData, b: IssueData) => number> = {
    priority: (a, b) => priorityRank(a.priority) - priorityRank(b.priority) || byUpdated(a, b),
    updated: byUpdated,
    created: byCreated,
}

export function groupIdOf(issue: IssueData, groupBy: GroupBy) {
    if (groupBy === "status") return issue.status_id
    if (groupBy === "priority") return String(issue.priority)
    if (groupBy === "assignee") return issue.assignee_id ?? UNASSIGNED
    return NO_GROUP
}

function groupOrder(groupBy: GroupBy, statuses: readonly StatusData[], assigneeIds: readonly string[]) {
    if (groupBy === "status") return statuses.map((status) => status.status_id)
    if (groupBy === "priority") return PRIORITY_GROUP_ORDER.map(String)
    if (groupBy === "assignee") return [...assigneeIds, UNASSIGNED]
    return [NO_GROUP]
}

export function groupIssues(
    issues: readonly IssueData[],
    statuses: readonly StatusData[],
    assigneeIds: readonly string[],
    { groupBy = "status", orderBy = "priority", completed, keepEmpty }: IssueGrouping = {},
): IssueGroup[] {
    const closedStatusIds = new Set(
        statuses.filter((status) => CLOSED_CATEGORIES.includes(status.category)).map((status) => status.status_id),
    )
    const buckets = new Map<string, IssueData[]>()
    const visible = completed === false ? issues.filter((issue) => !closedStatusIds.has(issue.status_id)) : issues
    for (const issue of [...visible].sort(comparators[orderBy])) {
        const id = groupIdOf(issue, groupBy)
        const bucket = buckets.get(id)
        if (bucket) bucket.push(issue)
        else buckets.set(id, [issue])
    }
    return groupOrder(groupBy, statuses, assigneeIds).flatMap((group_id) => {
        const bucket = buckets.get(group_id)
        if (bucket) return [{ group_id, issues: bucket }]
        return keepEmpty ? [{ group_id, issues: [] }] : []
    })
}
