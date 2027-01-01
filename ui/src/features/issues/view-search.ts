import type { TabItem } from "@denrei/kit/components/app/responsive"
import type { IssueData, StatusCategory, StatusData } from "./issues-data"

export const UNASSIGNED = "unassigned"
export const NO_RELEASE = "no-release"
export const NO_APP = "no-app"

export const LAYOUTS = ["list", "board"] as const
export const GROUP_BY = ["status", "assignee", "priority", "label", "epic", "release", "app", "none"] as const
export const ORDER_BY = ["priority", "updated", "created"] as const
export const DISPLAY_PROPERTIES = ["labels", "release", "app", "pull_request", "spend", "updated"] as const

export const ISSUE_TABS = ["in_progress", "backlog", "done", "all", "trashed"] as const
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
    release?: string
    app?: string
}

export const ISSUE_TAB_ITEMS: readonly TabItem<IssueTab | "active">[] = [
    { value: "active", label: "Active" },
    { value: "in_progress", label: "In progress" },
    { value: "backlog", label: "Backlog" },
    { value: "done", label: "Done" },
    { value: "all", label: "All issues" },
    { value: "trashed", label: "Trashed" },
]

export const ISSUE_TAB_EMPTY_TITLES: Record<IssueTab | "active", string> = {
    active: "No active issues",
    in_progress: "No issues in progress",
    backlog: "No issues in the backlog",
    done: "No done issues",
    all: "No issues to show",
    trashed: "Trash is empty",
}

export const ISSUE_TAB_CATEGORIES: Record<Exclude<IssueTab, "all" | "trashed"> | "active", readonly StatusCategory[]> =
    {
        active: ["unstarted", "started"],
        in_progress: ["started"],
        backlog: ["backlog"],
        done: ["completed"],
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
        release: nonEmptyString(search.release),
        app: nonEmptyString(search.app),
    }
}

export const hasIssueFilters = ({ assignee, priority, label, release, app }: IssueViewSearch) =>
    [assignee, priority, label, release, app].some((value) => value !== undefined)

export const clearIssueFilters = (search: IssueViewSearch): IssueViewSearch => ({
    ...search,
    tab: search.tab === "trashed" ? search.tab : undefined,
    assignee: undefined,
    priority: undefined,
    label: undefined,
    release: undefined,
    app: undefined,
})

export function filterIssues(
    issues: readonly IssueData[],
    statuses: readonly StatusData[],
    { tab, assignee, priority, label, release, app }: IssueViewSearch,
): readonly IssueData[] {
    const tabCategories = tab === "all" || tab === "trashed" ? undefined : ISSUE_TAB_CATEGORIES[tab ?? "active"]
    const tabStatusIds = tabCategories
        ? new Set(statuses.filter(({ category }) => tabCategories.includes(category)).map((s) => s.status_id))
        : undefined
    return issues.filter(
        (issue) =>
            (!tabStatusIds || tabStatusIds.has(issue.status_id)) &&
            (assignee === undefined || (issue.assignee_id ?? UNASSIGNED) === assignee) &&
            (priority === undefined || issue.priority === priority) &&
            (label === undefined || issue.label_ids.includes(label)) &&
            (release === undefined || (issue.release_id ?? NO_RELEASE) === release) &&
            (app === undefined || (app === NO_APP ? issue.app_ids.length === 0 : issue.app_ids.includes(app))),
    )
}
