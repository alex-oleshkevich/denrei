import { expect, test } from "vitest"
import { sampleSessionSummaries } from "@/test/session-samples"
import { filterSessions, NO_PROJECT, parseSessionsSearch, withTab } from "./sessions-search"

const idsOf = (search: Parameters<typeof filterSessions>[1], query = "") =>
    filterSessions(sampleSessionSummaries, search, query).map((session) => session.session_id)

test("GIVEN a bad status and a number for the project WHEN parsed THEN the search is empty", () => {
    expect(parseSessionsSearch({ status: "bogus", project: 1 })).toEqual({})
})

test("GIVEN a known status, project, agent and started_by WHEN parsed THEN they stay", () => {
    expect(parseSessionsSearch({ status: "asking" })).toEqual({ status: "asking" })
    expect(parseSessionsSearch({ status: "closed", project: "MOB", agent: "a1", started_by: "u1" })).toEqual({
        status: "closed",
        project: "MOB",
        agent: "a1",
        started_by: "u1",
    })
})

test("GIVEN the three tabs WHEN filtered THEN Open keeps idle, running, asking and error, Asking asking, Closed closed", () => {
    expect(idsOf({})).toEqual(["session-1", "session-2", "session-3", "session-4", "session-5", "session-6"])
    expect(idsOf({ status: "asking" })).toEqual(["session-2"])
    expect(idsOf({ status: "closed" })).toEqual(["session-7", "session-8"])
})

test("GIVEN project none WHEN filtered THEN only sessions without a project stay", () => {
    expect(idsOf({ project: NO_PROJECT })).toEqual(["session-2", "session-3", "session-5", "session-6"])
    expect(idsOf({ project: "MOB" })).toEqual(["session-1", "session-4"])
})

test("GIVEN a lower-case query WHEN filtered THEN titles match without regard to their case", () => {
    expect(idsOf({}, "safari")).toEqual(["session-1"])
    expect(idsOf({}, "refresh")).toEqual(["session-2"])
})

test("GIVEN a tab WHEN set THEN Open clears the status and the filters stay", () => {
    expect(withTab({ project: "MOB", status: "closed" }, "open")).toEqual({ project: "MOB" })
    expect(withTab({ project: "MOB" }, "asking")).toEqual({ project: "MOB", status: "asking" })
})
