import { expect, test } from "vitest"
import { suggestKey } from "./project-key"

test("several words give their initials, up to five", () => {
    expect(suggestKey("Mobile app")).toBe("MA")
    expect(suggestKey("one two three four five six")).toBe("OTTFF")
})

test("one word gives its first three letters, uppercase", () => {
    expect(suggestKey("Payments")).toBe("PAY")
})

test("a name without letters or digits gives an empty key", () => {
    expect(suggestKey("  --  ")).toBe("")
})
