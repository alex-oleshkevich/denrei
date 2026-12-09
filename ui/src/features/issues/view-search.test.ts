import { describe, expect, it } from "vitest"
import { sampleIssues, sampleLabels, sampleMembers, sampleStatuses } from "@/test/sample-data"
import { UNASSIGNED } from "./issue-groups"
import type { IssueData } from "./issues-data"
import { clearIssueFilters, filterIssues, hasIssueFilters, parseIssueViewSearch } from "./view-search"

describe("parseIssueViewSearch", () => {
    // GIVEN malformed params (groupBy=foo) THEN defaults apply with no error.
    it("drops malformed values", () => {
        expect(
            parseIssueViewSearch({ layout: "grid", groupBy: "foo", orderBy: 3, completed: "no", hide: ["x", 1] }),
        ).toEqual({
            layout: undefined,
            groupBy: undefined,
            orderBy: undefined,
            completed: undefined,
            hide: undefined,
            tab: undefined,
            assignee: undefined,
            priority: undefined,
            label: undefined,
        })
    })

    it("keeps valid values", () => {
        expect(
            parseIssueViewSearch({
                layout: "board",
                groupBy: "priority",
                orderBy: "created",
                completed: false,
                hide: ["updated", "x"],
            }),
        ).toMatchObject({
            layout: "board",
            groupBy: "priority",
            orderBy: "created",
            completed: false,
            hide: ["updated"],
        })
    })

    // AC-7: GIVEN a URL with tab=triage, priority=9 WHEN it parses THEN both drop.
    it("drops an unknown tab and an out-of-range priority", () => {
        expect(parseIssueViewSearch({ tab: "triage", priority: 9, assignee: "", label: 4 })).toMatchObject({
            tab: undefined,
            priority: undefined,
            assignee: undefined,
            label: undefined,
        })
    })

    it("keeps valid filters", () => {
        expect(parseIssueViewSearch({ tab: "backlog", assignee: UNASSIGNED, priority: 0, label: "l1" })).toMatchObject({
            tab: "backlog",
            assignee: UNASSIGNED,
            priority: 0,
            label: "l1",
        })
    })
})

const ids = (issues: readonly IssueData[]) => issues.map((issue) => issue.issue_id)
const labelled = sampleIssues.map((issue, index) => (index < 2 ? { ...issue, label_ids: ["l1"] } : issue))

describe("filterIssues", () => {
    it("returns everything without filters", () => {
        expect(filterIssues(sampleIssues, sampleStatuses, {})).toEqual(sampleIssues)
    })

    it("keeps unstarted and started issues on the active tab", () => {
        const kept = filterIssues(sampleIssues, sampleStatuses, { tab: "active" })
        expect(kept.length).toBeGreaterThan(0)
        expect(
            kept.every((issue) =>
                [sampleStatuses[1]?.status_id, sampleStatuses[2]?.status_id].includes(issue.status_id),
            ),
        ).toBe(true)
    })

    it("keeps backlog issues on the backlog tab", () => {
        const kept = filterIssues(sampleIssues, sampleStatuses, { tab: "backlog" })
        expect(kept.length).toBeGreaterThan(0)
        expect(kept.every((issue) => issue.status_id === sampleStatuses[0]?.status_id)).toBe(true)
    })

    // AC-5: GIVEN issues of several people WHEN assignee is picked THEN only that person's rows show.
    it("filters by assignee and by no assignee", () => {
        const person = sampleMembers[1]?.user_id ?? ""
        expect(
            filterIssues(sampleIssues, sampleStatuses, { assignee: person }).every((i) => i.assignee_id === person),
        ).toBe(true)
        const unassigned = filterIssues(sampleIssues, sampleStatuses, { assignee: UNASSIGNED })
        expect(ids(unassigned)).toEqual(ids(sampleIssues.filter((issue) => issue.assignee_id === null)))
    })

    it("matches nothing for an unknown assignee", () => {
        expect(filterIssues(sampleIssues, sampleStatuses, { assignee: "nobody" })).toEqual([])
    })

    it("filters by priority, including 0", () => {
        expect(filterIssues(sampleIssues, sampleStatuses, { priority: 0 }).every((issue) => issue.priority === 0)).toBe(
            true,
        )
        expect(filterIssues(sampleIssues, sampleStatuses, { priority: 1 }).every((issue) => issue.priority === 1)).toBe(
            true,
        )
    })

    it("filters by label", () => {
        expect(ids(filterIssues(labelled, sampleStatuses, { label: "l1" }))).toEqual(ids(labelled.slice(0, 2)))
        expect(filterIssues(labelled, sampleStatuses, { label: sampleLabels[0]?.label_id })).toEqual([])
    })

    it("combines the tab with the other filters", () => {
        const kept = filterIssues(sampleIssues, sampleStatuses, { tab: "active", assignee: UNASSIGNED, priority: 2 })
        expect(kept.every((issue) => issue.assignee_id === null && issue.priority === 2)).toBe(true)
    })
})

describe("hasIssueFilters and clearIssueFilters", () => {
    it("reports filters and clears only them", () => {
        const search = { layout: "board" as const, tab: "active" as const, assignee: "a", priority: 0, label: "l" }
        expect(hasIssueFilters(search)).toBe(true)
        expect(hasIssueFilters({ layout: "board" })).toBe(false)
        const cleared = clearIssueFilters(search)
        expect(hasIssueFilters(cleared)).toBe(false)
        expect(cleared.layout).toBe("board")
    })
})
