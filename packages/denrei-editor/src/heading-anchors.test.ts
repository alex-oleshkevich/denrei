import { expect, test } from "vitest"
import { uniqueSlugs } from "./heading-anchors"

test("slugs are lowercase words joined by dashes, with a number for repeats", () => {
    expect(uniqueSlugs(["Before the freeze!", "Ship it", "Ship it", "ship-it-2", "Café ☕", "   ", ""])).toEqual([
        "before-the-freeze",
        "ship-it",
        "ship-it-2",
        "ship-it-2-2",
        "café",
        "heading",
        "heading-2",
    ])
})
