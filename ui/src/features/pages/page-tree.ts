import { arrayMove } from "@dnd-kit/sortable"
import type { PageSummaryData } from "./pages-data"

export type PageTreeRow = {
    page: PageSummaryData
    depth: number
    hasChildren: boolean
    parent_id: string | null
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
            rows.push({ page, depth, hasChildren, parent_id: parent, siblings, index })
            if (hasChildren && expanded.has(page.page_id)) walk(page.page_id, depth + 1)
        })
    }
    walk(null, 0)
    return rows
}

export function flatRows(pages: readonly PageSummaryData[]): PageTreeRow[] {
    return pages.map((page) => ({
        page,
        depth: 0,
        hasChildren: false,
        parent_id: page.parent_id,
        siblings: [page],
        index: 0,
    }))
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

/** The pages that `page_id` can move under: every page outside its own subtree. */
export function moveTargetsOf(page_id: string, pages: readonly PageSummaryData[]) {
    const excluded = subtreeIds(page_id, groupByParent(pages))
    const byId = new Map(pages.map((page) => [page.page_id, page]))
    return pages
        .filter((page) => !excluded.has(page.page_id))
        .map((page) => ({ page_id: page.page_id, title: page.title, path: parentPath(page, byId) }))
}

export function afterPageIdAt(row: PageTreeRow, toIndex: number): string | null {
    const order = arrayMove([...row.siblings], row.index, toIndex)
    return order[toIndex - 1]?.page_id ?? null
}

export type DropZone = "before" | "inside" | "after"

export type PageMove = { parent_id?: string | null; after_page_id: string | null }

export function pageMove(dragged: PageSummaryData, target: PageTreeRow, zone: DropZone, groups: PageGroups): PageMove {
    const parent_id = zone === "inside" ? target.page.page_id : target.parent_id
    const siblings = (zone === "inside" ? (groups.get(parent_id) ?? []) : target.siblings).filter(
        (page) => page.page_id !== dragged.page_id,
    )
    const at = zone === "inside" ? siblings.length : siblings.indexOf(target.page) + (zone === "after" ? 1 : 0)
    const after_page_id = siblings[at - 1]?.page_id ?? null
    return parent_id === dragged.parent_id ? { after_page_id } : { parent_id, after_page_id }
}

export function movedPages(
    pages: readonly PageSummaryData[],
    page_id: string,
    { parent_id, after_page_id }: PageMove,
): PageSummaryData[] {
    const dragged = pages.find((page) => page.page_id === page_id)
    if (!dragged) return [...pages]
    const parent = parent_id === undefined ? dragged.parent_id : parent_id
    const siblings = (groupByParent(pages).get(parent) ?? []).filter((page) => page.page_id !== page_id)
    const at = after_page_id === null ? 0 : siblings.findIndex((page) => page.page_id === after_page_id) + 1
    siblings.splice(at, 0, { ...dragged, parent_id: parent })
    const placed = new Map(siblings.map((page, order) => [page.page_id, { ...page, sort_order: order }]))
    return pages.map((page) => placed.get(page.page_id) ?? page)
}
