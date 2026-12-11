import type { TabItem } from "@denrei/kit/components/app/responsive"
import { OPEN_STATUSES, type SessionStatus, type SessionSummary } from "./sessions-data"

const MAX_FILTER_LENGTH = 64

export type SessionTab = "open" | "asking" | "closed"

export const SESSION_TAB_ITEMS: readonly TabItem<SessionTab>[] = [
    { value: "open", label: "Open" },
    { value: "asking", label: "Asking" },
    { value: "closed", label: "Closed" },
]

const TAB_STATUSES: Record<SessionTab, readonly SessionStatus[]> = {
    open: OPEN_STATUSES,
    asking: ["asking"],
    closed: ["closed"],
}

export const NO_PROJECT = "none"

export type SessionsSearch = { status?: "asking" | "closed"; project?: string; agent?: string; started_by?: string }

const filterValue = (value: unknown) =>
    typeof value === "string" && value.length > 0 && value.length <= MAX_FILTER_LENGTH ? value : undefined

export function parseSessionsSearch(search: Record<string, unknown>): SessionsSearch {
    return {
        status: search.status === "asking" || search.status === "closed" ? search.status : undefined,
        project: filterValue(search.project),
        agent: filterValue(search.agent),
        started_by: filterValue(search.started_by),
    }
}

export const tabOf = (search: SessionsSearch): SessionTab => search.status ?? "open"

export const withTab = (search: SessionsSearch, tab: SessionTab): SessionsSearch => ({
    ...search,
    status: tab === "open" ? undefined : tab,
})

export function filterSessions(
    sessions: readonly SessionSummary[],
    search: SessionsSearch,
    query: string,
): SessionSummary[] {
    const statuses = TAB_STATUSES[tabOf(search)]
    const isInProject = (session: SessionSummary) =>
        search.project === NO_PROJECT ? session.project === null : session.project?.key === search.project

    return sessions.filter(
        (session) =>
            statuses.includes(session.status) &&
            (!search.project || isInProject(session)) &&
            (!search.agent || session.agent?.user_id === search.agent) &&
            (!search.started_by || session.started_by?.user_id === search.started_by) &&
            session.title.toLowerCase().includes(query),
    )
}
