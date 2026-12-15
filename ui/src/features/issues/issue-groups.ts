import { CLOSED_CATEGORIES, type IssueData, priorityRank, type StatusData } from "./issues-data"
import type { GroupBy, OrderBy } from "./view-search"

export const UNASSIGNED = "unassigned"
export const NO_LABEL = "no-label"
export const NO_EPIC = "no-epic"
const NO_GROUP = "all"
const PRIORITY_GROUP_ORDER = [1, 2, 3, 4, 0]

export type IssueGroup = { group_id: string; issues: IssueData[] }

export type IssueGrouping = {
    groupBy?: GroupBy
    orderBy?: OrderBy
    completed?: false
    keepEmpty?: boolean
    labelIds?: readonly string[]
    epicIds?: readonly string[]
}

const byUpdated = (a: IssueData, b: IssueData) => b.updated_at.localeCompare(a.updated_at)
const byCreated = (a: IssueData, b: IssueData) => b.created_at.localeCompare(a.created_at) || b.number - a.number

const comparators: Record<OrderBy, (a: IssueData, b: IssueData) => number> = {
    priority: (a, b) => priorityRank(a.priority) - priorityRank(b.priority) || byUpdated(a, b),
    updated: byUpdated,
    created: byCreated,
}

function groupIdsOf(issue: IssueData, groupBy: GroupBy, labelIds: ReadonlySet<string>, epicIds: ReadonlySet<string>) {
    if (groupBy === "status") return [issue.status_id]
    if (groupBy === "priority") return [String(issue.priority)]
    if (groupBy === "assignee") return [issue.assignee_id ?? UNASSIGNED]
    if (groupBy === "label") {
        const own = issue.label_ids.filter((label_id) => labelIds.has(label_id))
        return own.length > 0 ? own : [NO_LABEL]
    }
    if (groupBy === "epic") return [issue.epic_id && epicIds.has(issue.epic_id) ? issue.epic_id : NO_EPIC]
    return [NO_GROUP]
}

function groupOrder(
    groupBy: GroupBy,
    statuses: readonly StatusData[],
    assigneeIds: readonly string[],
    labelIds: readonly string[],
    epicIds: readonly string[],
) {
    if (groupBy === "status") return statuses.map((status) => status.status_id)
    if (groupBy === "priority") return PRIORITY_GROUP_ORDER.map(String)
    if (groupBy === "assignee") return [...assigneeIds, UNASSIGNED]
    if (groupBy === "label") return [...labelIds, NO_LABEL]
    if (groupBy === "epic") return [...epicIds, NO_EPIC]
    return [NO_GROUP]
}

export function groupIssues(
    issues: readonly IssueData[],
    statuses: readonly StatusData[],
    assigneeIds: readonly string[],
    { groupBy = "status", orderBy = "priority", completed, keepEmpty, labelIds = [], epicIds = [] }: IssueGrouping = {},
): IssueGroup[] {
    const closedStatusIds = new Set(
        statuses.filter((status) => CLOSED_CATEGORIES.includes(status.category)).map((status) => status.status_id),
    )
    const knownLabelIds = new Set(labelIds)
    const knownEpicIds = new Set(epicIds)
    const buckets = new Map<string, IssueData[]>()
    const visible = completed === false ? issues.filter((issue) => !closedStatusIds.has(issue.status_id)) : issues
    for (const issue of [...visible].sort(comparators[orderBy])) {
        for (const id of groupIdsOf(issue, groupBy, knownLabelIds, knownEpicIds)) {
            const bucket = buckets.get(id)
            if (bucket) bucket.push(issue)
            else buckets.set(id, [issue])
        }
    }
    const order = groupOrder(groupBy, statuses, assigneeIds, labelIds, epicIds)
    const unlisted = [...buckets.keys()].filter((group_id) => !order.includes(group_id))
    return [...order, ...unlisted].flatMap((group_id) => {
        const bucket = buckets.get(group_id)
        if (bucket) return [{ group_id, issues: bucket }]
        return keepEmpty ? [{ group_id, issues: [] }] : []
    })
}
