import type { TabItem } from "@denrei/kit/components/app/responsive"
import { UNASSIGNED } from "./issue-groups"
import type { IssueData, StatusCategory, StatusData } from "./issues-data"

export const LAYOUTS = ["list", "board"] as const
export const GROUP_BY = ["status", "assignee", "priority", "label", "epic", "none"] as const
export const ORDER_BY = ["priority", "updated", "created"] as const
export const DISPLAY_PROPERTIES = ["labels", "updated"] as const

export const ISSUE_TABS = ["active", "backlog"] as const
const PRIORITIES = [0, 1, 2, 3, 4]

export type IssueTab = (typeof ISSUE_TABS)[number]
export type IssueLayout = (typeof LAYOUTS)[number]
export type GroupBy = (typeof GROUP_BY)[number]
export type OrderBy = (typeof ORDER_BY)[number]
export type DisplayProperty = (typeof DISPLAY_PROPERTIES)[number]

export type IssueViewSearch = {
    layout?: IssueLayout
    groupBy?: GroupBy
    orderBy?: OrderBy
    completed?: false
    hide?: DisplayProperty[]
    tab?: IssueTab
    assignee?: string
    priority?: number
    label?: string
}

export const ISSUE_TAB_ITEMS: readonly TabItem<IssueTab | "all">[] = [
    { value: "active", label: "Active" },
    { value: "backlog", label: "Backlog" },
    { value: "all", label: "All issues" },
]

export const ISSUE_TAB_CATEGORIES: Record<IssueTab, readonly StatusCategory[]> = {
    active: ["unstarted", "started"],
    backlog: ["backlog"],
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
    return allowed.includes(value as T) ? (value as T) : undefined
}

const nonEmptyString = (value: unknown) => (typeof value === "string" && value !== "" ? value : undefined)

export function parseIssueViewSearch(search: Record<string, unknown>): IssueViewSearch {
    const hide = Array.isArray(search.hide)
        ? DISPLAY_PROPERTIES.filter((property) => (search.hide as unknown[]).includes(property))
        : []
    return {
        layout: oneOf(search.layout, LAYOUTS),
        groupBy: oneOf(search.groupBy, GROUP_BY),
        orderBy: oneOf(search.orderBy, ORDER_BY),
        completed: search.completed === false ? false : undefined,
        hide: hide.length > 0 ? hide : undefined,
        tab: oneOf(search.tab, ISSUE_TABS),
        assignee: nonEmptyString(search.assignee),
        priority: PRIORITIES.includes(search.priority as number) ? (search.priority as number) : undefined,
        label: nonEmptyString(search.label),
    }
}

export const hasIssueFilters = ({ tab, assignee, priority, label }: IssueViewSearch) =>
    tab !== undefined || assignee !== undefined || priority !== undefined || label !== undefined

export const clearIssueFilters = (search: IssueViewSearch): IssueViewSearch => ({
    ...search,
    tab: undefined,
    assignee: undefined,
    priority: undefined,
    label: undefined,
})

export function filterIssues(
    issues: readonly IssueData[],
    statuses: readonly StatusData[],
    { tab, assignee, priority, label }: IssueViewSearch,
): readonly IssueData[] {
    const tabStatusIds = tab
        ? new Set(
              statuses.filter(({ category }) => ISSUE_TAB_CATEGORIES[tab].includes(category)).map((s) => s.status_id),
          )
        : undefined
    return issues.filter(
        (issue) =>
            (!tabStatusIds || tabStatusIds.has(issue.status_id)) &&
            (assignee === undefined || (issue.assignee_id ?? UNASSIGNED) === assignee) &&
            (priority === undefined || issue.priority === priority) &&
            (label === undefined || issue.label_ids.includes(label)),
    )
}
