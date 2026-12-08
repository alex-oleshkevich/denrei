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

    it("reads an epic change as changing the epic", () => {
        const change = { kind: "issue.changed", data: { field: "epic_id", to: "e1" } }

        expect(describeActivity(change, lookups)).toBe("changed the epic")
    })

    it("names the agent an issue was delegated to, and the removal", () => {
        const people = [{ id: "agent-1", name: "Builder", hue: "indigo" as const }]
        const change = (to: string | null) => ({ kind: "issue.changed", data: { field: "delegate_id", to } })

        expect(describeActivity(change("agent-1"), { ...lookups, people })).toBe("delegated to Builder")
        expect(describeActivity(change(null), { ...lookups, people })).toBe("removed the delegate")
    })
})
