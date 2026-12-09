import type { TabItem } from "@denrei/kit/components/app/responsive"
import { EPIC_STATE_LABEL, type EpicData } from "@/features/issues"

type EpicState = EpicData["state"]

export const EPIC_ORDERS = ["target", "name", "progress"] as const
export type EpicOrder = (typeof EPIC_ORDERS)[number]

export const NO_LEAD = "none"

export const EPIC_TAB_ITEMS: readonly TabItem<EpicState | "all">[] = [
    { value: "all", label: "All epics" },
    { value: "in_progress", label: EPIC_STATE_LABEL.in_progress },
    { value: "planned", label: EPIC_STATE_LABEL.planned },
    { value: "done", label: EPIC_STATE_LABEL.done },
]

export type EpicsSearch = {
    state?: EpicState
    lead?: string
    orderBy?: Exclude<EpicOrder, "target">
}

const EPIC_STATES: readonly unknown[] = ["in_progress", "planned", "done"]
const NO_TARGET_DATE = "9999"

export function parseEpicsSearch(search: Record<string, unknown>): EpicsSearch {
    return {
        state: EPIC_STATES.includes(search.state) ? (search.state as EpicState) : undefined,
        lead: typeof search.lead === "string" && search.lead ? search.lead : undefined,
        orderBy: search.orderBy === "name" || search.orderBy === "progress" ? search.orderBy : undefined,
    }
}

export function hasEpicFilters(search: EpicsSearch): boolean {
    return Boolean(search.state || search.lead)
}

function completion(epic: EpicData): number {
    return epic.counted_issues > 0 ? epic.completed_issues / epic.counted_issues : 0
}

const byName = (a: EpicData, b: EpicData) => a.title.localeCompare(b.title)

export function visibleEpics(epics: readonly EpicData[], search: EpicsSearch): readonly EpicData[] {
    const { state, lead, orderBy } = search
    const matching = epics.filter(
        (epic) =>
            (!state || epic.state === state) &&
            (!lead || (lead === NO_LEAD ? epic.lead_id === null : epic.lead_id === lead)),
    )
    if (orderBy === "name") return [...matching].sort(byName)
    if (orderBy === "progress") return [...matching].sort((a, b) => completion(b) - completion(a) || byName(a, b))
    return [...matching].sort(
        (a, b) => (a.target_date ?? NO_TARGET_DATE).localeCompare(b.target_date ?? NO_TARGET_DATE) || byName(a, b),
    )
}
