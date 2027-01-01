import type { TabItem } from "@denrei/kit/components/app/responsive"
import { EPIC_STATE_LABEL, type EpicData } from "@/features/issues"

type EpicState = EpicData["state"]

export const EPIC_ORDERS = ["target", "name", "progress"] as const
export type EpicOrder = (typeof EPIC_ORDERS)[number]

export const NO_LEAD = "none"

export const EPIC_TABS = ["in_progress", "planned", "done", "all", "trashed"] as const
export type EpicTab = (typeof EPIC_TABS)[number]

export const EPIC_TAB_ITEMS: readonly TabItem<EpicTab | "active">[] = [
    { value: "active", label: "Active" },
    { value: "in_progress", label: EPIC_STATE_LABEL.in_progress },
    { value: "planned", label: EPIC_STATE_LABEL.planned },
    { value: "done", label: EPIC_STATE_LABEL.done },
    { value: "all", label: "All epics" },
    { value: "trashed", label: "Trashed" },
]

const EPIC_TAB_STATES: Record<Exclude<EpicTab, "all" | "trashed"> | "active", readonly EpicState[]> = {
    active: ["planned", "in_progress"],
    in_progress: ["in_progress"],
    planned: ["planned"],
    done: ["done"],
}

export type EpicsSearch = {
    state?: EpicTab
    lead?: string
    orderBy?: Exclude<EpicOrder, "target">
}

const NO_TARGET_DATE = "9999"

export function parseEpicsSearch(search: Record<string, unknown>): EpicsSearch {
    return {
        state: EPIC_TABS.includes(search.state as EpicTab) ? (search.state as EpicTab) : undefined,
        lead: typeof search.lead === "string" && search.lead ? search.lead : undefined,
        orderBy: search.orderBy === "name" || search.orderBy === "progress" ? search.orderBy : undefined,
    }
}

export const EPIC_TAB_EMPTY_TITLES: Record<EpicTab | "active", string> = {
    active: "No active epics",
    in_progress: "No epics in progress",
    planned: "No planned epics",
    done: "No done epics",
    all: "No epics to show",
    trashed: "Trash is empty",
}

export function hasEpicFilters(search: EpicsSearch): boolean {
    return search.lead !== undefined
}

function completion(epic: EpicData): number {
    return epic.counted_issues > 0 ? epic.completed_issues / epic.counted_issues : 0
}

const byName = (a: EpicData, b: EpicData) => a.title.localeCompare(b.title)

export function visibleEpics(epics: readonly EpicData[], search: EpicsSearch): readonly EpicData[] {
    const { state, lead, orderBy } = search
    const tabStates = state === "all" || state === "trashed" ? undefined : EPIC_TAB_STATES[state ?? "active"]
    const matching = epics.filter(
        (epic) =>
            (!tabStates || tabStates.includes(epic.state)) &&
            (!lead || (lead === NO_LEAD ? epic.lead_id === null : epic.lead_id === lead)),
    )
    if (state === "trashed") return matching
    if (orderBy === "name") return [...matching].sort(byName)
    if (orderBy === "progress") return [...matching].sort((a, b) => completion(b) - completion(a) || byName(a, b))
    return [...matching].sort(
        (a, b) => (a.target_date ?? NO_TARGET_DATE).localeCompare(b.target_date ?? NO_TARGET_DATE) || byName(a, b),
    )
}
