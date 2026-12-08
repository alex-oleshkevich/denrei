export const LAYOUTS = ["list", "board"] as const
export const GROUP_BY = ["status", "assignee", "priority", "label", "epic", "none"] as const
export const ORDER_BY = ["priority", "updated", "created"] as const
export const DISPLAY_PROPERTIES = ["labels", "updated"] as const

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
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
    return allowed.includes(value as T) ? (value as T) : undefined
}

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
    }
}
