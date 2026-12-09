import { expect, test } from "vitest"
import { afterPageIdAt, groupByParent, movedPages, pageMove, parentPath, visibleRows } from "./page-tree"
import { sampleTreePages } from "./pages-sample"

const [handbook, onCall, sso, release, runbook] = sampleTreePages as [
    (typeof sampleTreePages)[number],
    (typeof sampleTreePages)[number],
    (typeof sampleTreePages)[number],
    (typeof sampleTreePages)[number],
    (typeof sampleTreePages)[number],
]

test("GIVEN a collapsed tree WHEN rows are listed THEN only top-level pages show, and expanding adds children depth first", () => {
    const groups = groupByParent(sampleTreePages)

    expect(visibleRows(groups, new Set()).map((row) => row.page.title)).toEqual([
        "Mobile handbook",
        "Release checklist",
    ])
    expect(
        visibleRows(groups, new Set([handbook.page_id, sso.page_id])).map((row) => [row.page.title, row.depth]),
    ).toEqual([
        ["Mobile handbook", 0],
        ["On-call", 1],
        ["SSO rollout", 1],
        ["SSO runbook", 2],
        ["Release checklist", 0],
    ])
})

test("GIVEN a page whose parent is not loaded WHEN grouped THEN it is top-level", () => {
    expect(visibleRows(groupByParent([runbook]), new Set()).map((row) => row.depth)).toEqual([0])
})

test("GIVEN siblings WHEN a page moves THEN the page before its new position is returned, or null for first", () => {
    const [top, last] = visibleRows(groupByParent(sampleTreePages), new Set()) as [never, never]
    expect(afterPageIdAt(last, 0)).toBeNull()
    expect(afterPageIdAt(top, 1)).toBe(release.page_id)
})

test("GIVEN nested pages WHEN a path is built THEN ancestors are joined", () => {
    const byId = new Map(sampleTreePages.map((page) => [page.page_id, page]))

    expect(parentPath(runbook, byId)).toBe("Mobile handbook › SSO rollout")
    expect(parentPath(onCall, byId)).toBe("Mobile handbook")
    expect(parentPath(handbook, byId)).toBeUndefined()
})

test("GIVEN a dragged page WHEN it is dropped inside, before or after a row THEN the move names its parent and the page before it", () => {
    const groups = groupByParent(sampleTreePages)
    const rows = visibleRows(groups, new Set([handbook.page_id]))
    const rowOf = (page: (typeof sampleTreePages)[number]) =>
        rows.find((row) => row.page === page) as (typeof rows)[number]

    expect(pageMove(release, rowOf(handbook), "inside", groups)).toEqual({
        parent_id: handbook.page_id,
        after_page_id: sso.page_id,
    })
    expect(pageMove(release, rowOf(sso), "before", groups)).toEqual({
        parent_id: handbook.page_id,
        after_page_id: onCall.page_id,
    })
    expect(pageMove(sso, rowOf(onCall), "after", groups)).toEqual({ after_page_id: onCall.page_id })
    expect(pageMove(sso, rowOf(release), "after", groups)).toEqual({ parent_id: null, after_page_id: release.page_id })
})

test("GIVEN a move WHEN it is applied THEN the page takes the new parent and order", () => {
    const moved = movedPages(sampleTreePages, release.page_id, { parent_id: handbook.page_id, after_page_id: null })
    const children = visibleRows(groupByParent(moved), new Set([handbook.page_id]))

    expect(children.map((row) => [row.page.title, row.depth])).toEqual([
        ["Mobile handbook", 0],
        ["Release checklist", 1],
        ["On-call", 1],
        ["SSO rollout", 1],
    ])
})
