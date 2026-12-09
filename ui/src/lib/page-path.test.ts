import { expect, test } from "vitest"
import { pageIdFromRef, pageLink, pageRef } from "./page-path"

const PAGE_ID = "01900000-0000-7000-8000-0000000000a1"

test("pageRef joins the slug and the id", () => {
    expect(pageRef("Release checklist", PAGE_ID)).toBe(`release-checklist-${PAGE_ID}`)
    expect(pageRef("Café: Q3 plan", PAGE_ID)).toBe(`cafe-q3-plan-${PAGE_ID}`)
})

test("pageRef is the id alone when the title has no Latin letter or digit", () => {
    expect(pageRef("Планы", PAGE_ID)).toBe(PAGE_ID)
    expect(pageRef("", PAGE_ID)).toBe(PAGE_ID)
})

test("pageRef cuts a long title to 48 characters of slug", () => {
    expect(pageRef("a".repeat(60), PAGE_ID)).toBe(`${"a".repeat(48)}-${PAGE_ID}`)
})

test("pageIdFromRef reads the id after a slug or alone", () => {
    expect(pageIdFromRef(`release-checklist-${PAGE_ID}`)).toBe(PAGE_ID)
    expect(pageIdFromRef(PAGE_ID)).toBe(PAGE_ID)
})

test("pageIdFromRef rejects a ref without an id", () => {
    expect(pageIdFromRef("release-checklist")).toBeUndefined()
    expect(pageIdFromRef("")).toBeUndefined()
})

test("pageIdFromRef rejects an id glued to a letter", () => {
    expect(pageIdFromRef(`x${PAGE_ID}`)).toBeUndefined()
    expect(pageIdFromRef(`release${PAGE_ID}`)).toBeUndefined()
})

test("pageLink opens an index page at its home and any other page by ref", () => {
    const page = { page_id: PAGE_ID, title: "Overview", home: "wiki", is_index: true }
    expect(pageLink("acme", page)).toEqual({ to: "/$workspace/wiki", params: { workspace: "acme" } })
    expect(pageLink("acme", { ...page, home: "MOB" })).toEqual({
        to: "/$workspace/projects/$key/$section",
        params: { workspace: "acme", key: "MOB", section: "pages" },
    })
    expect(pageLink("acme", { ...page, is_index: false, title: "Runbook" })).toEqual({
        to: "/$workspace/pages/$page_ref",
        params: { workspace: "acme", page_ref: `runbook-${PAGE_ID}` },
    })
})
