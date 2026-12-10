import { expect, test } from "vitest"
import { ApiError } from "@/lib/api"
import { mergePageBody, type PageDetailData, pageConflict } from "./pages-data"

const page: PageDetailData = {
    page_id: "p1",
    project_id: null,
    home: "wiki",
    parent_id: null,
    sort_order: 1,
    title: "Runbook",
    icon: null,
    version: 4,
    author_id: "u1",
    created_at: "2026-12-09T10:00:00Z",
    updated_at: "2026-12-09T10:00:00Z",
    deleted_at: null,
    body: "# Runbook",
    discardable: false,
    full_width: false,
    epics: [],
    ancestors: [],
    children: [],
}

test("GIVEN a 409 with a conflict body WHEN read THEN pageConflict returns it", () => {
    const conflict = { message: "This page changed since you opened it.", version: 5, body: "A's text" }

    expect(pageConflict(new ApiError(409, conflict.message, {}, conflict))).toEqual(conflict)
})

test("GIVEN other errors WHEN read THEN pageConflict returns undefined", () => {
    expect(pageConflict(new ApiError(422, "Invalid", {}, { message: "Invalid" }))).toBeUndefined()
    expect(pageConflict(new Error("offline"))).toBeUndefined()
    expect(pageConflict(undefined)).toBeUndefined()
})

test("GIVEN a null wire body WHEN merged THEN the cached body stays", () => {
    expect(mergePageBody({ ...page, title: "Renamed", body: null }, page)).toEqual({ ...page, title: "Renamed" })
})

test("GIVEN a wire body WHEN merged THEN it replaces the cached body", () => {
    expect(mergePageBody({ ...page, version: 5, body: "New" }, page).body).toBe("New")
})
