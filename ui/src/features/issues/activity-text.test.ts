import { describe, expect, it } from "vitest"
import { describeActivity } from "./activity-text"

const lookups = { people: [], statuses: [], labels: [] }

describe("describeActivity", () => {
    it("names relation links with their label, not the raw kind", () => {
        expect(describeActivity({ kind: "relation.added", data: { kind: "blocked_by" } }, lookups)).toBe(
            "added a blocked by link",
        )
        expect(describeActivity({ kind: "relation.removed", data: { kind: "duplicate_of" } }, lookups)).toBe(
            "removed a duplicate of link",
        )
    })

    it("names an unknown relation kind without a stray article", () => {
        expect(describeActivity({ kind: "relation.added", data: { kind: "mystery" } }, lookups)).toBe(
            "added a related issue link",
        )
    })

    it("says a former assignee is a former member, not a removal", () => {
        const change = (to: string | null) => ({ kind: "issue.changed", data: { field: "assignee_id", to } })

        expect(describeActivity(change("gone-1"), lookups)).toBe("assigned to a former member")
        expect(describeActivity(change(null), lookups)).toBe("removed the assignee")
    })

    it("reads an epic change as changing the epic", () => {
        const change = { kind: "issue.changed", data: { field: "epic_id", to: "e1" } }

        expect(describeActivity(change, lookups)).toBe("changed the epic")
    })

    it("names the new type", () => {
        const change = { kind: "issue.changed", data: { field: "type", to: "bug" } }

        expect(describeActivity(change, lookups)).toBe("changed the type to Bug")
    })

    it("names the agent an issue was delegated to, and the removal", () => {
        const people = [{ id: "agent-1", name: "Builder", hue: "indigo" as const }]
        const change = (to: string | null) => ({ kind: "issue.changed", data: { field: "delegate_id", to } })

        expect(describeActivity(change("agent-1"), { ...lookups, people })).toBe("delegated to Builder")
        expect(describeActivity(change(null), { ...lookups, people })).toBe("removed the delegate")
    })

    // GIVEN criterion activity
    // WHEN it is described
    // THEN each kind names the criterion text
    it("describes criterion activity with the criterion text", () => {
        const describe = (kind: string, data: Record<string, unknown>) => describeActivity({ kind, data }, lookups)

        expect(describe("criterion.added", { text: "A" })).toBe("added the criterion “A”")
        expect(describe("criterion.edited", { from: "A", to: "B" })).toBe("edited the criterion “B”")
        expect(describe("criterion.marked", { text: "A", to: "passed" })).toBe("marked “A” passed")
        expect(describe("criterion.removed", { text: "A" })).toBe("removed the criterion “A”")
    })
})
