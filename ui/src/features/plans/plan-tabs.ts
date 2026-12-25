import type { TabItem } from "@denrei/kit/components/app/responsive"
import type { PlanTab } from "@/commands"

export const PLAN_TABS: readonly TabItem<PlanTab>[] = [
    { value: "board", label: "Board" },
    { value: "design", label: "Design" },
    { value: "outline", label: "Outline" },
    { value: "facts", label: "Facts" },
    { value: "scratchpad", label: "Scratchpad" },
]

/** The board has no `tab` in the address. */
export type PlanSearch = { tab?: PlanTab; zen?: true }

export function parsePlanSearch(search: Record<string, unknown>): PlanSearch {
    const tab = PLAN_TABS.find(({ value }) => value === search.tab)?.value
    return { tab: tab === "board" ? undefined : tab, zen: search.zen === true || undefined }
}
