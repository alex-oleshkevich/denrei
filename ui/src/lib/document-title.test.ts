import { describe, expect, it } from "vitest"
import { documentTitle } from "./document-title"

describe("documentTitle", () => {
    it("joins the parts with the app name last", () => {
        expect(documentTitle(["DEN-12 Fix it", "Issues"])).toBe("DEN-12 Fix it · Issues · Denrei")
    })

    it("skips parts that are still undefined", () => {
        expect(documentTitle(["DEN-12", undefined])).toBe("DEN-12 · Denrei")
        expect(documentTitle([undefined])).toBe("Denrei")
    })
})
