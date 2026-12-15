import { describe, expect, it } from "vitest"
import { sampleIssues, sampleStatuses } from "@/test/sample-data"
import { groupIssues, NO_EPIC, NO_LABEL, UNASSIGNED } from "./issue-groups"
import type { IssueData } from "./issues-data"

const assigneeIds = [...new Set(sampleIssues.flatMap((issue) => (issue.assignee_id ? [issue.assignee_id] : [])))]

describe("groupIssues", () => {
    it("groups by status in status order by default", () => {
        const groups = groupIssues(sampleIssues, sampleStatuses, assigneeIds)
        expect(groups.map((group) => group.group_id)).toEqual(sampleStatuses.slice(0, 4).map((s) => s.status_id))
    })

    it("groups by priority with no priority last", () => {
        const groups = groupIssues(sampleIssues, sampleStatuses, assigneeIds, { groupBy: "priority" })
        expect(groups.map((group) => group.group_id)).toEqual(["1", "2", "3", "4", "0"])
    })

    it("puts unassigned issues in the last assignee group", () => {
        const groups = groupIssues(sampleIssues, sampleStatuses, assigneeIds, { groupBy: "assignee" })
        expect(groups.at(-1)?.group_id).toBe(UNASSIGNED)
    })

    it("keeps empty groups on request", () => {
        const groups = groupIssues([], sampleStatuses, [], { keepEmpty: true })
        expect(groups.map((group) => group.group_id)).toEqual(sampleStatuses.map((s) => s.status_id))
        expect(groupIssues([], sampleStatuses, [])).toEqual([])
    })

    it("orders by created, newest first", () => {
        const older = { ...sampleIssues[0], created_at: "2026-01-01T00:00:00Z", updated_at: "2026-03-01T00:00:00Z" }
        const newer = { ...sampleIssues[1], created_at: "2026-02-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" }
        const [group] = groupIssues([older, newer] as IssueData[], sampleStatuses, [], {
            groupBy: "none",
            orderBy: "created",
        })
        expect(group?.issues).toEqual([newer, older])
    })

    it("hides completed issues", () => {
        const groups = groupIssues(sampleIssues, sampleStatuses, assigneeIds, { completed: false })
        expect(groups.map((group) => group.group_id)).not.toContain(sampleStatuses[3]?.status_id)
    })

    it("lists a multi-label issue in each label group and an unlabeled one under no label", () => {
        const [first, second] = sampleIssues as IssueData[]
        const issues = [
            { ...first, label_ids: ["a", "b"] },
            { ...second, label_ids: [] },
        ] as IssueData[]
        const groups = groupIssues(issues, sampleStatuses, [], { groupBy: "label", labelIds: ["a", "b"] })
        expect(groups.map((group) => [group.group_id, group.issues.length])).toEqual([
            ["a", 1],
            ["b", 1],
            [NO_LABEL, 1],
        ])
    })

    it("groups by epic in the epics order, with unknown and missing epics in the last group", () => {
        const [first, second, third] = sampleIssues as IssueData[]
        const issues = [
            { ...first, epic_id: "b" },
            { ...second, epic_id: "gone" },
            { ...third, epic_id: null },
        ] as IssueData[]
        const groups = groupIssues(issues, sampleStatuses, [], { groupBy: "epic", epicIds: ["a", "b"] })
        expect(groups.map((group) => [group.group_id, group.issues.length])).toEqual([
            ["b", 1],
            [NO_EPIC, 2],
        ])
    })

    it("keeps empty epic groups on request", () => {
        const groups = groupIssues([], sampleStatuses, [], { groupBy: "epic", epicIds: ["a"], keepEmpty: true })
        expect(groups.map((group) => group.group_id)).toEqual(["a", NO_EPIC])
    })
})

describe("groupIssues with unlisted groups", () => {
    it("keeps issues of an unknown assignee and an unknown status", () => {
        const [first, second] = sampleIssues as IssueData[]
        const issues = [
            { ...first, assignee_id: "former-member" },
            { ...second, status_id: "gone-status" },
        ] as IssueData[]
        const byAssignee = groupIssues(issues, sampleStatuses, [], { groupBy: "assignee" })
        expect(byAssignee.flatMap((group) => group.issues)).toContain(issues[0])
        const byStatus = groupIssues(issues, sampleStatuses, [])
        expect(byStatus.flatMap((group) => group.issues)).toContain(issues[1])
    })
})
