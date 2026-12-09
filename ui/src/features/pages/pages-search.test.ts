import { expect, test } from "vitest"
import { parsePagesSearch } from "./pages-search"

test("GIVEN ?trashed=1 in any parsed form WHEN parsed THEN trashed is true", () => {
    expect(parsePagesSearch({ trashed: 1 })).toEqual({ trashed: true })
    expect(parsePagesSearch({ trashed: "1" })).toEqual({ trashed: true })
    expect(parsePagesSearch({ trashed: true })).toEqual({ trashed: true })
})

test("GIVEN no or another trashed value WHEN parsed THEN trashed is unset", () => {
    expect(parsePagesSearch({}).trashed).toBeUndefined()
    expect(parsePagesSearch({ trashed: "yes" }).trashed).toBeUndefined()
})

test("GIVEN ?author=me WHEN parsed THEN author is me, and any other value is dropped", () => {
    expect(parsePagesSearch({ author: "me" }).author).toBe("me")
    expect(parsePagesSearch({ author: "someone" }).author).toBeUndefined()
})
