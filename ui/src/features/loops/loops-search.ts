import type { TabItem } from "@denrei/kit/components/app/responsive"
import type { ProjectData } from "@/features/projects"
import type { LoopSummary } from "./loops-data"

type LoopsTab = "mine" | "all"
export type LoopStatusFilter = "on" | "off"

export const LOOP_TAB_ITEMS: readonly TabItem<LoopsTab>[] = [
    { value: "mine", label: "Mine" },
    { value: "all", label: "All" },
]

export type LoopsSearch = { owner?: "all"; status?: LoopStatusFilter }

export function parseLoopsSearch(search: Record<string, unknown>): LoopsSearch {
    return {
        owner: search.owner === "all" ? "all" : undefined,
        status: search.status === "on" || search.status === "off" ? search.status : undefined,
    }
}

export type LoopSearch = { tab?: "runs" }

export const parseLoopSearch = (search: Record<string, unknown>): LoopSearch => ({
    tab: search.tab === "runs" ? "runs" : undefined,
})

export const tabOf = (search: LoopsSearch): LoopsTab => search.owner ?? "mine"

export const withTab = (search: LoopsSearch, tab: LoopsTab): LoopsSearch => ({
    ...search,
    owner: tab === "all" ? "all" : undefined,
})

export function filterLoops(
    loops: readonly LoopSummary[],
    search: LoopsSearch,
    query: string,
    viewerId: string,
): LoopSummary[] {
    const isOn = search.status === undefined ? undefined : search.status === "on"
    return loops.filter(
        (loop) =>
            (tabOf(search) === "all" || loop.owner.user_id === viewerId) &&
            (isOn === undefined || loop.enabled === isOn) &&
            loop.title.toLowerCase().includes(query),
    )
}

type LoopGroup = { group_id: string; project: ProjectData | null; loops: LoopSummary[] }

export function groupLoops(loops: readonly LoopSummary[]): LoopGroup[] {
    const groups = new Map<string, LoopGroup>()
    for (const loop of [...loops].sort((a, b) => a.title.localeCompare(b.title))) {
        const group_id = loop.project?.project_id ?? "workspace"
        const group = groups.get(group_id) ?? { group_id, project: loop.project, loops: [] }
        group.loops.push(loop)
        groups.set(group_id, group)
    }
    return [...groups.values()].sort(
        (a, b) =>
            Number(a.project !== null) - Number(b.project !== null) ||
            (a.project?.name ?? "").localeCompare(b.project?.name ?? ""),
    )
}
