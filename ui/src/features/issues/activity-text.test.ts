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
})
