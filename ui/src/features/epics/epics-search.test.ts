import { expect, test } from "vitest"
import { sampleEpic, sampleEpics } from "./epics-sample"
import { hasEpicFilters, NO_LEAD, parseEpicsSearch, visibleEpics } from "./epics-search"

const titles = (search: Parameters<typeof visibleEpics>[1]) =>
    visibleEpics(sampleEpics, search).map((epic) => epic.title)

test("GIVEN unknown state, order or an empty lead WHEN parsed THEN they drop", () => {
    expect(parseEpicsSearch({ state: "paused", orderBy: "target", lead: "" })).toEqual({
        state: undefined,
        lead: undefined,
        orderBy: undefined,
    })
    expect(parseEpicsSearch({ state: "done", orderBy: "progress", lead: "u1" })).toEqual({
        state: "done",
        lead: "u1",
        orderBy: "progress",
    })
})

test("GIVEN state or lead WHEN asked THEN filters are set; order alone is not a filter", () => {
    expect(hasEpicFilters({})).toBe(false)
    expect(hasEpicFilters({ orderBy: "name" })).toBe(false)
    expect(hasEpicFilters({ state: "done" })).toBe(false)
    expect(hasEpicFilters({ lead: NO_LEAD })).toBe(true)
})

test("GIVEN no state WHEN filtered THEN planned and in progress epics show, and all shows everything", () => {
    expect(visibleEpics(sampleEpics, {}).every((epic) => epic.state !== "done")).toBe(true)
    expect(titles({ state: "all" })).toHaveLength(sampleEpics.length)
    expect(parseEpicsSearch({ state: "active" }).state).toBeUndefined()
})

test("GIVEN a state WHEN filtered THEN only that state shows", () => {
    expect(titles({ state: "done" })).toEqual(["Onboarding refresh", "Retire legacy exports"])
})

test("GIVEN a lead WHEN filtered THEN only that lead's epics show, and NO_LEAD keeps unled epics", () => {
    expect(titles({ lead: "u2" })).toHaveLength(1)
    expect(titles({ lead: NO_LEAD })).toEqual(["Payments v2"])
    expect(titles({ lead: "ghost" })).toEqual([])
})

test("GIVEN the default order WHEN sorted THEN target date ascending with none last", () => {
    expect(titles({}).at(-1)).toBe("Payments v2")
    expect(titles({})[0]).toBe("Offline sync")
})

test("GIVEN orderBy name WHEN sorted THEN alphabetical", () => {
    expect(titles({ orderBy: "name" })[0]).toBe("Offline sync")
})

test("GIVEN orderBy progress WHEN sorted THEN completed over counted descending, name second, 0 counted is 0", () => {
    const epics = [
        sampleEpic({ epic_id: "a", title: "B none", counted_issues: 0, completed_issues: 0 }),
        sampleEpic({ epic_id: "b", title: "Half", counted_issues: 4, completed_issues: 2 }),
        sampleEpic({ epic_id: "c", title: "A none", counted_issues: 0, completed_issues: 0 }),
        sampleEpic({ epic_id: "d", title: "Full", counted_issues: 2, completed_issues: 2 }),
    ]
    expect(visibleEpics(epics, { orderBy: "progress" }).map((epic) => epic.title)).toEqual([
        "Full",
        "Half",
        "A none",
        "B none",
    ])
})
