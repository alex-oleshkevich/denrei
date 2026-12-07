import { describe, expect, it } from "vitest"
import { parseIssueViewSearch } from "./view-search"

describe("parseIssueViewSearch", () => {
    // GIVEN malformed params (groupBy=foo) THEN defaults apply with no error.
    it("drops malformed values", () => {
        expect(
            parseIssueViewSearch({ layout: "grid", groupBy: "foo", orderBy: 3, completed: "no", hide: ["x", 1] }),
        ).toEqual({ layout: undefined, groupBy: undefined, orderBy: undefined, completed: undefined, hide: undefined })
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
        ).toEqual({ layout: "board", groupBy: "priority", orderBy: "created", completed: false, hide: ["updated"] })
    })
})
