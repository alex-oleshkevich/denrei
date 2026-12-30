import type { TabItem } from "@denrei/kit/components/app/responsive"
import type { PlanTab } from "@/commands"

const PAGE_ID_LENGTH = 36

export const PLAN_TABS: readonly TabItem<PlanTab>[] = [
    { value: "board", label: "Board" },
    { value: "outline", label: "Outline" },
    { value: "facts", label: "Facts" },
    { value: "scratchpad", label: "Scratchpad" },
]

/** The board has no `tab` in the address, and its first page no `page`. `chat` opens the chat once. */
export type PlanSearch = { tab?: PlanTab; page?: string; zen?: true; chat?: true }

export function parsePlanSearch(search: Record<string, unknown>): PlanSearch {
    const tab = PLAN_TABS.find(({ value }) => value === search.tab)?.value
    const page = typeof search.page === "string" ? search.page.slice(0, PAGE_ID_LENGTH) : undefined
    return {
        tab: tab === "board" ? undefined : tab,
        page,
        zen: search.zen === true || undefined,
        chat: search.chat === true || undefined,
    }
}
