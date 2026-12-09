import { expect, test } from "vitest"
import { afterPageIdAt, groupByParent, parentPath, visibleRows } from "./page-tree"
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
