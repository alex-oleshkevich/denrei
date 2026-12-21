import { CLOSED_CATEGORIES, type IssueData, priorityRank, type StatusData } from "./issues-data"
import type { GroupBy, OrderBy } from "./view-search"

export const UNASSIGNED = "unassigned"
export const NO_LABEL = "no-label"
export const NO_EPIC = "no-epic"
export const NO_RELEASE = "no-release"
export const NO_APP = "no-app"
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
    releaseIds?: readonly string[]
    appIds?: readonly string[]
}

const byUpdated = (a: IssueData, b: IssueData) => b.updated_at.localeCompare(a.updated_at)
const byCreated = (a: IssueData, b: IssueData) => b.created_at.localeCompare(a.created_at) || b.number - a.number

const comparators: Record<OrderBy, (a: IssueData, b: IssueData) => number> = {
    priority: (a, b) => priorityRank(a.priority) - priorityRank(b.priority) || byUpdated(a, b),
    updated: byUpdated,
    created: byCreated,
}

type GroupedIds = Record<"label" | "epic" | "release" | "app", readonly string[]>

type KnownIds = Record<keyof GroupedIds, ReadonlySet<string>>

const oneKnown = (id: string | null, known: ReadonlySet<string>, none: string) => [id && known.has(id) ? id : none]

function allKnown(ids: readonly string[], known: ReadonlySet<string>, none: string) {
    const own = ids.filter((id) => known.has(id))
    return own.length > 0 ? own : [none]
}

function groupIdsOf(issue: IssueData, groupBy: GroupBy, known: KnownIds) {
    if (groupBy === "status") return [issue.status_id]
    if (groupBy === "priority") return [String(issue.priority)]
    if (groupBy === "assignee") return [issue.assignee_id ?? UNASSIGNED]
    if (groupBy === "label") return allKnown(issue.label_ids, known.label, NO_LABEL)
    if (groupBy === "epic") return oneKnown(issue.epic_id, known.epic, NO_EPIC)
    if (groupBy === "release") return oneKnown(issue.release_id, known.release, NO_RELEASE)
    if (groupBy === "app") return allKnown(issue.app_ids, known.app, NO_APP)
    return [NO_GROUP]
}

function groupOrder(
    groupBy: GroupBy,
    statuses: readonly StatusData[],
    assigneeIds: readonly string[],
    ids: GroupedIds,
) {
    if (groupBy === "status") return statuses.map((status) => status.status_id)
    if (groupBy === "priority") return PRIORITY_GROUP_ORDER.map(String)
    if (groupBy === "assignee") return [...assigneeIds, UNASSIGNED]
    if (groupBy === "label") return [...ids.label, NO_LABEL]
    if (groupBy === "epic") return [...ids.epic, NO_EPIC]
    if (groupBy === "release") return [...ids.release, NO_RELEASE]
    if (groupBy === "app") return [...ids.app, NO_APP]
    return [NO_GROUP]
}

export function groupIssues(
    issues: readonly IssueData[],
    statuses: readonly StatusData[],
    assigneeIds: readonly string[],
    {
        groupBy = "status",
        orderBy = "priority",
        completed,
        keepEmpty,
        labelIds = [],
        epicIds = [],
        releaseIds = [],
        appIds = [],
    }: IssueGrouping = {},
): IssueGroup[] {
    const closedStatusIds = new Set(
        statuses.filter((status) => CLOSED_CATEGORIES.includes(status.category)).map((status) => status.status_id),
    )
    const ids: GroupedIds = { label: labelIds, epic: epicIds, release: releaseIds, app: appIds }
    const known: KnownIds = {
        label: new Set(labelIds),
        epic: new Set(epicIds),
        release: new Set(releaseIds),
        app: new Set(appIds),
    }
    const buckets = new Map<string, IssueData[]>()
    const visible = completed === false ? issues.filter((issue) => !closedStatusIds.has(issue.status_id)) : issues
    for (const issue of [...visible].sort(comparators[orderBy])) {
        for (const id of groupIdsOf(issue, groupBy, known)) {
            const bucket = buckets.get(id)
            if (bucket) bucket.push(issue)
            else buckets.set(id, [issue])
        }
    }
    const order = groupOrder(groupBy, statuses, assigneeIds, ids)
    const unlisted = [...buckets.keys()].filter((group_id) => !order.includes(group_id))
    return [...order, ...unlisted].flatMap((group_id) => {
        const bucket = buckets.get(group_id)
        if (bucket) return [{ group_id, issues: bucket }]
        return keepEmpty ? [{ group_id, issues: [] }] : []
    })
}
