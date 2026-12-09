import { arrayMove } from "@dnd-kit/sortable"
import type { PageSummaryData } from "./pages-data"

export type PageTreeRow = {
    page: PageSummaryData
    depth: number
    hasChildren: boolean
    siblings: readonly PageSummaryData[]
    index: number
}

type PageGroups = ReadonlyMap<string | null, PageSummaryData[]>

export function groupByParent(pages: readonly PageSummaryData[]): PageGroups {
    const loaded = new Set(pages.map((page) => page.page_id))
    const groups = new Map<string | null, PageSummaryData[]>()
    for (const page of pages) {
        const parent = page.parent_id && loaded.has(page.parent_id) ? page.parent_id : null
        const siblings = groups.get(parent)
        if (siblings) siblings.push(page)
        else groups.set(parent, [page])
    }
    for (const siblings of groups.values()) siblings.sort((a, b) => a.sort_order - b.sort_order)
    return groups
}

export function visibleRows(groups: PageGroups, expanded: ReadonlySet<string>): PageTreeRow[] {
    const rows: PageTreeRow[] = []
    const walk = (parent: string | null, depth: number) => {
        const siblings = groups.get(parent) ?? []
        siblings.forEach((page, index) => {
            const hasChildren = groups.has(page.page_id)
            rows.push({ page, depth, hasChildren, siblings, index })
            if (hasChildren && expanded.has(page.page_id)) walk(page.page_id, depth + 1)
        })
    }
    walk(null, 0)
    return rows
}

export function flatRows(pages: readonly PageSummaryData[]): PageTreeRow[] {
    return pages.map((page) => ({ page, depth: 0, hasChildren: false, siblings: [page], index: 0 }))
}

export function parentPath(page: PageSummaryData, byId: ReadonlyMap<string, PageSummaryData>): string | undefined {
    const titles: string[] = []
    for (let parent = byId.get(page.parent_id ?? ""); parent; parent = byId.get(parent.parent_id ?? "")) {
        titles.unshift(parent.title || "Untitled")
    }
    return titles.length ? titles.join(" › ") : undefined
}

export function subtreeIds(page_id: string, groups: PageGroups): Set<string> {
    const ids = new Set([page_id])
    for (const id of ids) for (const child of groups.get(id) ?? []) ids.add(child.page_id)
    return ids
}

export function afterPageIdAt(row: PageTreeRow, toIndex: number): string | null {
    const order = arrayMove([...row.siblings], row.index, toIndex)
    return order[toIndex - 1]?.page_id ?? null
}
